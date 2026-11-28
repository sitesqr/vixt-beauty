import "server-only";
import { createHmac, timingSafeEqual } from "crypto";

const GRAPH_URL = "https://graph.facebook.com/v21.0";

export type WhatsappCredentials = {
  phoneNumberId: string;
  accessToken: string;
};

type TextMessage = {
  messaging_product: "whatsapp";
  recipient_type: "individual";
  to: string;
  type: "text";
  text: { preview_url: false; body: string };
};

type ButtonMessage = {
  messaging_product: "whatsapp";
  recipient_type: "individual";
  to: string;
  type: "interactive";
  interactive: {
    type: "button";
    body: { text: string };
    action: { buttons: { type: "reply"; id: string; title: string }[] };
  };
};

type ListMessage = {
  messaging_product: "whatsapp";
  recipient_type: "individual";
  to: string;
  type: "interactive";
  interactive: {
    type: "list";
    body: { text: string };
    action: {
      button: string;
      sections: { title?: string; rows: { id: string; title: string; description?: string }[] }[];
    };
  };
};

export type SendResult = { ok: boolean; error?: string };

/** Envia texto simples. */
export async function sendText(
  credentials: WhatsappCredentials,
  to: string,
  body: string
): Promise<SendResult> {
  const payload: TextMessage = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "text",
    text: { preview_url: false, body: body.slice(0, 4096) },
  };
  return post(credentials, payload);
}

/** Envia até 3 botões de resposta rápida (limite da API da Meta). */
export async function sendButtons(
  credentials: WhatsappCredentials,
  to: string,
  body: string,
  buttons: { id: string; title: string }[]
): Promise<SendResult> {
  const payload: ButtonMessage = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: body.slice(0, 1024) },
      action: { buttons: buttons.slice(0, 3).map((b) => ({ type: "reply", id: b.id.slice(0, 256), title: b.title.slice(0, 20) })) },
    },
  };
  return post(credentials, payload);
}

/** Envia lista selecionável (mais de 3 opções). */
export async function sendList(
  credentials: WhatsappCredentials,
  to: string,
  body: string,
  buttonLabel: string,
  sections: { title?: string; rows: { id: string; title: string; description?: string }[] }[]
): Promise<SendResult> {
  const payload: ListMessage = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: body.slice(0, 1024) },
      action: { button: buttonLabel.slice(0, 20), sections: sections.slice(0, 10) },
    },
  };
  return post(credentials, payload);
}

/** Confirma a leitura da mensagem (marca como lida no WhatsApp). */
export async function markAsRead(credentials: WhatsappCredentials, messageId: string): Promise<void> {
  await post(credentials, {
    messaging_product: "whatsapp",
    status: "read",
    message_id: messageId,
  } as any);
}

async function post(credentials: WhatsappCredentials, payload: unknown): Promise<SendResult> {
  const { phoneNumberId, accessToken } = credentials;
  if (!phoneNumberId || !accessToken) return { ok: false, error: "Credenciais do WhatsApp não configuradas" };

  try {
    const res = await fetch(`${GRAPH_URL}/${phoneNumberId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      cache: "no-store",
    });
    if (!res.ok) {
      const details = await res.text().catch(() => "");
      console.error("[WHATSAPP] Falha ao enviar mensagem", res.status, details.slice(0, 500));
      return { ok: false, error: `Falha ao enviar (${res.status})` };
    }
    return { ok: true };
  } catch (error) {
    console.error("[WHATSAPP] Erro de rede ao enviar", error);
    return { ok: false, error: "Erro de rede ao enviar mensagem" };
  }
}

/** Valida assinatura X-Hub-Signature-256 da Meta sobre o corpo BRUTO da requisição. */
export function verifyWebhookSignature(rawBody: string, signatureHeader: string | null, appSecret: string | null): boolean {
  if (!appSecret) return false;
  if (!signatureHeader?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const received = signatureHeader.slice(7);
  if (expected.length !== received.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(received));
}
