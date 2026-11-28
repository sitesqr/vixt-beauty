import { NextRequest } from "next/server";
import { createHash } from "crypto";
import { prisma } from "@/lib/prisma";
import { generateToken } from "@/lib/auth";
import { handleError, ok } from "@/lib/api";
import { forgotPasswordSchema } from "@/lib/validations";
import { sendEmail } from "@/lib/email";

export async function POST(req: NextRequest) {
  try {
    const { email } = forgotPasswordSchema.parse(await req.json());
    const user = await prisma.user.findUnique({ where: { email } });

    // Sempre responde sucesso — não revela quais e-mails existem.
    if (user) {
      const token = generateToken();
      const tokenHash = createHash("sha256").update(token).digest("hex");
      await prisma.passwordReset.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });

      const baseUrl = process.env.RENDER_EXTERNAL_URL || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3001";
      const link = `${baseUrl.replace(/\/$/, "")}/redefinir-senha?token=${encodeURIComponent(token)}`;
      await sendEmail({
        to: email,
        subject: "Redefinição de senha — VIXT Beauty",
        text: `Recebemos um pedido para redefinir sua senha. Acesse o link abaixo em até 1 hora:\n\n${link}\n\nSe não foi você, ignore este e-mail.`,
      });
    }

    return ok({ message: "Se este e-mail estiver cadastrado, você receberá as instruções em breve." });
  } catch (error) {
    return handleError(error);
  }
}
