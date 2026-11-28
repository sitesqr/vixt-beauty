import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { handleError, ok } from "@/lib/api";
import { z } from "zod";

export async function GET() {
  try {
    const session = await requireAuth();
    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      select: { id: true, name: true, email: true, phone: true, avatarUrl: true, role: true, createdAt: true },
    });
    return ok(user);
  } catch (e) {
    return handleError(e);
  }
}

// Troca de senha vive em /api/me/password (valida a senha atual e invalida
// outras sessões). Este endpoint altera apenas dados de perfil.
const schema = z.object({
  name: z.string().min(2),
  phone: z.string().optional().nullable(),
});

export async function PUT(req: NextRequest) {
  try {
    const session = await requireAuth();
    const data = schema.parse(await req.json());

    const updated = await prisma.user.update({
      where: { id: session.userId },
      data: { name: data.name, phone: data.phone || null },
      select: { id: true, name: true, email: true, phone: true },
    });
    return ok(updated);
  } catch (e) {
    return handleError(e);
  }
}
