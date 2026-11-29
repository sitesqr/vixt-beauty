import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { handleError, ok, fail } from "@/lib/api";
import { assertClientNotRemoved } from "@/lib/client-access";

/** Assinaturas do cliente (plano do salão) com créditos disponíveis. */
export async function GET(req: NextRequest) {
  try {
    const session = await requireAuth();
    if (session.role !== "CLIENT") return fail("Apenas clientes", 403);
    const companyId = new URL(req.url).searchParams.get("companyId") || undefined;
    if (companyId) await assertClientNotRemoved(session.userId, companyId);

    const subs = await prisma.clientSubscription.findMany({
      where: {
        clientId: session.userId,
        // Inclui pendentes e vencidas para o cliente poder regularizar/pagar.
        status: { in: ["ACTIVE", "PENDING", "EXPIRED"] },
        ...(companyId ? { companyId } : {}),
      },
      orderBy: { createdAt: "desc" },
      include: {
        shopPlan: { select: { name: true, description: true, creditsPerMonth: true, durationMonths: true } },
        company: { select: { name: true, slug: true } },
        _count: { select: { usages: true } },
      },
    });

    return ok(subs.map((s) => ({
      id: s.id,
      companyId: s.companyId,
      companyName: s.company.name,
      companySlug: s.company.slug,
      planName: s.shopPlan.name,
      planDescription: s.shopPlan.description,
      creditsTotal: s.creditsTotal,
      creditsUsed: s.creditsUsed,
      creditsRemaining: s.creditsTotal - s.creditsUsed,
      currentPeriodEnd: s.currentPeriodEnd,
      status: s.status,
    })));
  } catch (e) {
    return handleError(e);
  }
}
