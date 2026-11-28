import { NextRequest } from "next/server";
import { handleError, ok, fail } from "@/lib/api";
import { processSubscriptionReminders } from "@/lib/subscription-reminders";

/**
 * Job de vencimento de planos. Protegido por CRON_SECRET.
 * Agende uma chamada diária (ex.: Render Cron Job) para:
 *   GET /api/cron/subscription-reminders
 * com o header Authorization: Bearer <CRON_SECRET>.
 */
export async function GET(req: NextRequest) {
  try {
    const secret = process.env.CRON_SECRET;
    if (!secret) return fail("CRON_SECRET não configurado", 503);
    const auth = req.headers.get("authorization");
    if (auth !== `Bearer ${secret}`) return fail("Não autorizado", 401);

    const result = await processSubscriptionReminders();
    return ok(result);
  } catch (e) {
    return handleError(e);
  }
}
