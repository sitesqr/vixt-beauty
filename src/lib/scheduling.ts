import "server-only";
import { prisma } from "./prisma";
import { addMinutes, combineDateTime } from "./utils";
import { overlapsLunch, parseLunchSettings } from "./lunch";

const BLOCKING_STATUSES = ["PENDING", "CONFIRMED", "RESCHEDULE_REQUESTED"] as const;

/** Normaliza um ou vários IDs de serviço em um array. */
export function normalizeServiceIds(serviceIds: string | string[]): string[] {
  const ids = Array.isArray(serviceIds) ? serviceIds : [serviceIds];
  return [...new Set(ids.filter(Boolean))];
}

/** Carrega os serviços, valida o tenant e retorna a duração total. */
async function loadServices(companyId: string, serviceIds: string | string[]) {
  const ids = normalizeServiceIds(serviceIds);
  if (ids.length === 0) return null;
  const services = await prisma.service.findMany({
    where: { id: { in: ids }, companyId, active: true },
  });
  if (services.length !== ids.length) return null;
  return {
    services,
    ids,
    totalDuration: services.reduce((sum, s) => sum + s.durationMin, 0),
  };
}

/** All slots for a professional on a given date (YYYY-MM-DD). */
export async function getAvailableSlots(
  companyId: string,
  professionalId: string,
  serviceId: string | string[],
  dateStr: string
) {
  const date = new Date(`${dateStr}T12:00:00Z`);
  const dayOfWeek = date.getUTCDay();

  const [loaded, proHours, timeOffs, appointments, policy, company] = await Promise.all([
    loadServices(companyId, serviceId),
    prisma.professionalWorkingHour.findFirst({ where: { professionalId, dayOfWeek, enabled: true } }),
    prisma.timeOff.findMany({
      where: {
        professionalId,
        startAt: { lte: new Date(`${dateStr}T23:59:59-03:00`) },
        endAt: { gte: new Date(`${dateStr}T00:00:00-03:00`) },
      },
    }),
    prisma.appointment.findMany({
      where: {
        companyId,
        professionalId,
        status: { in: [...BLOCKING_STATUSES] },
        startAt: { gte: new Date(`${dateStr}T00:00:00-03:00`) },
        endAt: { lte: new Date(`${dateStr}T23:59:59-03:00`) },
      },
      select: { startAt: true, endAt: true, clientName: true, serviceName: true },
    }),
    prisma.cancellationPolicy.findUnique({ where: { companyId } }),
    prisma.company.findUnique({ where: { id: companyId }, select: { settings: true } }),
  ]);

  if (!loaded || !proHours) return [];

  const slots: { time: string; available: boolean; bookedBy?: string; serviceName?: string; reason?: string }[] = [];
  const duration = loaded.totalDuration;
  const slotStep = 30;

  const [sh, sm] = proHours.startTime.split(":").map(Number);
  const [eh, em] = proHours.endTime.split(":").map(Number);
  // Arredonda o início para o próximo múltiplo de 30 min (ex.: 09:15 -> 09:30).
  let cursor = Math.ceil((sh * 60 + sm) / slotStep) * slotStep;
  const end = eh * 60 + em;

  const now = Date.now();
  const minAdvanceMs = (policy?.minAdvanceHours ?? 0) * 3_600_000;
  const lunch = parseLunchSettings(company?.settings);

  while (cursor + duration <= end) {
    const hh = String(Math.floor(cursor / 60)).padStart(2, "0");
    const mm = String(cursor % 60).padStart(2, "0");
    const time = `${hh}:${mm}`;
    const start = combineDateTime(dateStr, time);
    const finish = addMinutes(start, duration);

    const overlapsTimeOff = timeOffs.some((t) => start < t.endAt && finish > t.startAt);
    const conflicting = appointments.find((a) => start < a.endAt && finish > a.startAt);
    const tooSoon = start.getTime() < now + minAdvanceMs;
    const duringLunch = overlapsLunch(lunch, start, finish, dateStr);

    slots.push({
      time,
      available: !overlapsTimeOff && !conflicting && !tooSoon && !duringLunch,
      ...(duringLunch
        ? { reason: "Almoço" }
        : conflicting
          ? { bookedBy: conflicting.clientName, serviceName: conflicting.serviceName }
          : {}),
    });
    cursor += slotStep;
  }
  return slots;
}

/** Validates that a proposed appointment is conflict-free. Returns reason or null. */
export async function validateSlot(
  companyId: string,
  professionalId: string,
  serviceId: string | string[],
  dateStr: string,
  time: string,
  excludeAppointmentId?: string
) {
  const loaded = await loadServices(companyId, serviceId);
  if (!loaded) return "Serviço indisponível";

  const pro = await prisma.professional.findFirst({ where: { id: professionalId, companyId, active: true } });
  if (!pro) return "Profissional indisponível";

  const offeredCount = await prisma.professionalService.count({
    where: { professionalId, serviceId: { in: loaded.ids } },
  });
  if (offeredCount !== loaded.ids.length) return "Este profissional não realiza todos os serviços escolhidos";

  const date = new Date(`${dateStr}T12:00:00Z`);
  const dayOfWeek = date.getUTCDay();
  const hours = await prisma.professionalWorkingHour.findFirst({
    where: { professionalId, dayOfWeek, enabled: true },
  });
  if (!hours) return "Profissional não atende neste dia";

  const start = combineDateTime(dateStr, time);
  const end = addMinutes(start, loaded.totalDuration);
  const [sh, sm] = hours.startTime.split(":").map(Number);
  const [eh, em] = hours.endTime.split(":").map(Number);
  const workStart = combineDateTime(dateStr, `${String(sh).padStart(2, "0")}:${String(sm).padStart(2, "0")}`);
  const workEnd = combineDateTime(dateStr, `${String(eh).padStart(2, "0")}:${String(em).padStart(2, "0")}`);
  if (start < workStart || end > workEnd) return "Horário fora do expediente";

  const companyHours = await prisma.workingHour.findFirst({ where: { companyId, dayOfWeek, enabled: true } });
  if (!companyHours) return "Salão fechado neste dia";
  const [csh, csm] = companyHours.openTime.split(":").map(Number);
  const [ceh, cem] = companyHours.closeTime.split(":").map(Number);
  const storeStart = combineDateTime(dateStr, `${String(csh).padStart(2, "0")}:${String(csm).padStart(2, "0")}`);
  const storeEnd = combineDateTime(dateStr, `${String(ceh).padStart(2, "0")}:${String(cem).padStart(2, "0")}`);
  if (start < storeStart || end > storeEnd) return "Horário fora do funcionamento do salão";

  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { settings: true },
  });
  const lunch = parseLunchSettings(company?.settings);
  if (overlapsLunch(lunch, start, end, dateStr)) {
    return "Horário indisponível durante o almoço";
  }

  const conflict = await prisma.appointment.findFirst({
    where: {
      companyId,
      professionalId,
      status: { in: [...BLOCKING_STATUSES] },
      startAt: { lt: end },
      endAt: { gt: start },
      ...(excludeAppointmentId ? { id: { not: excludeAppointmentId } } : {}),
    },
  });
  if (conflict) return "Horário já ocupado";

  const timeOff = await prisma.timeOff.findFirst({
    where: { professionalId, startAt: { lt: end }, endAt: { gt: start } },
  });
  if (timeOff) return "Profissional indisponível neste período";

  const policy = await prisma.cancellationPolicy.findUnique({ where: { companyId } });
  if (start.getTime() < Date.now() + (policy?.minAdvanceHours ?? 0) * 3_600_000) {
    return "É necessário agendar com mais antecedência";
  }

  return null;
}
