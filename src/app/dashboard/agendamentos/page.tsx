import { getDashboardCompany } from "@/lib/dashboard-access";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/dashboard/ui";
import { AppointmentsManager } from "@/components/dashboard/appointments-manager";

export const dynamic = "force-dynamic";

export default async function Page() {
  const companyId = await getDashboardCompany();
  const [appointments, products] = await Promise.all([
    prisma.appointment.findMany({
      where: { companyId },
      orderBy: { startAt: "desc" },
      take: 200,
      include: { professional: { select: { name: true } }, service: { select: { name: true } } },
    }),
    prisma.product.findMany({
      where: { companyId, active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, quantity: true },
    }),
  ]);

  const initialConsumptions = await prisma.stockConsumption.findMany({
    where: { companyId, appointmentId: { in: appointments.map((a) => a.id) } },
    orderBy: { createdAt: "asc" },
  });
  const byAppointment: Record<string, { id: string; productId: string; productName: string; quantity: number; consumedByName: string; createdAt: string }[]> = {};
  for (const c of initialConsumptions) {
    (byAppointment[c.appointmentId] ||= []).push({
      id: c.id,
      productId: c.productId,
      productName: c.productName,
      quantity: c.quantity,
      consumedByName: c.consumedByName,
      createdAt: c.createdAt.toISOString(),
    });
  }

  return (
    <>
      <PageHeader title="Agendamentos" description="Acompanhe e gerencie todos os agendamentos da salão." />
      <AppointmentsManager
        initial={appointments.map((a) => ({
          id: a.id, startAt: a.startAt.toISOString(), endAt: a.endAt.toISOString(), status: a.status,
          serviceName: a.serviceName, servicePriceCents: a.servicePriceCents,
          clientName: a.clientName, clientPhone: a.clientPhone,
          professionalName: a.professionalName, notes: a.notes,
          rescheduleRequestedAt: a.rescheduleRequestedAt?.toISOString() || null,
        }))}
        products={products.map((p) => ({ id: p.id, name: p.name, quantity: p.quantity }))}
        initialConsumptions={byAppointment}
      />
    </>
  );
}
