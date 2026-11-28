import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import { handleError, ok, fail } from "@/lib/api";
import { getAsaasConfig, getPixQrCode, getPayment } from "@/lib/asaas";

/** Dono consulta a cobrança pendente de um cliente para repassar ao cliente. */
export async function GET(req: NextRequest) {
  try {
    const { companyId } = await requireCompanyContext();
    const clientId = new URL(req.url).searchParams.get("clientId");
    if (!clientId) return fail("Informe o cliente", 400);

    const sub = await prisma.clientSubscription.findFirst({
      where: { companyId, clientId, status: "PENDING" },
      include: { shopPlan: { select: { name: true } }, invoice: true },
      orderBy: { createdAt: "desc" },
    });
    if (!sub) return fail("Nenhuma cobrança pendente", 404);

    const result: any = {
      id: sub.id,
      planName: sub.shopPlan.name,
      amountCents: sub.invoice?.amountCents || 0,
      invoiceUrl: null,
      pixCopyPaste: null,
      pixQrCode: null,
    };

    const providerRef = sub.invoice?.providerRef;
    if (providerRef) {
      try {
        const cfg = await getAsaasConfig();
        if (cfg.configured) {
          const payment = await getPayment(providerRef).catch(() => null);
          if (payment) {
            result.invoiceUrl = payment.invoiceUrl || null;
            if (payment.billingType === "PIX") {
              const pix = await getPixQrCode(providerRef);
              result.pixCopyPaste = pix.payload || payment.pixCopyPaste || null;
              result.pixQrCode = pix.encodedImage || payment.pixQrCode || null;
            }
          }
        }
      } catch { /* mantém os dados locais se o Asaas falhar */ }
    }

    return ok(result);
  } catch (e) {
    return handleError(e);
  }
}
