import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import { handleError, ok, fail } from "@/lib/api";
import { z } from "zod";
import { AsaasError, createPixTransfer } from "@/lib/asaas";
import { detectPixKeyType, ensureWallet } from "@/lib/wallet";

const schema = z.object({
  amountCents: z.coerce.number().int().min(100, "Valor mínimo de saque: R$ 1,00"),
  pixKey: z.string().trim().min(5).max(120).optional(),
});

/** Saca o saldo da carteira via PIX para a conta bancária do dono. */
export async function POST(req: NextRequest) {
  try {
    const { companyId } = await requireCompanyContext();
    const data = schema.parse(await req.json());

    const wallet = await ensureWallet(companyId);
    if (wallet.balanceCents < data.amountCents) {
      return fail("Saldo insuficiente", 400);
    }

    const company = await prisma.company.findUnique({
      where: { id: companyId },
      select: { name: true, pixKey: true },
    });
    const pixKey = data.pixKey || company?.pixKey;
    if (!pixKey) return fail("Cadastre uma chave PIX em Configurações antes de sacar", 400);

    const externalReference = `WD-${Date.now().toString(36).toUpperCase()}-${companyId.slice(-6)}`;

    // Débito atômico ANTES da transferência: o updateMany com `balanceCents >=`
    // funciona como reserva e impede saldo negativo em requisições concorrentes.
    // Se o PIX falhar, o valor é estornado na sequência.
    const debited = await prisma.wallet.updateMany({
      where: { id: wallet.id, balanceCents: { gte: data.amountCents } },
      data: { balanceCents: { decrement: data.amountCents } },
    });
    if (debited.count === 0) {
      return fail("Saldo insuficiente", 400);
    }

    let transferId: string;
    try {
      const transfer = await createPixTransfer({
        valueCents: data.amountCents,
        pixKey,
        pixKeyType: detectPixKeyType(pixKey),
        description: `Saque VIXT Beauty — ${company?.name || "Salão"}`,
        externalReference,
      });
      transferId = transfer.id;
    } catch (e) {
      // Estorna a reserva para não perder o saldo do salão.
      await prisma.wallet.update({
        where: { id: wallet.id },
        data: { balanceCents: { increment: data.amountCents } },
      });
      if (e instanceof AsaasError) return fail(e.message, e.status);
      throw e;
    }

    await prisma.walletTransaction.create({
      data: {
        walletId: wallet.id,
        companyId,
        type: "WITHDRAWAL",
        status: "COMPLETED",
        amountCents: data.amountCents,
        description: `Saque PIX para ${pixKey}`,
        pixKey,
        providerRef: transferId,
      },
    });

    return ok({ transferId, amountCents: data.amountCents, pixKey });
  } catch (e) {
    return handleError(e);
  }
}
