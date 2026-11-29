import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { handleError, ok, fail } from "@/lib/api";
import { subscribeShopPlanSchema } from "@/lib/validations";
import { assertClientNotRemoved } from "@/lib/client-access";
import { AsaasError, assertBillingReady, createCheckout, createCharge, ensureCustomer, getAsaasConfig, getPixQrCode } from "@/lib/asaas";

/** Cliente contrata um plano mensal do salão e paga via Asaas. */
export async function POST(req: NextRequest) {
  try {
    const session = await requireAuth();
    if (session.role !== "CLIENT") return fail("Apenas clientes podem contratar planos", 403);
    const { planId, method } = subscribeShopPlanSchema.parse(await req.json());

    const cfg = await getAsaasConfig();
    if (!cfg.configured) return fail("Pagamento online indisponível no momento", 503);

    const plan = await prisma.shopPlan.findUnique({
      where: { id: planId },
      include: { company: true },
    });
    if (!plan || !plan.active) return fail("Plano não encontrado ou inativo", 404);
    await assertClientNotRemoved(session.userId, plan.companyId);
    await assertBillingReady(plan.companyId);

    // Evita assinatura ativa duplicada na mesma salão.
    const activeSub = await prisma.clientSubscription.findFirst({
      where: { companyId: plan.companyId, clientId: session.userId, status: "ACTIVE" },
      orderBy: { currentPeriodEnd: "desc" },
    });
    if (activeSub) return fail("Você já possui um plano ativo nesta salão", 409);
    const pendingSub = await prisma.clientSubscription.findFirst({
      where: { companyId: plan.companyId, clientId: session.userId, status: "PENDING" },
    });
    if (pendingSub) return fail("Você já possui uma cobrança pendente. Pague-a antes de assinar outro plano.", 409);

    const now = new Date();
    const periodEnd = new Date(now.getTime() + plan.durationMonths * 30 * 86400000);
    const number = `BP-${Date.now().toString(36).toUpperCase()}`;

    const invoice = await prisma.shopInvoice.create({
      data: {
        companyId: plan.companyId,
        shopPlanId: plan.id,
        clientId: session.userId,
        number,
        amountCents: plan.priceCents,
        status: "PENDING",
      },
    });

    const subscription = await prisma.clientSubscription.create({
      data: {
        companyId: plan.companyId,
        shopPlanId: plan.id,
        clientId: session.userId,
        status: "PENDING",
        creditsTotal: plan.creditsPerMonth,
        creditsUsed: 0,
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        invoiceId: invoice.id,
      },
    });

    // Cliente Asaas = dono do salão (o dinheiro vai para a carteira dele).
    const customer = await ensureCustomer({
      id: plan.company.id,
      name: plan.company.name,
      email: plan.company.email,
      phone: plan.company.phone,
      cpfCnpj: plan.company.cpfCnpj,
      address: plan.company.address,
      addressNumber: plan.company.addressNumber,
      neighborhood: plan.company.neighborhood,
      city: plan.company.city,
      state: plan.company.state,
      zipCode: plan.company.zipCode,
    });

    // Referência única inclui o ID da assinatura para o webhook identificar o plano.
    const externalReference = `${invoice.number}:${subscription.id}`;

    if (method === "PIX") {
      const payment = await createCharge({
        customerId: customer.id,
        valueCents: plan.priceCents,
        dueDate: new Date(now.getTime() + 3 * 86400000),
        description: `Plano ${plan.name} — ${plan.company.name}`.slice(0, 120),
        externalReference,
      });
      await prisma.shopInvoice.update({ where: { id: invoice.id }, data: { providerRef: payment.id } });
      await prisma.clientSubscription.update({ where: { id: subscription.id }, data: { providerRef: payment.id } });
      const pix = await getPixQrCode(payment.id);
      return ok({
        method: "PIX",
        subscriptionId: subscription.id,
        amountCents: plan.priceCents,
        pixCopyPaste: pix.payload || payment.pixCopyPaste,
        pixQrCode: pix.encodedImage || payment.pixQrCode,
        invoiceUrl: payment.invoiceUrl,
      });
    }

    const checkout = await createCheckout({
      customerId: customer.id,
      valueCents: plan.priceCents,
      description: `Plano ${plan.name} — ${plan.company.name}`.slice(0, 120),
      externalReference,
      billingType: "UNDEFINED",
    });
    await prisma.shopInvoice.update({ where: { id: invoice.id }, data: { providerRef: checkout.id } });
    await prisma.clientSubscription.update({ where: { id: subscription.id }, data: { providerRef: checkout.id } });
    return ok({
      method: "CREDIT_CARD",
      subscriptionId: subscription.id,
      amountCents: plan.priceCents,
      checkoutUrl: checkout.link,
    });
  } catch (e) {
    if (e instanceof AsaasError) return fail(e.message, e.status);
    return handleError(e);
  }
}
