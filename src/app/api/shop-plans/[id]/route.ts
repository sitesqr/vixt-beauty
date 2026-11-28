import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import { handleError, ok, fail } from "@/lib/api";
import { shopPlanSchema } from "@/lib/validations";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Ctx) {
  try {
    const { companyId } = await requireCompanyContext();
    const { id } = await params;
    const data = shopPlanSchema.partial().parse(await req.json());
    const existing = await prisma.shopPlan.findFirst({ where: { id, companyId } });
    if (!existing) return fail("Plano não encontrado", 404);
    const plan = await prisma.shopPlan.update({
      where: { id },
      data: {
        ...(data.name !== undefined && { name: data.name }),
        ...(data.description !== undefined && { description: data.description || null }),
        ...(data.priceCents !== undefined && { priceCents: data.priceCents }),
        ...(data.creditsPerMonth !== undefined && { creditsPerMonth: data.creditsPerMonth }),
        ...(data.durationMonths !== undefined && { durationMonths: data.durationMonths }),
        ...(data.active !== undefined && { active: data.active }),
        ...(data.sortOrder !== undefined && { sortOrder: data.sortOrder }),
      },
    });
    return ok(plan);
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  try {
    const { companyId } = await requireCompanyContext();
    const { id } = await params;
    const existing = await prisma.shopPlan.findFirst({ where: { id, companyId } });
    if (!existing) return fail("Plano não encontrado", 404);
    // Soft delete: preserve histórico de assinaturas.
    await prisma.shopPlan.update({ where: { id }, data: { active: false } });
    return ok({ message: "Plano desativado" });
  } catch (e) {
    return handleError(e);
  }
}
