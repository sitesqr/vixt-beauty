import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import { handleError, ok } from "@/lib/api";
import { productSchema } from "@/lib/validations";

/** Produtos do salão — dono gerencia. */
export async function GET() {
  try {
    const { companyId } = await requireCompanyContext();
    const products = await prisma.product.findMany({
      where: { companyId },
      orderBy: [{ active: "desc" }, { name: "asc" }],
    });
    return ok(products);
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { companyId } = await requireCompanyContext();
    const data = productSchema.parse(await req.json());
    const product = await prisma.product.create({
      data: {
        companyId,
        name: data.name,
        description: data.description || null,
        category: data.category || null,
        priceCents: Math.round(data.price * 100),
        quantity: data.quantity,
        barcode: data.barcode || null,
        imageUrl: data.imageUrl || null,
        active: data.active,
      },
    });
    return ok(product, 201);
  } catch (e) {
    return handleError(e);
  }
}
