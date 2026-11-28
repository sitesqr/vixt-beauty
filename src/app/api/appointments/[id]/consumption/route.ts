import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { getAppointmentAccess } from "@/lib/appointment-access";
import { stockConsumptionSchema } from "@/lib/validations";
import { handleError, ok, fail } from "@/lib/api";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Registra a baixa de um insumo descartável ao final de um atendimento
 * (ex.: uma gilete por corte) e desconta a quantidade do estoque.
 *
 * POST /api/appointments/:id/consumption  { productId, quantity? }
 */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    const session = await getSession();
    if (!session) return fail("Não autenticado", 401);

    const { id: appointmentId } = await params;
    const body = stockConsumptionSchema.parse(await req.json());

    const appt = await prisma.appointment.findUnique({
      where: { id: appointmentId },
      select: { id: true, companyId: true, professionalId: true, clientId: true, status: true, serviceName: true, clientName: true },
    });
    if (!appt) return fail("Agendamento não encontrado", 404);

    const access = await getAppointmentAccess(session, appt);
    if (!access.canManage) return fail("Acesso negado", 403);
    if (appt.status !== "COMPLETED") {
      return fail("Desconte o insumo após concluir o atendimento", 400);
    }

    // Nome de quem registrou: usa o da sessão, com fallback no banco.
    const consumedByName = session.name ||
      (await prisma.user.findUnique({ where: { id: session.userId }, select: { name: true } }))?.name ||
      "Profissional";

    const result = await prisma.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: body.productId, companyId: appt.companyId, active: true },
        select: { id: true, name: true, quantity: true },
      });
      if (!product) return { ok: false as const, error: "Produto indisponível neste salão", status: 404 };

      const already = await tx.stockConsumption.findUnique({
        where: { appointmentId_productId: { appointmentId, productId: product.id } },
        select: { id: true },
      });
      if (already) return { ok: false as const, error: "Este insumo já foi descontado deste atendimento", status: 409 };

      // updateMany condicional: nunca deixa o estoque negativo, mesmo em concorrência.
      const decremented = await tx.product.updateMany({
        where: { id: product.id, companyId: appt.companyId, quantity: { gte: body.quantity } },
        data: { quantity: { decrement: body.quantity } },
      });
      if (decremented.count === 0) {
        return { ok: false as const, error: `Estoque insuficiente de ${product.name}. Quantidade atual: ${product.quantity}.`, status: 400 };
      }

      const consumption = await tx.stockConsumption.create({
        data: {
          companyId: appt.companyId,
          appointmentId,
          productId: product.id,
          quantity: body.quantity,
          consumedById: session.userId,
          consumedByName,
          productName: product.name,
        },
      });
      const updated = await tx.product.findUniqueOrThrow({
        where: { id: product.id },
        select: { id: true, name: true, quantity: true, active: true },
      });
      return { ok: true as const, consumption, product: updated };
    });

    if (!result.ok) return fail(result.error, result.status);

    return ok({
      consumption: {
        id: result.consumption.id,
        productId: result.consumption.productId,
        productName: result.consumption.productName,
        quantity: result.consumption.quantity,
        consumedByName: result.consumption.consumedByName,
        createdAt: result.consumption.createdAt.toISOString(),
      },
      product: result.product,
    }, 201);
  } catch (e) {
    return handleError(e);
  }
}

/** Lista os insumos já descontados de um atendimento (para a UI não oferecer duplicado). */
export async function GET(_req: NextRequest, { params }: Ctx) {
  try {
    const session = await getSession();
    if (!session) return fail("Não autenticado", 401);
    const { id: appointmentId } = await params;

    const appt = await prisma.appointment.findUnique({
      where: { id: appointmentId },
      select: { id: true, companyId: true, professionalId: true, clientId: true },
    });
    if (!appt) return fail("Agendamento não encontrado", 404);

    const access = await getAppointmentAccess(session, appt);
    if (!access.canManage) return fail("Acesso negado", 403);

    const consumptions = await prisma.stockConsumption.findMany({
      where: { appointmentId, companyId: appt.companyId },
      orderBy: { createdAt: "asc" },
    });
    return ok(consumptions.map((c) => ({
      id: c.id,
      productId: c.productId,
      productName: c.productName,
      quantity: c.quantity,
      consumedByName: c.consumedByName,
      createdAt: c.createdAt.toISOString(),
    })));
  } catch (e) {
    return handleError(e);
  }
}
