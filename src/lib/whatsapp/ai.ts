import "server-only";

export type Intent = {
  action: "services" | "availability" | "book" | "cancel" | "confirm" | "help" | "menu" | "unknown";
  serviceQuery?: string;
  professionalQuery?: string;
  date?: string; // YYYY-MM-DD
  time?: string; // HH:mm
  confidence: number;
};

const STOPWORDS = new Set([
  "o", "a", "os", "as", "um", "uma", "uns", "umas", "de", "do", "da", "dos", "das",
  "em", "no", "na", "nos", "nas", "para", "por", "com", "sem", "que", "qual", "quais",
  "quero", "queria", "gostaria", "preciso", "eu", "me", "mim", "pra", "pro", "pela",
  "pelo", "se", "hoje", "amanha", "amanhã", "dia", "horario", "horário", "horas",
  "atendimento", "fazer", "marcar", "agendar", "reservar", "serve", "tem", "tempo",
  "voce", "você", "barba", "cabelo", "oi", "ola", "olá", "bom", "boa", "tarde", "manha",
]);

/** Normaliza texto para comparação (sem acentos, minúsculas). */
export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Extrai tokens significativos (remove stopwords). */
export function keywords(text: string): string[] {
  return normalize(text)
    .split(" ")
    .filter((word) => word.length > 2 && !STOPWORDS.has(word));
}

/** Reconhece datas em linguagem natural (hoje, amanhã, dd/mm, nome do dia). */
export function extractDate(text: string, now = new Date()): string | undefined {
  const t = normalize(text);
  const spNow = new Date(now.toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const yyyy = spNow.getFullYear();
  const mm = String(spNow.getMonth() + 1).padStart(2, "0");
  const dd = String(spNow.getDate()).padStart(2, "0");
  const today = `${yyyy}-${mm}-${dd}`;

  if (/\bhoje\b/.test(t)) return today;
  if (/\bamanha\b/.test(t)) {
    const d = new Date(spNow.getTime() + 86_400_000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  const numeric = text.match(/\b(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?\b/);
  // (mantém o regex sobre o texto original: normalize() removeria as barras)
  if (numeric) {
    let day = Number(numeric[1]);
    let month = Number(numeric[2]);
    // Formato brasileiro é dd/mm; só inverte se o 2º número não pode ser mês.
    if (month > 12 && day <= 12) [day, month] = [month, day];
    let year = numeric[3] ? Number(numeric[3]) : yyyy;
    if (year < 100) year += 2000;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }

  const days: Record<string, number> = {
    domingo: 0, segunda: 1, terca: 2, terca_feira: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6,
  };
  for (const [name, target] of Object.entries(days)) {
    if (t.includes(name)) {
      const current = spNow.getDay();
      let diff = (target - current + 7) % 7;
      if (diff === 0) diff = 7;
      const d = new Date(spNow.getTime() + diff * 86_400_000);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }
  }
  return undefined;
}

/** Reconhece horários como "14h", "14:30", "2 da tarde", "às 15". */
export function extractTime(text: string): string | undefined {
  // Remove datas antes de procurar horários, para não confundir "26/11" com "26h".
  const withoutDates = text.replace(/\b\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?\b/g, " ");
  // Preserva ":" e "h" para reconhecer 14:30 / 14h, mas remove acentos.
  const t = withoutDates
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9:\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // Formato explícito: 14:30, 14h30, 14h, 14:30h
  const explicit = t.match(/\b([01]?\d|2[0-3])(?:[:h](\d{2})?)?\s*(h|horas?)?\b/);
  if (explicit && /[:h]/.test(explicit[0])) {
    const h = Number(explicit[1]);
    const m = explicit[2] ? Number(explicit[2]) : 0;
    if (h <= 23 && m < 60) {
      if (h < 8 && /\b(tarde|noite)\b/.test(t) && !/\b(manha|manhã)\b/.test(t)) {
        return `${String(h + 12).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
      }
      return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    }
  }

  // "às 15", "as 15", "15 da tarde"
  const afterPrep = t.match(/\b(?:as|as|por)\s+([01]?\d|2[0-3])\b/);
  if (afterPrep) {
    const h = Number(afterPrep[1]);
    if (h < 8 && /\b(tarde|noite)\b/.test(t)) return `${String(h + 12).padStart(2, "0")}:00`;
    return `${String(h).padStart(2, "0")}:00`;
  }
  return undefined;
}

type Catalog = {
  services: { id: string; name: string; description?: string | null; priceCents: number }[];
  professionals: { id: string; name: string; specialties: string[] }[];
};

/** Casamento fuzzy simples: maior sobreposição de tokens entre a mensagem e o nome. */
function bestMatch(text: string, items: { id: string; name: string; extra?: string }[]) {
  const tokens = new Set([...keywords(text), ...normalize(text).split(" ")]);
  let best: { id: string; name: string; score: number } | null = null;
  for (const item of items) {
    const nameTokens = normalize(`${item.name} ${item.extra || ""}`).split(" ").filter((w) => w.length > 2);
    const nameSet = new Set(nameTokens);
    let score = 0;
    for (const token of tokens) if (nameSet.has(token)) score += 2;
    for (const token of nameTokens) if (normalize(text).includes(token)) score += 1;
    if (score > 0 && (!best || score > best.score)) best = { id: item.id, name: item.name, score };
  }
  return best;
}

/** Interpretação determinística (fallback quando IA não está disponível). */
export function interpretRuleBased(text: string, catalog: Catalog, now = new Date()): Intent {
  const t = normalize(text);

  const service = bestMatch(text, catalog.services.map((s) => ({ ...s, extra: s.description || "" })));
  const professional = bestMatch(text, catalog.professionals.map((p) => ({ ...p, extra: p.specialties.join(" ") })));
  const date = extractDate(text, now);
  const time = extractTime(text);

  let action: Intent["action"] = "unknown";
  if (/\b(cancelar|cancel|cancela|desmarcar)\b/.test(t)) action = "cancel";
  else if (/\b(servicos|serviços|precos|preços|cardapio|cardápio|tabela|quanto custa|valores|o que oferecem)\b/.test(t)) action = "services";
  else if (/\b(horarios|horários|horas|disponivel|disponível|livre|vaga|agenda)\b/.test(t)) action = "availability";
  else if (/\b(agendar|marcar|reservar|quero|queria|gostaria|preciso|fazer|marca|agenda)\b/.test(t)) action = "book";
  else if (/\b(sim|confirmar|confirmo|certo|ok|pode ser|combina)\b/.test(t)) action = "confirm";
  else if (/\b(oi|ola|olá|bom dia|boa tarde|boa noite|ajuda|help|menu|opcoes|opções)\b/.test(t)) action = "menu";
  else if (service || professional || date || time) action = "book";

  return {
    action,
    serviceQuery: service?.id,
    professionalQuery: professional?.id,
    date,
    time,
    confidence: service || professional ? 0.7 : 0.5,
  };
}

type AiResult = Intent & { rawService?: string; rawProfessional?: string };

/** Interpretação via LLM (OpenAI-compatible). Retorna null se não configurada/falhar. */
export async function interpretWithAI(
  text: string,
  catalog: Catalog,
  now = new Date()
): Promise<AiResult | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  if (!apiKey) return null;

  const today = new Date(now.toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const context = {
    hoje: `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`,
    fuso: "America/Sao_Paulo",
    servicos: catalog.services.map((s) => ({ id: s.id, nome: s.name, descricao: s.description })),
    profissionais: catalog.professionals.map((p) => ({ id: p.id, nome: p.name, especialidades: p.specialties })),
  };

  const system = `Você é o interpretador de mensagens de um bot de WhatsApp de salão.
Analise a mensagem do cliente e retorne APENAS um objeto JSON válido, sem texto adicional, com:
- action: um de "services" (pedir lista de serviços/preços), "availability" (pedir horários), "book" (quer agendar), "cancel" (quer cancelar), "confirm" (confirmando algo), "help" (pedir ajuda), "menu" (saudação), "unknown".
- serviceId: ID exato do catálogo se o cliente citou um serviço, senão null.
- professionalId: ID exato do catálogo se o cliente citou um profissional, senão null.
- date: data no formato YYYY-MM-DD se citada (hoje/amanhã/dia da semana/dd/mm), senão null.
- time: horário no formato HH:mm se citado, senão null.
Use o catálogo abaixo para mapear nomes citados aos IDs. Considere sinônimos e linguagem informal.
Hoje é ${context.hoje} (America/Sao_Paulo).
Catálogo: ${JSON.stringify(context)}`;

  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 300,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: text },
        ],
      }),
      cache: "no-store",
    });
    if (!res.ok) {
      console.error("[WHATSAPP AI] Falha na API", res.status, (await res.text()).slice(0, 300));
      return null;
    }
    const json = await res.json();
    const content = json?.choices?.[0]?.message?.content;
    if (typeof content !== "string") return null;
    const parsed = JSON.parse(content) as Record<string, unknown>;
    const validActions = ["services", "availability", "book", "cancel", "confirm", "help", "menu", "unknown"];
    const action = validActions.includes(String(parsed.action)) ? (parsed.action as Intent["action"]) : "unknown";
    return {
      action,
      serviceQuery: typeof parsed.serviceId === "string" && parsed.serviceId ? parsed.serviceId : undefined,
      professionalQuery: typeof parsed.professionalId === "string" && parsed.professionalId ? parsed.professionalId : undefined,
      date: typeof parsed.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date) ? parsed.date : undefined,
      time: typeof parsed.time === "string" && /^\d{2}:\d{2}$/.test(parsed.time) ? parsed.time : undefined,
      confidence: 0.9,
    };
  } catch (error) {
    console.error("[WHATSAPP AI] Erro ao interpretar", error);
    return null;
  }
}

/** Combina IA (quando disponível) com regras determinísticas como fallback. */
export async function interpret(
  text: string,
  catalog: Catalog,
  options: { aiEnabled: boolean; now?: Date }
): Promise<Intent> {
  const rule = interpretRuleBased(text, catalog, options.now);
  if (!options.aiEnabled) return rule;

  const ai = await interpretWithAI(text, catalog, options.now);
  if (!ai) return rule;

  // Preferimos o que a IA extraiu, mas mantemos valores das regras quando ausentes.
  return {
    action: ai.action === "unknown" ? rule.action : ai.action,
    serviceQuery: ai.serviceQuery || rule.serviceQuery,
    professionalQuery: ai.professionalQuery || rule.professionalQuery,
    date: ai.date || rule.date,
    time: ai.time || rule.time,
    confidence: ai.confidence,
  };
}
