import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import { handleError, ok, fail } from "@/lib/api";
import { companyBillingSchema } from "@/lib/validations";
import { checkBillingReadiness } from "@/lib/asaas";

/** Atualiza apenas os dados fiscais/endereço do salão usados nas cobranças. */
export async function PATCH(req: NextRequest) {
  try {
    const { companyId } = await requireCompanyContext();
    const body = companyBillingSchema.parse(await req.json());

    const company = await prisma.company.update({
      where: { id: companyId },
      data: {
        cpfCnpj: body.cpfCnpj.replace(/\D/g, ""),
        address: body.address || null,
        addressNumber: body.addressNumber,
        neighborhood: body.neighborhood || null,
        zipCode: body.zipCode,
        city: body.city || null,
        state: body.state || null,
      },
      select: { cpfCnpj: true, addressNumber: true, zipCode: true },
    });

    return ok({ billingReady: checkBillingReadiness(company).ready });
  } catch (e) {
    return handleError(e);
  }
}

/** Retorna o status e os dados atuais de cobrança do salão. */
export async function GET() {
  try {
    const { companyId } = await requireCompanyContext();
    const company = await prisma.company.findUnique({
      where: { id: companyId },
      select: {
        cpfCnpj: true, address: true, addressNumber: true,
        neighborhood: true, zipCode: true, city: true, state: true,
      },
    });
    if (!company) return fail("Salão não encontrado", 404);
    return ok({ ...company, ...checkBillingReadiness(company) });
  } catch (e) {
    return handleError(e);
  }
}
