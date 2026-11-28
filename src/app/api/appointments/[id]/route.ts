import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { validateSlot } from "@/lib/scheduling";
import { creditWallet } from "@/lib/wallet";
import { handleError, ok, fail } from "@/lib/api";
import { combineDateTime, addMinutes } from "@/lib/utils";
import { z } from "zod";

type Ctx = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  action: z.enum(["COMPLETE", "CANCEL", "NO_SHOW", "CONFIRM", "REQUEST_RESCHEDULE", "RESCHEDULE"]),
  reason: z.string().max(300).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
});

export async function PATCH(req: NextRequest, { params }: Ctx) {
  try {
    const session = await getSession();
    if (!session) return fail("Não autenticado", 401);
    const { id } = await params;
    const body = patchSchema.parse(await req.json());

    const appt = await prisma.appointment.findUnique({ where: { id } });
    if (!appt) return fail("Agendamento não encontrado", 404);

    const isOwner = session.role === "OWNER" && session.companyId === appt.companyId;
    const isSuperAdmin = session.role === "SUPER_ADMIN";
    const isClient = session.role === "CLIENT" && session.userId === appt.clientId;
    if (!isOwner && !isSuperAdmin && !isClient) return fail("Acesso negado", 403);

    // Reschedule by client = request only; by owner = actual change
    if (body.action === "REQUEST_RESCHEDULE") {
      if (!isClient) return fail("Ação permitida apenas ao cliente", 403);
      if (appt.startAt.getTime() < Date.now()) return fail("Não é possível remarcar um atendimento passado", 400);
      const updated = await prisma.appointment.update({
        where: { id },
        data: { status: "RESCHEDULE_REQUESTED", rescheduleRequestedAt: new Date() },
      });
      await prisma.notification.create({
        data: {
          userId: (await prisma.company.findUnique({ where: { id: appt.companyId }, select: { ownerId: true } }))!.ownerId,
          companyId: appt.companyId,
          appointmentId: id,
          type: "RESCHEDULE_REQUEST",
          title: "Solicitação de remarcação",
          message: `${appt.clientName} solicitou remarcação do horário.`,
        },
      });
      return ok(updated);
    }

    if (body.action === "RESCHEDULE") {
      if (!isOwner && !isSuperAdmin) return fail("Acesso negado", 403);
      if (!body.date || !body.time) return fail("Informe a nova data e horário", 400);
      const items = await prisma.appointmentService.findMany({ where: { appointmentId: id } });
      const serviceIds = items.length ? items.map((i) => i.serviceId).filter((x): x is string => Boolean(x)) : [appt.serviceId];
      const totalDuration = items.length
        ? items.reduce((sum, i) => sum + i.durationMin, 0)
        : ((await prisma.service.findUnique({ where: { id: appt.serviceId }, select: { durationMin: true } }))?.durationMin ?? 30);
      const conflict = await validateSlot(appt.companyId, appt.professionalId, serviceIds, body.date, body.time, id);
      if (conflict) return fail(conflict, 409);
      const startAt = combineDateTime(body.date, body.time);
      const updated = await prisma.appointment.update({
        where: { id },
        data: {
          startAt,
          endAt: addMinutes(startAt, totalDuration),
          status: "CONFIRMED",
          rescheduleRequestedAt: null,
          reminderSentAt: null,
        },
      });
      await prisma.notification.create({
        data: {
          userId: appt.clientId,
          companyId: appt.companyId,
          appointmentId: id,
          type: "APPOINTMENT_CONFIRMED",
          title: "Horário remarcado",
          message: `Seu agendamento foi remarcado para ${body.date} às ${body.time}.`,
        },
      });
      return ok(updated);
    }

    if (body.action === "CANCEL") {
      if (!isOwner && !isSuperAdmin && !isClient) return fail("Acesso negado", 403);
      if (appt.status === "COMPLETED") return fail("Não é possível cancelar um atendimento concluído", 400);
      const updated = await prisma.appointment.update({
        where: { id },
        data: { status: "CANCELLED", cancellationReason: body.reason || null },
      });
      await prisma.notification.create({
        data: {
          userId: isClient ? (await prisma.company.findUnique({ where: { id: appt.companyId }, select: { ownerId: true } }))!.ownerId : appt.clientId,
          companyId: appt.companyId,
          appointmentId: id,
          type: "APPOINTMENT_CANCELLED",
          title: "Agendamento cancelado",
          message: `O agendamento de ${appt.clientName} às ${appt.startAt.toISOString()} foi cancelado.`,
        },
      });
      return ok(updated);
    }

    if (!isOwner && !isSuperAdmin) return fail("Acesso negado", 403);

    if (body.action === "CONFIRM") {
      const updated = await prisma.appointment.update({ where: { id }, data: { status: "CONFIRMED" } });
      return ok(updated);
    }

    if (body.action === "NO_SHOW") {
      const updated = await prisma.appointment.update({ where: { id }, data: { status: "NO_SHOW" } });
      return ok(updated);
    }

    if (body.action === "COMPLETE") {
      const result = await prisma.$transaction(async (tx) => {
        // Guard de idempotência: só a primeira requisição transita para COMPLETED.
        const claimed = await tx.appointment.updateMany({
          where: { id, status: { not: "COMPLETED" } },
          data: { status: "COMPLETED" },
        });
        if (claimed.count === 0) {
          return tx.appointment.findUnique({ where: { id } });
        }

        // Leituras DENTRO da transação: evita credits/comissões duplicados em concorrência.
        const [pro, existingUsage, serviceItems, activeSubscription] = await Promise.all([
          tx.professional.findUnique({ where: { id: appt.professionalId }, select: { commissionRate: true } }),
          tx.creditUsage.findUnique({ where: { appointmentId: id } }),
          tx.appointmentService.findMany({ where: { appointmentId: id } }),
          tx.clientSubscription.findFirst({
            where: {
              clientId: appt.clientId,
              companyId: appt.companyId,
              status: "ACTIVE",
              currentPeriodEnd: { gte: new Date() },
            },
            orderBy: { currentPeriodEnd: "asc" },
          }),
        ]);

        // Consome 1 crédito do plano mensal do cliente, se houver disponível.
        let usedPlanCredit = false;
        if (activeSubscription && !existingUsage && activeSubscription.creditsUsed < activeSubscription.creditsTotal) {
          usedPlanCredit = true;
          await tx.clientSubscription.update({
            where: { id: activeSubscription.id },
            data: { creditsUsed: { increment: 1 } },
          });
          await tx.creditUsage.create({
            data: {
              subscriptionId: activeSubscription.id,
              appointmentId: id,
              clientId: appt.clientId,
              companyId: appt.companyId,
            },
          });
        }

        // Total dos serviços (snapshots). Fallback para agendamentos anteriores ao modelo de itens.
        const totalCents = serviceItems.length
          ? serviceItems.reduce((sum, i) => sum + i.servicePriceCents, 0)
          : appt.servicePriceCents;

        // Corte avulso (sem crédito de plano): credita o total na carteira uma única vez.
        // Se o cliente usou crédito do plano, o valor já foi pago quando assinou.
        if (!usedPlanCredit && !existingUsage && totalCents > 0) {
          await creditWallet({
            companyId: appt.companyId,
            amountCents: totalCents,
            description: `Corte avulso — ${appt.clientName} · ${appt.serviceName}`,
            tx,
          });
        }

        const commissionAlreadyExists = await tx.commission.findUnique({ where: { appointmentId: id } });
        if (!commissionAlreadyExists && pro) {
          const amount = Math.round(totalCents * pro.commissionRate / 100);
          const commissionItems = serviceItems.length
            ? serviceItems.map((i) => ({
                serviceId: i.serviceId,
                serviceName: i.serviceName,
                amountCents: i.servicePriceCents,
              }))
            : [{ serviceId: appt.serviceId, serviceName: appt.serviceName, amountCents: totalCents }];
          await tx.commission.create({
            data: {
              companyId: appt.companyId,
              professionalId: appt.professionalId,
              appointmentId: id,
              grossCents: totalCents,
              rate: pro.commissionRate,
              amountCents: amount,
              items: { create: commissionItems },
            },
          });
        }
        return tx.appointment.findUnique({ where: { id } });
      });
      return ok(result);
    }

    return fail("Ação inválida", 400);
  } catch (e) {
    return handleError(e);
  }
}
