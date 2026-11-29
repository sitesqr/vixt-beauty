import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession, hashPassword, generateToken } from "@/lib/auth";
import { validateSlot } from "@/lib/scheduling";
import { handleError, ok, fail } from "@/lib/api";
import { appointmentSchema } from "@/lib/validations";
import { addMinutes, combineDateTime } from "@/lib/utils";
import { assertClientNotRemoved, removedCompanyIds } from "@/lib/client-access";

/** Fetch appointments. Owner sees company appointments; client sees own; public can query by company. */
export async function GET(req: NextRequest) {
  try {
    const q = new URL(req.url).searchParams;
    const session = await getSession();

    if (session?.role === "OWNER" && session.companyId) {
      const where: any = { companyId: session.companyId };
      if (q.get("date")) {
        const d = q.get("date")!;
        where.startAt = { gte: new Date(`${d}T00:00:00-03:00`), lte: new Date(`${d}T23:59:59-03:00`) };
      }
      if (q.get("status")) where.status = q.get("status");
      const items = await prisma.appointment.findMany({
        where,
        orderBy: { startAt: "asc" },
        include: {
          client: { select: { name: true, email: true, phone: true } },
          professional: { select: { name: true } },
          service: { select: { name: true } },
        },
      });
      return ok(items);
    }

    if (session?.role === "CLIENT") {
      const excluded = await removedCompanyIds(session.userId);
      const items = await prisma.appointment.findMany({
        where: {
          clientId: session.userId,
          ...(excluded.size ? { companyId: { notIn: [...excluded] } } : {}),
        },
        orderBy: { startAt: "desc" },
        include: {
          company: { select: { name: true, slug: true } },
          professional: { select: { name: true } },
          service: { select: { name: true } },
        },
      });
      return ok(items);
    }

    // Public: slug-based lookup for a shop's page (no sensitive client data)
    const slug = q.get("slug");
    if (slug) {
      const company = await prisma.company.findFirst({
        where: { slug, status: { notIn: ["SUSPENDED", "CANCELLED"] } },
        select: { id: true },
      });
      if (!company) return fail("Salão indisponível", 403);
      const items = await prisma.appointment.findMany({
        where: { companyId: company.id, status: { in: ["CONFIRMED", "COMPLETED"] } },
        select: { startAt: true, endAt: true, status: true },
      });
      return ok(items);
    }

    return fail("Não autenticado", 401);
  } catch (e) {
    return handleError(e);
  }
}

/** Create appointment. Accepts logged-in clients or guest details for first booking. */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const data = appointmentSchema.parse(body);
    const session = await getSession();
    if (session?.role === "CLIENT") await assertClientNotRemoved(session.userId, data.companyId);

    const serviceIds = data.serviceIds?.length ? data.serviceIds : [data.serviceId!];
    const error = await validateSlot(
      data.companyId,
      data.professionalId,
      serviceIds,
      data.date,
      data.time
    );
    if (error) return fail(error, 409);

    // Mantém a ordem em que o cliente selecionou os serviços.
    const [services, pro, company] = await Promise.all([
      prisma.service.findMany({ where: { id: { in: serviceIds }, companyId: data.companyId } }),
      prisma.professional.findFirst({ where: { id: data.professionalId, companyId: data.companyId } }),
      prisma.company.findUnique({ where: { id: data.companyId } }),
    ]);
    const ordered = serviceIds.map((id) => services.find((s) => s.id === id)).filter((s): s is (typeof services)[number] => Boolean(s));
    if (ordered.length !== serviceIds.length || !pro || !company) return fail("Dados inválidos", 400);

    const totalDuration = ordered.reduce((sum, s) => sum + s.durationMin, 0);
    const totalPrice = ordered.reduce((sum, s) => sum + s.priceCents, 0);
    const names = ordered.map((s) => s.name).join(" + ");

    const startAt = combineDateTime(data.date, data.time);
    const endAt = addMinutes(startAt, totalDuration);

    let clientId: string;
    let clientName: string;
    let clientPhone: string | null = null;

    if (session?.role === "CLIENT") {
      const u = await prisma.user.findUnique({ where: { id: session.userId } });
      if (!u) return fail("Usuário não encontrado", 401);
      clientId = u.id;
      clientName = u.name;
      clientPhone = u.phone;
    } else {
      // Guest booking: create the free global client account automatically.
      const guestName = String(body.guestName || "").trim();
      const guestEmail = String(body.guestEmail || "").trim().toLowerCase();
      const guestPhone = String(body.guestPhone || "").trim();
      if (!guestName || !guestEmail || !guestPhone) {
        return fail("Informe nome, e-mail e telefone para agendar", 400);
      }
      const existing = await prisma.user.findUnique({ where: { email: guestEmail } });
      if (existing && existing.role !== "CLIENT") {
        return fail("Este e-mail já está associado a outro tipo de conta", 409);
      }
      const user = existing ?? (await prisma.user.create({
        data: {
          name: guestName,
          email: guestEmail,
          phone: guestPhone,
          // Senha aleatória imprevisível: o convidado define a sua via "Esqueci minha senha".
          passwordHash: await hashPassword(generateToken()),
          role: "CLIENT",
        },
      }));
      clientId = user.id;
      clientName = user.name;
      clientPhone = user.phone;
    }

    // Cliente com plano vencido/bloqueado deve regularizar antes de agendar.
    const blocked = await prisma.clientSubscription.findFirst({
      where: {
        companyId: data.companyId,
        clientId,
        status: { in: ["PENDING", "EXPIRED", "CANCELLED"] },
        currentPeriodEnd: { lt: new Date() },
      },
      orderBy: { currentPeriodEnd: "desc" },
    });
    if (blocked) {
      return fail("Seu plano está vencido ou com pagamento pendente. Regularize o pagamento para agendar novamente.", 403);
    }

    const appointment = await prisma.$transaction(async (tx) => {
      const appt = await tx.appointment.create({
        data: {
          companyId: data.companyId,
          clientId,
          professionalId: data.professionalId,
          serviceId: ordered[0].id,
          startAt,
          endAt,
          status: "CONFIRMED",
          notes: data.notes || null,
          // snapshots com o TOTAL (mantém relatórios/financeiro funcionando)
          serviceName: names,
          servicePriceCents: totalPrice,
          professionalName: pro.name,
          clientName,
          clientPhone,
          appointmentServices: {
            create: ordered.map((s) => ({
              serviceId: s.id,
              serviceName: s.name,
              servicePriceCents: s.priceCents,
              durationMin: s.durationMin,
            })),
          },
        },
      });

      await tx.notification.create({
        data: {
          userId: clientId,
          companyId: data.companyId,
          appointmentId: appt.id,
          type: "APPOINTMENT_CONFIRMED",
          title: "Agendamento confirmado!",
          message: `${names} com ${pro.name} em ${data.date} às ${data.time}.`,
        },
      });

      return appt;
    });

    return ok({ id: appointment.id, startAt: appointment.startAt, status: appointment.status }, 201);
  } catch (e) {
    return handleError(e);
  }
}
