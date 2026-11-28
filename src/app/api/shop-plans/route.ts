import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import { handleError, ok } from "@/lib/api";
import { shopPlanSchema } from "@/lib/validations";

/** Planos mensais do salão — dono gerencia. Clientes usam /api/shop-plans/public. */
export async function GET() {
  try {
    const { companyId } = await requireCompanyContext();
    const plans = await prisma.shopPlan.findMany({
      where: { companyId },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      include: { _count: { select: { subscriptions: { where: { status: "ACTIVE" } } } } },
    });
    return ok(plans);
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { companyId } = await requireCompanyContext();
    const data = shopPlanSchema.parse(await req.json());
    const plan = await prisma.shopPlan.create({
      data: {
        companyId,
        name: data.name,
        description: data.description || null,
        priceCents: data.priceCents,
        creditsPerMonth: data.creditsPerMonth,
        durationMonths: data.durationMonths,
        active: data.active,
        sortOrder: data.sortOrder,
      },
    });
    return ok(plan, 201);
  } catch (e) {
    return handleError(e);
  }
}
