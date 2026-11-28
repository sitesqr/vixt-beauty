import { prisma } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import { handleError, ok } from "@/lib/api";
import { ensureWallet } from "@/lib/wallet";

/** Saldo e extrato da carteira do salão. */
export async function GET() {
  try {
    const { companyId } = await requireCompanyContext();
    const wallet = await ensureWallet(companyId);
    const [company, transactions] = await Promise.all([
      prisma.company.findUnique({ where: { id: companyId }, select: { pixKey: true } }),
      prisma.walletTransaction.findMany({
        where: { companyId },
        orderBy: { createdAt: "desc" },
        take: 100 }),
    ]);
    return ok({
      balanceCents: wallet.balanceCents,
      pixKey: company?.pixKey || null,
      transactions });
  } catch (e) {
    return handleError(e);
  }
}
