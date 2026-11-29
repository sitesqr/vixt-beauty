import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAvailableSlots, normalizeServiceIds } from "@/lib/scheduling";
import { getSession } from "@/lib/auth";
import { handleError, ok, fail } from "@/lib/api";
import { assertClientNotRemoved } from "@/lib/client-access";

/** Public endpoint: available slots for a shop/professional/service(s) on a date. */
export async function GET(req: NextRequest) {
  try {
    const q = new URL(req.url).searchParams;
    const companyId = q.get("companyId");
    const professionalId = q.get("professionalId");
    const date = q.get("date");
    // Novo formato: ?serviceIds=a,b | legado: ?serviceId=a
    const serviceIdsParam = q.get("serviceIds");
    const ids = normalizeServiceIds(serviceIdsParam ? serviceIdsParam.split(",") : [q.get("serviceId") || ""]);

    if (!companyId || !professionalId || ids.length === 0 || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return fail("Parâmetros inválidos", 400);
    }
    const session = await getSession();
    if (session?.role === "CLIENT") await assertClientNotRemoved(session.userId, companyId);

    // make sure ids belong to the same company (no cross-tenant probing)
    const [pro, services] = await Promise.all([
      prisma.professional.findFirst({ where: { id: professionalId, companyId, active: true }, select: { id: true } }),
      prisma.service.count({ where: { id: { in: ids }, companyId, active: true } }),
    ]);
    if (!pro || services !== ids.length) return fail("Profissional ou serviço inválido", 404);

    const slots = await getAvailableSlots(companyId, professionalId, ids, date);
    // Nome do cliente só é exposto ao painel do dono/membro daquele salão.
    // O parâmetro includeDetails=1 por si só NÃO autoriza: exige sessão ativa
    // e revalida o vínculo com a empresa no banco (JWT pode estar desatualizado).
    if (q.get("includeDetails") === "1") {
      if (session && session.role !== "SUPER_ADMIN" && session.companyId === companyId) {
        const linked = await prisma.company.findFirst({
          where: {
            id: companyId,
            status: { not: "CANCELLED" },
            OR: [
              { ownerId: session.userId },
              { memberships: { some: { userId: session.userId } } },
            ],
          },
          select: { id: true },
        });
        if (linked) return ok(slots);
      }
    }
    // "reason" (ex.: Almoço) é público; bookedBy/serviceName exigem autenticação acima.
    return ok(slots.map(({ time, available, reason }) => ({ time, available, ...(reason ? { reason } : {}) })));
  } catch (e) {
    return handleError(e);
  }
}
