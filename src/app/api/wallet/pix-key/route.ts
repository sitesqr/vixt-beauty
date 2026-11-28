import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import { handleError, ok} from "@/lib/api";
import { z } from "zod";

const schema = z.object({
  pixKey: z.string().trim().min(5, "Informe uma chave PIX válida").max(120, "Chave muito longa") });

/** Salva/atualiza a chave PIX do salão para saques. */
export async function PUT(req: NextRequest) {
  try {
    const { companyId } = await requireCompanyContext();
    const { pixKey } = schema.parse(await req.json());
    const company = await prisma.company.update({
      where: { id: companyId },
      data: { pixKey },
      select: { pixKey: true } });
    return ok(company);
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE() {
  try {
    const { companyId } = await requireCompanyContext();
    await prisma.company.update({ where: { id: companyId }, data: { pixKey: null } });
    return ok({ message: "Chave PIX removida" });
  } catch (e) {
    return handleError(e);
  }
}
