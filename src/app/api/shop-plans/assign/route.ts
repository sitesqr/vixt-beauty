import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireCompanyContext } from "@/lib/auth";
import { handleError, ok, fail } from "@/lib/api";
import { assignShopPlanSchema } from "@/lib/validations";
import { AsaasError, assertBillingReady, createCheckout, createCharge, ensureCustomer, getAsaasConfig, getPixQrCode } from "@/lib/asaas";
import { sendEmail } from "@/lib/email";

/**
 * Dono do salão atribui um plano mensal a um cliente e gera a cobrança.
 * A assinatura só é ativada (e a carteira creditada) depois que o pagamento
 * for confirmado pelo webhook do Asaas.
 */
export async function POST(req: NextRequest) {
  try {
    const { companyId } = await requireCompanyContext();
    const { clientId, planId, method = "PIX" } = assignShopPlanSchema.parse(await req.json());

    const [plan, client, company] = await Promise.all([
      prisma.shopPlan.findFirst({ where: { id: planId, companyId } }),
      prisma.user.findFirst({ where: { id: clientId, role: "CLIENT" }, select: { id: true, name: true, email: true } }),
      prisma.company.findUnique({ where: { id: companyId } }),
    ]);

    if (!plan || !plan.active) return fail("Plano não encontrado ou inativo", 404);
    if (!client) return fail("Cliente não encontrado", 404);
    if (!company) return fail("Salão não encontrada", 404);

    const activeSub = await prisma.clientSubscription.findFirst({
      where: { companyId, clientId, status: "ACTIVE" },
      orderBy: { currentPeriodEnd: "desc" },
    });
    if (activeSub) return fail("Este cliente já possui um plano ativo nesta salão", 409);

    const pendingSub = await prisma.clientSubscription.findFirst({
      where: { companyId, clientId, status: "PENDING" },
      orderBy: { createdAt: "desc" },
    });
    if (pendingSub) return fail("Este cliente já possui uma cobrança pendente nesta salão", 409);

    // Renovação: cancela a assinatura vencida anterior para não acumular registros.
    await prisma.clientSubscription.updateMany({
      where: { companyId, clientId, status: "EXPIRED" },
      data: { status: "CANCELLED" },
    });

    const cfg = await getAsaasConfig();
    if (!cfg.configured) return fail("Pagamento online indisponível no momento", 503);
    await assertBillingReady(companyId);

    const now = new Date();
    const periodEnd = new Date(now.getTime() + plan.durationMonths * 30 * 86400000);
    const number = `BP-${Date.now().toString(36).toUpperCase()}`;

    // Fatura + assinatura PENDING (sem créditos e sem carteira creditada).
    const invoice = await prisma.shopInvoice.create({
      data: { companyId, shopPlanId: plan.id, clientId, number, amountCents: plan.priceCents, status: "PENDING" },
    });
    const subscription = await prisma.clientSubscription.create({
      data: {
        companyId,
        shopPlanId: plan.id,
        clientId,
        status: "PENDING",
        provider: "ASAAS",
        creditsTotal: plan.creditsPerMonth,
        creditsUsed: 0,
        currentPeriodStart: now,
        currentPeriodEnd: periodEnd,
        invoiceId: invoice.id,
      },
    });

    // Cliente Asaas = dono do salão (o dinheiro vai para a carteira dele).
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

    const externalReference = `${invoice.number}:${subscription.id}`;
    let result: Record<string, unknown>;

    if (method === "PIX") {
      const payment = await createCharge({
        customerId: customer.id,
        valueCents: plan.priceCents,
        dueDate: new Date(now.getTime() + 3 * 86400000),
        description: `Plano ${plan.name} — ${company.name}`.slice(0, 120),
        externalReference,
      });
      await prisma.shopInvoice.update({ where: { id: invoice.id }, data: { providerRef: payment.id } });
      await prisma.clientSubscription.update({ where: { id: subscription.id }, data: { providerRef: payment.id } });
      const pix = await getPixQrCode(payment.id);
      result = {
        method: "PIX",
        subscriptionId: subscription.id,
        amountCents: plan.priceCents,
        pixCopyPaste: pix.payload || payment.pixCopyPaste,
        pixQrCode: pix.encodedImage || payment.pixQrCode,
        invoiceUrl: payment.invoiceUrl,
      };
    } else {
      const checkout = await createCheckout({
        customerId: customer.id,
        valueCents: plan.priceCents,
        description: `Plano ${plan.name} — ${company.name}`.slice(0, 120),
        externalReference,
        billingType: "UNDEFINED",
      });
      await prisma.shopInvoice.update({ where: { id: invoice.id }, data: { providerRef: checkout.id } });
      await prisma.clientSubscription.update({ where: { id: subscription.id }, data: { providerRef: checkout.id } });
      result = {
        method: "CREDIT_CARD",
        subscriptionId: subscription.id,
        amountCents: plan.priceCents,
        checkoutUrl: checkout.link,
      };
    }

    // Avisa o cliente (app + e-mail) que há uma cobrança pendente.
    const msg = `O plano "${plan.name}" da ${company.name} foi atribuído a você. Valor: R$ ${(plan.priceCents / 100).toFixed(2).replace(".", ",")}. Aguardando pagamento para liberar os créditos.`;
    await prisma.notification.create({
      data: { userId: client.id, companyId, type: "INVOICE", title: "Cobrança de plano pendente", message: msg },
    });
    if (client.email) {
      await sendEmail({ to: client.email, subject: "Cobrança de plano — VIXT Beauty", text: msg });
    }

    return ok(result, 201);
  } catch (e) {
    if (e instanceof AsaasError) return fail(e.message, e.status);
    return handleError(e);
  }
}
