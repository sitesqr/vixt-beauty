import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { handleError, ok, fail } from "@/lib/api";
import { z } from "zod";
import { assertClientNotRemoved } from "@/lib/client-access";
import { AsaasError, assertBillingReady, createCheckout, createCharge, ensureCustomer, getAsaasConfig, getPixQrCode } from "@/lib/asaas";

type Ctx = { params: Promise<{ id: string }> };

const paySchema = z.object({ method: z.enum(["PIX", "CREDIT_CARD"]).default("PIX") });

/** Cliente ou dono do salão gera (re)gera o pagamento de uma assinatura pendente. */
export async function POST(req: NextRequest, { params }: Ctx) {
  try {
    const session = await requireAuth();
    const { id } = await params;
    const { method } = paySchema.parse(await req.json());

    const sub = await prisma.clientSubscription.findFirst({
      where: {
        id,
        status: { in: ["PENDING", "EXPIRED"] },
        ...(session.role === "CLIENT"
          ? { clientId: session.userId }
          : { companyId: session.companyId || "__none__" }),
      },
      include: { shopPlan: true, company: true, invoice: true },
    });
    if (!sub) return fail("Cobrança não encontrada", 404);
    if (session.role === "CLIENT") await assertClientNotRemoved(session.userId, sub.companyId);
    if (!sub.shopPlan.active) return fail("Plano indisponível", 404);

    const cfg = await getAsaasConfig();
    if (!cfg.configured) return fail("Pagamento online indisponível no momento", 503);
    await assertBillingReady(sub.companyId);

    const company = sub.company;
    const customer = await ensureCustomer({
      id: company.id,
      name: company.name,
      email: company.email,
      phone: company.phone,
      cpfCnpj: company.cpfCnpj,
      address: company.address,
      addressNumber: company.addressNumber,
      neighborhood: company.neighborhood,
      city: company.city,
      state: company.state,
      zipCode: company.zipCode,
    });

    // Reaproveita a fatura pendente ou cria uma nova se não houver.
    let invoice = sub.invoice;
    if (!invoice || invoice.status === "PAID") {
      invoice = await prisma.shopInvoice.create({
        data: {
          companyId: company.id,
          shopPlanId: sub.shopPlanId,
          clientId: sub.clientId,
          number: `BP-${Date.now().toString(36).toUpperCase()}`,
          amountCents: sub.shopPlan.priceCents,
          status: "PENDING",
        },
      });
      await prisma.clientSubscription.update({ where: { id: sub.id }, data: { invoiceId: invoice.id } });
    }

    const externalReference = `${invoice.number}:${sub.id}`;
    const now = new Date();

    if (method === "PIX") {
      const payment = await createCharge({
        customerId: customer.id,
        valueCents: invoice.amountCents,
        dueDate: new Date(now.getTime() + 3 * 86400000),
        description: `Plano ${sub.shopPlan.name} — ${company.name}`.slice(0, 120),
        externalReference,
      });
      await prisma.shopInvoice.update({ where: { id: invoice.id }, data: { providerRef: payment.id } });
      await prisma.clientSubscription.update({ where: { id: sub.id }, data: { providerRef: payment.id, status: "PENDING" } });
      const pix = await getPixQrCode(payment.id);
      return ok({ method: "PIX", amountCents: invoice.amountCents, pixCopyPaste: pix.payload || payment.pixCopyPaste, pixQrCode: pix.encodedImage || payment.pixQrCode, invoiceUrl: payment.invoiceUrl });
    }

    const checkout = await createCheckout({
      customerId: customer.id,
      valueCents: invoice.amountCents,
      description: `Plano ${sub.shopPlan.name} — ${company.name}`.slice(0, 120),
      externalReference,
      billingType: "UNDEFINED",
    });
    await prisma.shopInvoice.update({ where: { id: invoice.id }, data: { providerRef: checkout.id } });
    await prisma.clientSubscription.update({ where: { id: sub.id }, data: { providerRef: checkout.id, status: "PENDING" } });
    return ok({ method: "CREDIT_CARD", amountCents: invoice.amountCents, checkoutUrl: checkout.link });
  } catch (e) {
    if (e instanceof AsaasError) return fail(e.message, e.status);
    return handleError(e);
  }
}
