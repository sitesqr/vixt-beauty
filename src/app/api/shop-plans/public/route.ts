import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleError, ok, fail } from "@/lib/api";
import { checkBillingReadiness } from "@/lib/asaas";
import { getSession } from "@/lib/auth";
import { assertClientNotRemoved } from "@/lib/client-access";

/** Planos ativos de um salão — público (vitrine/área do cliente). */
export async function GET(req: NextRequest) {
  try {
    const companyId = new URL(req.url).searchParams.get("companyId");
    if (!companyId) return fail("Informe o salão", 400);
    const session = await getSession();
    if (session?.role === "CLIENT") await assertClientNotRemoved(session.userId, companyId);
    // Salões suspensos/cancelados não devem oferecer planos na vitrine.
    const company = await prisma.company.findFirst({
      where: { id: companyId, status: { notIn: ["SUSPENDED", "CANCELLED"] } },
      select: { id: true, cpfCnpj: true, addressNumber: true, zipCode: true },
    });
    if (!company) return fail("Salão indisponível", 403);
    const plans = await prisma.shopPlan.findMany({
      where: { companyId, active: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: {
        id: true, name: true, description: true, priceCents: true,
        creditsPerMonth: true, durationMonths: true,
      },
    });
    // Sem dados fiscais o Asaas não emite cobrança. O cliente não pode resolver
    // isso, então a UI apenas desabilita os botões e avisa, sem expor o motivo.
    const billingReady = checkBillingReadiness(company).ready;
    return ok({ plans, billingReady });
  } catch (e) {
    return handleError(e);
  }
}
