import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import { handleError, ok, fail } from "@/lib/api";
import { productSchema } from "@/lib/validations";

type Ctx = { params: Promise<{ id: string }> };

async function findOwned(id: string, companyId: string) {
  return prisma.product.findFirst({ where: { id, companyId } });
}

export async function GET(_req: NextRequest, { params }: Ctx) {
  try {
    const { companyId } = await requireCompanyContext();
    const { id } = await params;
    const product = await findOwned(id, companyId);
    if (!product) return fail("Produto não encontrado", 404);
    return ok(product);
  } catch (e) {
    return handleError(e);
  }
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  try {
    const { companyId } = await requireCompanyContext();
    const { id } = await params;
    const existing = await findOwned(id, companyId);
    if (!existing) return fail("Produto não encontrado", 404);

    const data = productSchema.partial().parse(await req.json());
    const product = await prisma.product.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.description !== undefined ? { description: data.description || null } : {}),
        ...(data.category !== undefined ? { category: data.category || null } : {}),
        ...(data.price !== undefined ? { priceCents: Math.round(data.price * 100) } : {}),
        ...(data.quantity !== undefined ? { quantity: data.quantity } : {}),
        ...(data.barcode !== undefined ? { barcode: data.barcode || null } : {}),
        ...(data.imageUrl !== undefined ? { imageUrl: data.imageUrl || null } : {}),
        ...(data.active !== undefined ? { active: data.active } : {}),
      },
    });
    return ok(product);
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  try {
    const { companyId } = await requireCompanyContext();
    const { id } = await params;
    const existing = await findOwned(id, companyId);
    if (!existing) return fail("Produto não encontrado", 404);
    // Soft delete: preserves histórico.
    await prisma.product.update({ where: { id }, data: { active: false } });
    return ok({ message: "Produto desativado" });
  } catch (e) {
    return handleError(e);
  }
}
