import { getDashboardCompany } from "@/lib/dashboard-access";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/dashboard/ui";
import { ShopPlansManager } from "@/components/dashboard/shop-plans-manager";

export const dynamic = "force-dynamic";

export default async function Page() {
  const companyId = await getDashboardCompany();
  const plans = await prisma.shopPlan.findMany({
    where: { companyId },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    include: { _count: { select: { subscriptions: { where: { status: "ACTIVE" } } } } },
  });
  return (
    <>
      <PageHeader
        title="Planos para clientes"
        description="Crie planos mensais com créditos de serviços. Seus clientes assinam, pagam online e agendam usando os créditos."
      />
      <ShopPlansManager initial={plans.map((p) => ({
        id: p.id, name: p.name, description: p.description, priceCents: p.priceCents,
        creditsPerMonth: p.creditsPerMonth, durationMonths: p.durationMonths, active: p.active,
        _count: { subscriptions: p._count.subscriptions },
      }))} />
    </>
  );
}
