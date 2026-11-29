import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/dashboard/ui";
import { ClientBooking } from "@/components/client/client-booking";
import { removedCompanyIds } from "@/lib/client-access";

export const dynamic = "force-dynamic";

export default async function Page() {
  const session = await getSession();
  if (!session) redirect("/login");
  const excluded = await removedCompanyIds(session.userId);
  const shops = await prisma.company.findMany({
    where: {
      id: excluded.size ? { notIn: [...excluded] } : undefined,
      status: { in: ["ACTIVE", "TRIAL"] },
    },
    select: { id: true, name: true, slug: true, city: true, state: true },
    orderBy: { name: "asc" },
  });
  return (
    <>
      <PageHeader title="Agendar horário" description="Escolha um salão, serviço e profissional." />
      <ClientBooking shops={shops} />
    </>
  );
}
