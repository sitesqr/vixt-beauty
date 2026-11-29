import { getDashboardCompany } from "@/lib/dashboard-access";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/dashboard/ui";
import { ClientsManager } from "@/components/dashboard/clients-manager";

export const dynamic = "force-dynamic";

export default async function Page() {
  const companyId = await getDashboardCompany();

  const [grouped, plans, activeSubs] = await Promise.all([
    prisma.appointment.groupBy({
      by: ["clientId", "clientName", "clientPhone"],
      where: { companyId },
      _count: true,
      _sum: { servicePriceCents: true },
      orderBy: { _count: { clientId: "desc" } },
    }),
    prisma.shopPlan.findMany({
      where: { companyId, active: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { id: true, name: true, description: true, priceCents: true, creditsPerMonth: true, durationMonths: true, active: true },
    }),
    prisma.clientSubscription.findMany({
      where: { companyId, status: { in: ["ACTIVE", "PENDING", "EXPIRED"] } },
      include: { shopPlan: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const emails = await prisma.user.findMany({
    where: {
      role: "CLIENT",
      active: true,
      // Clientes removidos deste salão não aparecem, mas continuam ativos globalmente.
      clientRemovals: { none: { companyId } },
      // Apenas clientes vinculados a esta salão (isolamento de tenant).
      OR: [
        { clientAppointments: { some: { companyId } } },
        { clientSubscriptions: { some: { companyId } } },
        { memberships: { some: { companyId } } },
      ],
    },
    select: { id: true, email: true, name: true, phone: true },
    orderBy: { name: "asc" },
  });
  // Mantém apenas a assinatura mais recente por cliente (prioriza ativa).
  const subByClient = new Map();
  for (const s of activeSubs) {
    const current = subByClient.get(s.clientId);
    if (!current || (current.status !== "ACTIVE" && s.status === "ACTIVE")) {
      subByClient.set(s.clientId, s);
    }
  }

  const byAppointment = new Map(grouped.map((g) => [g.clientId, g]));

  // Clientes cadastrados (mesmo sem agendamento) também podem receber um plano.
  const clients = emails.map((u) => {
    const g = byAppointment.get(u.id);
    const sub = subByClient.get(u.id);
    return {
      clientId: u.id,
      clientName: g?.clientName || u.name,
      clientPhone: g?.clientPhone || u.phone || null,
      email: u.email,
      appointments: g?._count || 0,
      totalSpentCents: g?._sum.servicePriceCents || 0,
      activeSubscription: sub
        ? {
            id: sub.id,
            planName: sub.shopPlan.name,
            creditsTotal: sub.creditsTotal,
            creditsUsed: sub.creditsUsed,
            currentPeriodEnd: sub.currentPeriodEnd.toISOString(),
            status: sub.status,
          }
        : null,
    };
  });

  return (
    <>
      <PageHeader
        title="Clientes"
        description="Clientes cadastrados. Atribua planos e gere cobranças via PIX ou cartão; a assinatura ativa após o pagamento."
      />
      <ClientsManager clients={clients} plans={plans} />
    </>
  );
}
