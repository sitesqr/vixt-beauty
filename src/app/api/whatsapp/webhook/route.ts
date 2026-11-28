import { after, NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyWebhookSignature, markAsRead, type WhatsappCredentials } from "@/lib/whatsapp/client";
import { ensureConversation, handleMessage } from "@/lib/whatsapp/flow";
import { decryptSecret } from "@/lib/whatsapp/crypto";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type MetaMessage = {
  id: string;
  from: string;
  timestamp?: string;
  type?: string;
  text?: { body: string };
  interactive?: { button_reply?: { id: string; title: string }; list_reply?: { id: string; title: string } };
  button?: { text: string };
};

type MetaValue = {
  metadata?: { phone_number_id?: string; display_phone_number?: string };
  contacts?: { wa_id?: string; profile?: { name?: string } }[];
  messages?: MetaMessage[];
  statuses?: { id: string; status: string }[];
};

/**
 * GET: verificação do webhook pelo Meta (hub.challenge).
 * POST: mensagens recebidas. Assinatura HMAC + idempotência por message.id.
 */
export async function GET(req: NextRequest) {
  const q = new URL(req.url).searchParams;
  const mode = q.get("hub.mode");
  const token = q.get("hub.verify_token");
  const challenge = q.get("hub.challenge");

  // Qualquer config ativa com verify token igual é aceita (multi-tenant).
  if (mode === "subscribe" && token && challenge) {
    const configs = await prisma.whatsAppConfig.findMany({
      where: { enabled: true },
      select: { verifyToken: true },
    });
    if (configs.some((c) => decryptSecret(c.verifyToken) === token)) {
      return new NextResponse(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
    }
  }
  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    const signature = req.headers.get("x-hub-signature-256");

    let payload: any;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }

    // Encontra a salão pelo phone_number_id enviado pelo Meta.
    const entries = payload?.entry || [];
    const firstValue: MetaValue | undefined = entries
      .flatMap((entry: any) => entry?.changes || [])
      .find((change: any) => change?.field === "messages")?.value;

    const phoneNumberId = firstValue?.metadata?.phone_number_id;

    const configs = await prisma.whatsAppConfig.findMany({
      where: { enabled: true, ...(phoneNumberId ? { phoneNumberId } : {}) },
      include: { company: { select: { id: true, name: true, slug: true } } },
    });

    if (configs.length === 0) {
      // Número não cadastrado/atvo (ou nenhum bot ativo): responde 200 para não reenviar.
      if (phoneNumberId) console.warn("[WHATSAPP WEBHOOK] Número sem config ativa", phoneNumberId);
      return NextResponse.json({ received: true });
    }

    // Sem App Secret não há como autenticar o remetente: recusa (igual ao webhook do Asaas).
    const secrets = configs.map((c) => ({ config: c, secret: decryptSecret(c.appSecret) }));
    if (secrets.some((s) => !s.secret)) {
      console.error("[WHATSAPP WEBHOOK] Config sem App Secret — recusando evento");
      return NextResponse.json({ error: "Webhook não configurado" }, { status: 503 });
    }

    // A assinatura é válida se casar com o secret de alguma config ativa.
    // (A Meta sempre envia phone_number_id em eventos de mensagem; sem ele, validamos contra todas.)
    const matched = secrets.find((s) => verifyWebhookSignature(rawBody, signature, s.secret));
    if (!matched) {
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
    }
    const config = matched.config;

    if (!phoneNumberId) return NextResponse.json({ received: true });

    const credentials: WhatsappCredentials = {
      phoneNumberId,
      accessToken: decryptSecret(config.accessToken) || "",
    };
    if (!credentials.accessToken) {
      console.error("[WHATSAPP WEBHOOK] Access token não configurado", phoneNumberId);
      return NextResponse.json({ received: true });
    }

    // Idempotência: deduplica por message.id (a Meta reenvia em caso de não-200).
    const messages: MetaMessage[] = entries
      .flatMap((entry: any) => entry?.changes || [])
      .filter((change: any) => change?.field === "messages")
      .flatMap((change: any) => (change?.value?.messages || []) as MetaMessage[]);

    const toProcess: { message: MetaMessage; name?: string }[] = [];
    for (const message of messages) {
      if (!message?.id) continue;
      const event = await prisma.whatsAppEvent.upsert({
        where: { messageId: message.id },
        create: { messageId: message.id, companyId: config.companyId, payload: message as any, processed: false },
        update: {},
      });
      if (!event.processed) {
        const contact = firstValue?.contacts?.find((c) => c.wa_id === message.from);
        toProcess.push({ message, name: contact?.profile?.name });
      }
    }

    // Processa fora do ciclo da resposta: o Meta recebe 200 imediatamente.
    if (toProcess.length > 0) {
      after(async () => {
        for (const { message, name } of toProcess) {
          try {
            const text =
              message.text?.body ||
              message.interactive?.button_reply?.id ||
              message.interactive?.list_reply?.id ||
              message.button?.text ||
              "";
            const conversation = await ensureConversation(config.companyId, message.from);
            if (message.id) await markAsRead(credentials, message.id).catch(() => {});
            await handleMessage(
              conversation,
              { id: message.id, text, name },
              {
                company: config.company,
                config: { greetingMessage: config.greetingMessage, aiEnabled: config.aiEnabled },
                credentials,
              }
            );
            await prisma.whatsAppEvent.update({ where: { messageId: message.id }, data: { processed: true } });
          } catch (error) {
            console.error("[WHATSAPP WEBHOOK] Falha ao processar mensagem", message.id, error);
          }
        }
      });
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error("[WHATSAPP WEBHOOK] Erro", error);
    // Sempre 200: evitar que a Meta reenvie um payload que já processamos.
    return NextResponse.json({ received: true, error: "internal" });
  }
}
