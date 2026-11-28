import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

type DbClient = Prisma.TransactionClient | typeof prisma;

/** Garante que o salão tenha uma carteira e a retorna. */
export async function ensureWallet(companyId: string, tx?: DbClient) {
  const db: DbClient = tx || prisma;
  return db.wallet.upsert({
    where: { companyId },
    create: { companyId, balanceCents: 0 },
    update: {},
  });
}

/** Credita a carteira do salão (plano mensal ou atendimento avulso recebido). */
export async function creditWallet(params: {
  companyId: string;
  amountCents: number;
  description: string;
  tx?: DbClient;
}) {
  const db: DbClient = params.tx || prisma;
  const wallet = await ensureWallet(params.companyId, db);
  const updated = await db.wallet.update({
    where: { id: wallet.id },
    data: { balanceCents: { increment: params.amountCents } },
  });
  await db.walletTransaction.create({
    data: {
      walletId: wallet.id,
      companyId: params.companyId,
      type: "CREDIT",
      status: "COMPLETED",
      amountCents: params.amountCents,
      description: params.description,
    },
  });
  return updated;
}

/**
 * Estorna da carteira o valor dos planos pagos por um cliente removido.
 * Só debita o que ainda existe de saldo (nunca gera saldo negativo) e registra
 * a movimentação no extrato. Retorna o valor efetivamente estornado.
 */
export async function refundClientPlans(params: {
  companyId: string;
  clientId: string;
  clientName: string;
  amountCents: number;
  tx?: DbClient;
}) {
  const db: DbClient = params.tx || prisma;
  if (params.amountCents <= 0) return 0;

  // Idempotência: nunca estorna duas vezes o mesmo cliente no mesmo salão.
  const providerRef = `REFUND:${params.companyId}:${params.clientId}`;
  const already = await db.walletTransaction.findFirst({ where: { providerRef }, select: { id: true } });
  if (already) return 0;

  const wallet = await ensureWallet(params.companyId, db);
  const refundable = Math.min(params.amountCents, wallet.balanceCents);
  if (refundable <= 0) return 0;

  // updateMany com gte garante que o saldo nunca fique negativo.
  const debited = await db.wallet.updateMany({
    where: { id: wallet.id, balanceCents: { gte: refundable } },
    data: { balanceCents: { decrement: refundable } },
  });
  if (debited.count === 0) return 0;

  await db.walletTransaction.create({
    data: {
      walletId: wallet.id,
      companyId: params.companyId,
      type: "WITHDRAWAL",
      status: "COMPLETED",
      amountCents: refundable,
      description: `Estorno — plano de ${params.clientName} (cliente removido)`,
      providerRef,
    },
  });
  return refundable;
}

/** Infere o tipo da chave PIX. */
export function detectPixKeyType(key: string): "CPF" | "CNPJ" | "EMAIL" | "PHONE" | "EVP" {
  const clean = key.replace(/\D/g, "");
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(key)) return "EMAIL";
  if (clean.length === 11) return "CPF";
  if (clean.length === 14) return "CNPJ";
  if (key.startsWith("+") || clean.length === 10 || clean.length === 12 || clean.length === 13) return "PHONE";
  return "EVP";
}
