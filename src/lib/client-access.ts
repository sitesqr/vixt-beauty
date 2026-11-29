import "server-only";
import { prisma } from "./prisma";

/** Erro de acesso a um salão do qual o cliente foi removido. */
export class ClientRemovedError extends Error {
  status = 403;
  constructor() {
    super("Você não tem mais acesso a este salão");
  }
}

/** true quando o cliente foi removido deste salão específico. */
export async function isClientRemovedFromCompany(userId: string, companyId: string) {
  const removal = await prisma.clientRemoval.findUnique({
    where: { userId_companyId: { userId, companyId } },
    select: { id: true },
  });
  return Boolean(removal);
}

/** Lança ClientRemovedError se o cliente tiver sido removido do salão. */
export async function assertClientNotRemoved(userId: string, companyId: string) {
  if (await isClientRemovedFromCompany(userId, companyId)) {
    throw new ClientRemovedError();
  }
}

/** IDs dos salões dos quais o cliente foi removido. */
export async function removedCompanyIds(userId: string) {
  const removals = await prisma.clientRemoval.findMany({
    where: { userId },
    select: { companyId: true },
  });
  return new Set(removals.map((r) => r.companyId));
}
