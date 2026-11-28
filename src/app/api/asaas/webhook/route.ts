import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getAsaasConfig } from "@/lib/asaas";
import { creditWallet } from "@/lib/wallet";

/**
 * Webhook do Asaas. Token obrigatório, idempotência transacional por eventId e
 * confirmação de pagamentos (assinaturas da plataforma e planos dos salões).
 */
export async function POST(req: NextRequest) {
  try {
    const cfg = await getAsaasConfig();

    // Token obrigatório: sem ele, qualquer pessoa poderia forjar PAYMENT_CONFIRMED.
    if (!cfg.webhookToken) {
      console.error("[WEBHOOK] ASAAS_WEBHOOK_TOKEN não configurado — recusando evento");
      return NextResponse.json({ error: "Webhook não configurado" }, { status: 503 });
    }
    const received = req.headers.get("asaas-token") || "";
    const a = Buffer.from(received);
    const b = Buffer.from(cfg.webhookToken);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return NextResponse.json({ error: "Invalid token" }, { status: 401 });
    }

    const payload = await req.json();
    // O Asaas envia o eventId no header; exigimosheader para idempotência confiável.
    const eventId = req.headers.get("asaas-event-id");
    const eventType = payload?.event || payload?.eventType || "";
    const payment = payload?.payment || payload?.data?.payment || payload || {};
    const paymentId = payment?.id || null;
    const externalReference = payment?.externalReference as string | undefined;
    const paidValueCents = typeof payment?.value === "number" ? Math.round(payment.value * 100) : null;

    if (!eventId) return NextResponse.json({ error: "Missing event id" }, { status: 400 });

    // Upsert evita corrida entre entregas concorrentes do mesmo evento.
    const event = await prisma.asaasEvent.upsert({
      where: { eventId },
      create: { eventId, eventType, paymentId, payload: payload as any, processed: false },
      update: {},
    });
    if (event.processed) return NextResponse.json({ received: true, duplicate: true });

    if (["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED"].includes(eventType)) {
      const invoice = await prisma.invoice.findFirst({
        where: {
          OR: [
            { providerRef: paymentId },
            ...(externalReference ? [{ number: externalReference }] : []),
          ],
        },
        include: { subscription: true },
      });

      if (invoice && invoice.status !== "PAID" && paidValueCents !== null && paidValueCents !== invoice.amountCents) {
        console.error("[ASAAS WEBHOOK] Valor pago diverge da fatura", { eventId, invoiceId: invoice.id, paidValueCents, expected: invoice.amountCents });
        return NextResponse.json({ error: "Valor pago divergente" }, { status: 400 });
      }

      if (invoice && invoice.status !== "PAID") {
        const paidAt = new Date();
        await prisma.$transaction(async (tx) => {
          await tx.invoice.update({
            where: { id: invoice.id },
            data: { status: "PAID", paidAt, providerRef: paymentId || invoice.providerRef },
          });
          await tx.platformPayment.create({
            data: {
              invoiceId: invoice.id,
              amountCents: invoice.amountCents,
              method: "ASAAS",
              providerRef: paymentId,
              status: "COMPLETED",
              paidAt,
            },
          });
          if (invoice.subscription) {
            const periodEnd = new Date(Math.max(Date.now(), invoice.subscription.currentPeriodEnd.getTime()) + 30 * 86400000);
            await tx.subscription.update({
              where: { id: invoice.subscription.id },
              data: { status: "ACTIVE", currentPeriodEnd: periodEnd, provider: "ASAAS", providerRef: paymentId },
            });
            await tx.company.update({ where: { id: invoice.companyId }, data: { status: "ACTIVE" } });
          }
          await tx.asaasEvent.update({ where: { eventId }, data: { processed: true } });
        });
      }
    }

    // Planos mensais dos salões (externalReference BP-<fatura>:<assinatura>).
    if (["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED"].includes(eventType) && externalReference?.startsWith("BP-")) {
      const [invoiceNumber, subscriptionId] = externalReference.split(":");
      const shopInvoice = await prisma.shopInvoice.findFirst({
        where: {
          OR: [
            { number: invoiceNumber },
            ...(paymentId ? [{ providerRef: paymentId }] : []),
          ],
        },
        include: { subscriptions: true },
      });
      if (shopInvoice && shopInvoice.status !== "PAID") {
        if (paidValueCents !== null && paidValueCents !== shopInvoice.amountCents) {
          console.error("[ASAAS WEBHOOK] Valor pago diverge da fatura do salão", { eventId, invoiceId: shopInvoice.id, paidValueCents, expected: shopInvoice.amountCents });
          return NextResponse.json({ error: "Valor pago divergente" }, { status: 400 });
        }
        const paidAt = new Date();
        await prisma.$transaction(async (tx) => {
          await tx.shopInvoice.update({
            where: { id: shopInvoice.id },
            data: { status: "PAID", paidAt, providerRef: paymentId || shopInvoice.providerRef },
          });
          const sub = subscriptionId
            ? await tx.clientSubscription.findFirst({ where: { id: subscriptionId, invoiceId: shopInvoice.id } })
            : shopInvoice.subscriptions[0];
          if (sub) {
            // Renovação respeita a duração configurada no plano (1, 2, 3 meses...).
            const plan = await tx.shopPlan.findUnique({
              where: { id: sub.shopPlanId },
              select: { durationMonths: true },
            });
            const months = Math.max(1, plan?.durationMonths ?? 1);
            await tx.clientSubscription.update({
              where: { id: sub.id },
              data: {
                status: "ACTIVE",
                provider: "ASAAS",
                providerRef: paymentId || sub.providerRef,
                creditsUsed: 0,
                currentPeriodStart: paidAt,
                currentPeriodEnd: new Date(paidAt.getTime() + months * 30 * 86400000),
              },
            });
          }
          // 100% do valor do plano vai para a carteira interna do salão.
          await creditWallet({
            companyId: shopInvoice.companyId,
            amountCents: shopInvoice.amountCents,
            description: `Pagamento plano ${shopInvoice.number}`,
            tx,
          });

          if (sub) {
            await tx.notification.create({
              data: {
                userId: sub.clientId,
                companyId: shopInvoice.companyId,
                type: "INVOICE",
                title: "Plano ativado",
                message: "Pagamento confirmado! Seu plano está ativo e os créditos foram liberados.",
              },
            });
          }
          // Marca processado na MESMA transação: se falhar, o evento pode ser
          // reentregue sem duplicar crédito na carteira.
          await tx.asaasEvent.update({ where: { eventId }, data: { processed: true } });
        });
      }
    }

    if (eventType === "PAYMENT_OVERDUE" && paymentId) {
      await prisma.$transaction(async (tx) => {
        await tx.invoice.updateMany({ where: { providerRef: paymentId, status: "PENDING" }, data: { status: "FAILED" } });
        await tx.shopInvoice.updateMany({ where: { providerRef: paymentId, status: "PENDING" }, data: { status: "FAILED" } });
        await tx.clientSubscription.updateMany({ where: { providerRef: paymentId, status: "PENDING" }, data: { status: "CANCELLED" } });
        await tx.asaasEvent.update({ where: { eventId }, data: { processed: true } });
      });
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      // Outra entrega concorrente já inseriu o evento; ela vai processá-lo.
      return NextResponse.json({ received: true, duplicate: true });
    }
    console.error("[ASAAS WEBHOOK]", error);
    return NextResponse.json({ error: "Webhook error" }, { status: 500 });
  }
}
