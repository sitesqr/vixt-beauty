import { NextRequest } from "next/server";
import { createHash } from "crypto";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { requireAuth, hashPassword, verifyPassword } from "@/lib/auth";
import { handleError, ok, fail } from "@/lib/api";
import { changePasswordSchema } from "@/lib/validations";

const COOKIE_NAME = "vixt_beauty_session";

/** Troca a senha do usuário autenticado e invalida as outras sessões. */
export async function PUT(req: NextRequest) {
  try {
    const session = await requireAuth();
    const data = changePasswordSchema.parse(await req.json());

    const user = await prisma.user.findUnique({ where: { id: session.userId } });
    if (!user) return fail("Usuário não encontrado", 404);

    // Contas Google podem definir a primeira senha sem informar a atual.
    if (user.passwordHash) {
      if (!data.currentPassword || !(await verifyPassword(data.currentPassword, user.passwordHash))) {
        return fail("Senha atual incorreta", 400);
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: session.userId },
        data: { passwordHash: await hashPassword(data.newPassword), authProvider: "CREDENTIALS" },
      });

      // Mantém a sessão atual e desloga os outros dispositivos.
      const jwt = (await cookies()).get(COOKIE_NAME)?.value;
      const currentHash = jwt ? createHash("sha256").update(jwt).digest("hex") : null;
      await tx.session.deleteMany({
        where: {
          userId: session.userId,
          ...(currentHash ? { tokenHash: { not: currentHash } } : {}),
        },
      });
    });

    return ok({ message: "Senha alterada com sucesso" });
  } catch (e) {
    return handleError(e);
  }
}
