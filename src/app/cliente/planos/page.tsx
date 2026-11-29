import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { removedCompanyIds } from "@/lib/client-access";
import { PageHeader } from "@/components/dashboard/ui";
import { ClientPlans } from "@/components/client/client-plans";

export const dynamic = "force-dynamic";

export default async function Page() {
  const session = await getSession();
  if (!session?.userId) redirect("/login");

  // Salões onde o cliente já agendou, exceto os quais foi removido.
  const excluded = await removedCompanyIds(session.userId);
  const appointments = await prisma.appointment.findMany({
    where: {
      clientId: session.userId,
      ...(excluded.size ? { companyId: { notIn: [...excluded] } } : {}),
    },
    select: { company: { select: { id: true, name: true, slug: true } } },
    orderBy: { createdAt: "desc" },
  });
  const seen = new Set<string>();
  const companies = appointments
    .map((a) => a.company)
    .filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));

  return (
    <>
      <PageHeader
        title="Planos mensais"
        description="Assine um plano com seu salão, pague online e agende usando créditos mensais de serviços."
      />
      <ClientPlans companies={companies} />
    </>
  );
}
