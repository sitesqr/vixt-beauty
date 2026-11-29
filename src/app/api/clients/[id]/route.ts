import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import { handleError, ok, fail } from "@/lib/api";
import { refundClientPlans } from "@/lib/wallet";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Remove um cliente DESTE salão (soft delete por tenant) e estorna da carteira
 * o valor dos planos pagos por ele que ainda não foi sacado.
 *
 * O User NÃO é desativado: a conta continua válida para login e para os demais
 * salões. O vínculo removido é registrado em ClientRemoval (userId + companyId)
 * e usado para esconder o cliente da listagem e bloquear seu acesso a este salão.
 *
 * Preserva o histórico de agendamentos, comissões e faturas — as FKs com
 * Appointment/ShopInvoice/Review são Restrict, então um hard delete quebraria
 * o histórico financeiro.
 */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  try {
    const { companyId } = await requireCompanyContext();
    const { id } = await params;

    // O User não tem companyId direto: valida o tenant pelas relações dele.
    const client = await prisma.user.findFirst({
      where: {
        id,
        role: "CLIENT",
        OR: [
          { clientAppointments: { some: { companyId } } },
          { clientSubscriptions: { some: { companyId } } },
          { memberships: { some: { companyId } } },
        ],
      },
      select: { id: true, name: true },
    });
    if (!client) return fail("Cliente não encontrado nesta salão", 404);

    const result = await prisma.$transaction(async (tx) => {
      // Soft delete apenas neste salão — a conta global continua ativa.
      await tx.clientRemoval.upsert({
        where: { userId_companyId: { userId: id, companyId } },
        update: {},
        create: { userId: id, companyId },
      });

      // Cancela planos ativos/pendentes para não gerar cobranças futuras.
      await tx.clientSubscription.updateMany({
        where: { companyId, clientId: id, status: { in: ["ACTIVE", "PENDING"] } },
        data: { status: "CANCELLED" },
      });

      // Estorna o total pago em planos por este cliente (faturas pagas na salão).
      const paid = await tx.shopInvoice.aggregate({
        where: { companyId, clientId: id, status: "PAID" },
        _sum: { amountCents: true },
      });

      const refunded = await refundClientPlans({
        companyId,
        clientId: id,
        clientName: client.name,
        amountCents: paid._sum.amountCents || 0,
        tx,
      });

      return { refunded };
    });

    return ok({
      message: `Cliente ${client.name} removido`,
      refundedCents: result.refunded,
    });
  } catch (e) {
    return handleError(e);
  }
}
