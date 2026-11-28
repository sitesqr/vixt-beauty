import "server-only";

/** Envio transacional via Resend. Sem chave configurada, é ignorado com segurança. */
export async function sendEmail(params: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return { sent: false, reason: "RESEND_API_KEY não configurada" };

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || "VIXT Beauty <onboarding@resend.dev>",
        to: [params.to],
        subject: params.subject,
        text: params.text,
        ...(params.html ? { html: params.html } : {}),
      }),
      cache: "no-store",
    });
    if (!res.ok) {
      console.error("[EMAIL] Falha ao enviar", res.status, await res.text());
      return { sent: false, reason: `HTTP ${res.status}` };
    }
    return { sent: true };
  } catch (e: any) {
    console.error("[EMAIL] Erro", e?.message);
    return { sent: false, reason: e?.message };
  }
}
