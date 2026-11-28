import "server-only";
import { prisma } from "./prisma";
import { sendEmail } from "./email";

const MS_DAY = 86400000;

/**
 * Avisos de vencimento dos planos mensais do salão:
 * - 3 dias antes, 1 dia antes e no dia: notificação no app + e-mail.
 * - Após o vencimento: marca a assinatura como EXPIRED (bloqueia novos agendamentos).
 * Seguro para executar várias vezes por dia (dedupe por dia calendário).
 */
export async function processSubscriptionReminders() {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const results = { expiring: 0, expired: 0, errors: 0 };

  const expired = await prisma.clientSubscription.findMany({
    where: { status: "ACTIVE", currentPeriodEnd: { lt: now } },
    include: {
      client: { select: { id: true, name: true, email: true } },
      company: { select: { id: true, name: true, ownerId: true } },
      shopPlan: { select: { name: true } },
    },
  });
  for (const sub of expired) {
    try {
      await prisma.$transaction(async (tx) => {
        const current = await tx.clientSubscription.findUnique({ where: { id: sub.id } });
        if (!current || current.status !== "ACTIVE") return;
        await tx.clientSubscription.update({ where: { id: sub.id }, data: { status: "EXPIRED" } });

        const msg = `Seu plano "${sub.shopPlan.name}" no ${sub.company.name} venceu. Renove o pagamento para voltar a usar os créditos e agendar.`;
        await tx.notification.create({
          data: { userId: sub.client.id, companyId: sub.company.id, type: "INVOICE", title: "Plano vencido", message: msg },
        });
        await tx.notification.create({
          data: {
            userId: sub.company.ownerId,
            companyId: sub.company.id,
            type: "INVOICE",
            title: "Plano de cliente vencido",
            message: `O plano "${sub.shopPlan.name}" de ${sub.client.name} venceu e foi bloqueado.`,
          },
        });
      });
      if (sub.client.email) {
        await sendEmail({
          to: sub.client.email,
          subject: "Seu plano VIXT Beauty venceu",
          text: `Seu plano "${sub.shopPlan.name}" no ${sub.company.name} venceu. Regularize o pagamento para voltar a agendar.`,
        });
      }
      results.expired++;
    } catch (e) {
      console.error("[REMINDERS] erro ao expirar", sub.id, e);
      results.errors++;
    }
  }

  const upcoming = await prisma.clientSubscription.findMany({
    where: {
      status: "ACTIVE",
      currentPeriodEnd: { gte: today, lte: new Date(today.getTime() + 3 * MS_DAY) },
    },
    include: {
      client: { select: { id: true, name: true, email: true } },
      company: { select: { id: true, name: true, ownerId: true } },
      shopPlan: { select: { name: true } },
    },
  });

  for (const sub of upcoming) {
    const end = sub.currentPeriodEnd;
    const endDay = new Date(end.getFullYear(), end.getMonth(), end.getDate());
    const daysLeft = Math.round((endDay.getTime() - today.getTime()) / MS_DAY);
    const label = daysLeft <= 0 ? "hoje" : daysLeft === 1 ? "amanhã" : `em ${daysLeft} dias`;

    try {
      // Notificação e e-mail compartilham o MESMO dedupe por dia calendário:
      // se o cron rodar duas vezes no dia, o cliente recebe apenas um aviso.
      let alreadyNotified = false;
      await prisma.$transaction(async (tx) => {
        const msg = `Seu plano "${sub.shopPlan.name}" no ${sub.company.name} vence ${label} (${end.toLocaleDateString("pt-BR")}). Renove para não perder os créditos.`;
        const since = new Date(today.getTime());
        const duplicate = await tx.notification.findFirst({
          where: { userId: sub.client.id, companyId: sub.company.id, type: "INVOICE", title: "Plano vencendo", createdAt: { gte: since } },
        });
        alreadyNotified = Boolean(duplicate);
        if (!duplicate) {
          await tx.notification.create({
            data: { userId: sub.client.id, companyId: sub.company.id, type: "INVOICE", title: "Plano vencendo", message: msg },
          });
        }
      });
      if (!alreadyNotified && sub.client.email) {
        await sendEmail({
          to: sub.client.email,
          subject: `Seu plano VIXT Beauty vence ${label}`,
          text: `Seu plano "${sub.shopPlan.name}" no ${sub.company.name} vence ${label} (${end.toLocaleDateString("pt-BR")}). Renove para não perder os créditos.`,
        });
      }
      results.expiring++;
    } catch (e) {
      console.error("[REMINDERS] erro ao avisar", sub.id, e);
      results.errors++;
    }
  }

  return results;
}
