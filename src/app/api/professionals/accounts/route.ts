import { requireCompanyContext } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { handleError, ok } from "@/lib/api";

/** Contas com role PROFESSIONAL vinculadas ao salão, para vincular ao registro do profissional. */
export async function GET() {
  try {
    const { companyId } = await requireCompanyContext();
    const users = await prisma.user.findMany({
      where: {
        role: "PROFESSIONAL",
        memberships: { some: { companyId } },
      },
      select: { id: true, name: true, email: true },
      orderBy: { name: "asc" },
    });
    return ok(users);
  } catch (e) {
    return handleError(e);
  }
}
