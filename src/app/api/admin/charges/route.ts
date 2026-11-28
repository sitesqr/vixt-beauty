import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { handleError, ok, fail } from "@/lib/api";
import { InvoiceStatus } from "@prisma/client";

export async function GET(req: NextRequest) {
  try {
    await requireRole("SUPER_ADMIN");
    const status = new URL(req.url).searchParams.get("status");
    if (status && !Object.values(InvoiceStatus).includes(status as InvoiceStatus)) return fail("Status inválido", 400);
    const invoices = await prisma.invoice.findMany({
      where: status ? { status: status as InvoiceStatus } : {},
      orderBy: { createdAt: "desc" },
      include: {
        company: { select: { name: true, slug: true } },
        payments: true,
      },
    });
    return ok(invoices);
  } catch (e) {
    return handleError(e);
  }
}
