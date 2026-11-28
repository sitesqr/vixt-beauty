import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { handleError, ok, fail } from "@/lib/api";
import { CompanyStatus } from "@prisma/client";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Ctx) {
  try {
    await requireRole("SUPER_ADMIN");
    const { id } = await params;
    const company = await prisma.company.findUnique({
      where: { id },
      include: {
        owner: true,
        subscriptions: { include: { plan: true }, orderBy: { createdAt: "desc" }, take: 1 },
        invoices: { orderBy: { createdAt: "desc" }, take: 12 },
        workingHours: true,
        _count: { select: { appointments: true, professionals: true, services: true, reviews: true } },
      },
    });
    if (!company) return fail("Empresa não encontrada", 404);
    return ok(company);
  } catch (e) {
    return handleError(e);
  }
}

/**
 * Exclui o salão e TODOS os seus dados do banco (hard delete).
 * As FKs com companyId são CASCADE, então agendamentos, faturas, assinaturas,
 * carteira, profissionais, serviços etc. são removidos automaticamente.
 * Depois, remove os usuários (dono/clientes) que ficaram sem nenhum vínculo.
 */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  try {
    await requireRole("SUPER_ADMIN");
    const { id } = await params;

    const company = await prisma.company.findUnique({
      where: { id },
      select: { id: true, name: true, ownerId: true },
    });
    if (!company) return fail("Empresa não encontrada", 404);

    const result = await prisma.$transaction(async (tx) => {
      // Coleta os usuários ligados à empresa antes do cascade (dono, clientes
      // com agendamento/assinatura e profissionais com conta de usuário).
      const [appointments, subscriptions, invoices, professionals] = await Promise.all([
        tx.appointment.findMany({ where: { companyId: id }, select: { clientId: true } }),
        tx.clientSubscription.findMany({ where: { companyId: id }, select: { clientId: true } }),
        tx.shopInvoice.findMany({ where: { companyId: id }, select: { clientId: true } }),
        tx.professional.findMany({ where: { companyId: id }, select: { userId: true } }),
      ]);

      const candidateIds = new Set<string>([company.ownerId]);
      appointments.forEach((a) => candidateIds.add(a.clientId));
      subscriptions.forEach((s) => candidateIds.add(s.clientId));
      invoices.forEach((i) => candidateIds.add(i.clientId));
      professionals.forEach((p) => { if (p.userId) candidateIds.add(p.userId); });

      // CASCADE remove todos os registros com companyId.
      await tx.company.delete({ where: { id } });

      // Apaga somente usuários que ficaram órfãos (sem vínculo com outra empresa).
      let removedUsers = 0;
      for (const userId of candidateIds) {
        const stillLinked = await tx.user.findFirst({
          where: {
            id: userId,
            OR: [
              { ownedCompanies: { some: {} } },
              { memberships: { some: {} } },
              { clientAppointments: { some: {} } },
              { clientSubscriptions: { some: {} } },
              { shopInvoices: { some: {} } },
              { creditUsages: { some: {} } },
              { reviews: { some: {} } },
              { professional: { isNot: null } },
            ],
          },
          select: { id: true },
        });
        if (!stillLinked) {
          try {
            await tx.user.delete({ where: { id: userId } });
            removedUsers++;
          } catch {
            // Se ainda houver vínculo não mapeado, mantém o usuário.
          }
        }
      }

      return { removedUsers };
    });

    return ok({
      message: `Salão ${company.name} e todos os seus dados foram excluídos`,
      removedUsers: result.removedUsers,
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  try {
    await requireRole("SUPER_ADMIN");
    const { id } = await params;
    const body = await req.json();
    const data: any = {};

    if (body.status) {
      if (!Object.values(CompanyStatus).includes(body.status)) return fail("Status inválido", 400);
      data.status = body.status as CompanyStatus;
    }
    if (body.name) data.name = body.name;
    if (body.trialEndsAt) data.trialEndsAt = new Date(body.trialEndsAt);

    const company = await prisma.company.update({ where: { id }, data });
    return ok(company);
  } catch (e) {
    return handleError(e);
  }
}
