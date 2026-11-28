import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleError, ok, fail } from "@/lib/api";

/** Planos ativos de um salão — público (vitrine/área do cliente). */
export async function GET(req: NextRequest) {
  try {
    const companyId = new URL(req.url).searchParams.get("companyId");
    if (!companyId) return fail("Informe o salão", 400);
    // Salões suspensos/cancelados não devem oferecer planos na vitrine.
    const company = await prisma.company.findFirst({
      where: { id: companyId, status: { notIn: ["SUSPENDED", "CANCELLED"] } },
      select: { id: true },
    });
    if (!company) return fail("Salão indisponível", 403);
    const plans = await prisma.shopPlan.findMany({
      where: { companyId, active: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: {
        id: true, name: true, description: true, priceCents: true,
        creditsPerMonth: true, durationMonths: true,
      },
    });
    return ok(plans);
  } catch (e) {
    return handleError(e);
  }
}
