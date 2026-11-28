import { getDashboardCompany } from "@/lib/dashboard-access";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/dashboard/ui";
import { ProductsManager } from "@/components/dashboard/products-manager";

export const dynamic = "force-dynamic";

export default async function Page() {
  const companyId = await getDashboardCompany();

  const products = await prisma.product.findMany({
    where: { companyId },
    orderBy: [{ active: "desc" }, { name: "asc" }],
  });

  return (
    <>
      <PageHeader
        title="Estoque"
        description="Cadastre e acompanhe os produtos que você vende na salão."
      />
      <ProductsManager
        initial={products.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          category: p.category,
          priceCents: p.priceCents,
          quantity: p.quantity,
          barcode: p.barcode,
          imageUrl: p.imageUrl,
          active: p.active,
        }))}
      />
    </>
  );
}
