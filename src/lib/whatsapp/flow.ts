import "server-only";
import { prisma } from "@/lib/prisma";
import { addMinutes, combineDateTime, formatCurrency } from "@/lib/utils";
import { getAvailableSlots, validateSlot } from "@/lib/scheduling";
import { hashPassword, generateToken } from "@/lib/auth";
import { sendText, sendButtons, sendList, type WhatsappCredentials } from "./client";
import { interpret } from "./ai";

export type ConversationState =
  | "IDLE"
  | "AWAITING_SERVICE"
  | "AWAITING_PROFESSIONAL"
  | "AWAITING_DATE"
  | "AWAITING_TIME"
  | "AWAITING_NAME"
  | "AWAITING_CONFIRMATION";

export type ConversationData = {
  serviceIds?: string[];
  professionalId?: string;
  professionalName?: string;
  date?: string;
  time?: string;
  pendingName?: string;
};

type Conversation = {
  id: string;
  companyId: string;
  customerPhone: string;
  customerName: string | null;
  state: ConversationState;
  data: ConversationData;
};

type Catalog = {
  services: { id: string; name: string; description: string | null; priceCents: number; durationMin: number }[];
  professionals: { id: string; name: string; specialties: string[]; serviceIds: string[] }[];
};

type Ctx = {
  company: { id: string; name: string; slug: string };
  config: { greetingMessage: string | null; aiEnabled: boolean };
  credentials: WhatsappCredentials;
};

/** Número de telefone estável para o cliente do bot (evita pedir e-mail, mantém o modelo de usuário). */
export function guestEmailFor(phone: string): string {
  return `whatsapp+${phone.replace(/\D/g, "")}@vixtbeauty.local`;
}

/** Formata E.164 para exibição. */
function displayPhone(phone: string): string {
  const d = phone.replace(/\D/g, "");
  if (d.length === 13 && d.startsWith("55")) {
    return `(${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`;
  }
  if (d.length === 12 && d.startsWith("55")) {
    return `(${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}`;
  }
  return phone;
}

async function loadCatalog(companyId: string): Promise<Catalog> {
  const [services, professionals] = await Promise.all([
    prisma.service.findMany({
      where: { companyId, active: true },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, description: true, priceCents: true, durationMin: true },
    }),
    prisma.professional.findMany({
      where: { companyId, active: true },
      orderBy: { name: "asc" },
      select: {
        id: true, name: true, specialties: true,
        services: { select: { serviceId: true } },
      },
    }),
  ]);
  return {
    services,
    professionals: professionals.map((p) => ({ ...p, serviceIds: p.services.map((s) => s.serviceId) })),
  };
}

function serviceLabel(service: Catalog["services"][number]) {
  return `${service.name} — ${formatCurrency(service.priceCents)} (${service.durationMin} min)`;
}

/** Processa uma mensagem recebida e devolve a resposta enviada ao cliente. */
export async function handleMessage(
  conversation: Conversation,
  message: { id: string; text?: string; buttonId?: string; listId?: string; name?: string },
  ctx: Ctx
): Promise<void> {
  const { credentials, company } = ctx;
  const to = conversation.customerPhone;

  const input = message.text || message.buttonId || message.listId || "";
  if (!input.trim()) return;

  const catalog = await loadCatalog(company.id);
  if (catalog.services.length === 0) {
    await sendText(credentials, to, "Desculpe, ainda não temos serviços cadastrados. Tente novamente mais tarde.");
    return;
  }

  // Nome do cliente: usamos o nome do perfil da Meta quando disponível.
  let conv = conversation;
  if (message.name && !conv.customerName) {
    conv = await updateConversation(conv.id, { customerName: message.name.slice(0, 120) });
  }

  try {
    await route(conv, input, catalog, ctx);
  } catch (error) {
    console.error("[WHATSAPP FLOW] Erro ao processar mensagem", error);
    await sendText(credentials, to, "Desculpe, tive um problema agora. Tente novamente em instantes ou ligue para o salão.");
  }
}

async function route(conv: Conversation, input: string, catalog: Catalog, ctx: Ctx): Promise<void> {
  const { credentials, config } = ctx;
  const raw = input.trim();
  const lower = raw.toLowerCase();

  // Comandos globais (funcionam em qualquer estado).
  if (/^(menu|inicio|início|começar|comecar|começo|comeco|\/start)$/i.test(lower)) {
    await reset(conv, catalog, ctx);
    return;
  }
  if (/^(sair|parar|cancelar atendimento)$/i.test(lower)) {
    await reset(conv, catalog, ctx, "Atendimento encerrado. Se precisar, é só mandar uma mensagem!");
    return;
  }

  // Respostas de botão/lista têm IDs prefixados.
  if (raw.startsWith("svc:")) {
    const serviceId = raw.slice(4);
    if (!catalog.services.some((s) => s.id === serviceId)) {
      await sendText(credentials, conv.customerPhone, "Esse serviço não está mais disponível. Vamos recomeçar?");
      await reset(conv, catalog, ctx);
      return;
    }
    const data: ConversationData = { ...conv.data, serviceIds: [...(conv.data.serviceIds || []), serviceId] };
    const next = await askNextService(conv, data, catalog, ctx);
    return;
  }
  if (raw.startsWith("pro:")) {
    const professionalId = raw.slice(4);
    const pro = catalog.professionals.find((p) => p.id === professionalId);
    if (!pro) {
      await sendText(credentials, conv.customerPhone, "Profissional indisponível. Vamos recomeçar?");
      await reset(conv, catalog, ctx);
      return;
    }
    const next = await updateConversation(conv.id, {
      state: "AWAITING_DATE",
      data: { ...conv.data, professionalId: pro.id, professionalName: pro.name },
    });
    await sendText(
      credentials,
      conv.customerPhone,
      `Ótimo! Você será atendido(a) por ${pro.name}. Qual dia você prefere? (ex.: hoje, amanhã, 28/11 ou sexta)`
    );
    return;
  }
  if (raw.startsWith("done:")) {
    // Usuário terminou de escolher serviços.
    const eligible = catalog.professionals.filter((p) =>
      (conv.data.serviceIds || []).every((id) => p.serviceIds.includes(id))
    );
    if (eligible.length === 0) {
      await sendText(credentials, conv.customerPhone, "Nenhum profissional disponível para esses serviços no momento. Vamos recomeçar?");
      await reset(conv, catalog, ctx);
      return;
    }
    if (eligible.length === 1) {
      const pro = eligible[0];
      await updateConversation(conv.id, {
        state: "AWAITING_DATE",
        data: { ...conv.data, professionalId: pro.id, professionalName: pro.name },
      });
      await sendText(credentials, conv.customerPhone, `Perfeito! ${pro.name} vai te atender. Qual dia você prefere? (ex.: amanhã ou 28/11)`);
    } else {
      await updateConversation(conv.id, { state: "AWAITING_PROFESSIONAL" });
      await sendList(
        credentials,
        conv.customerPhone,
        "Escolha o profissional:",
        "Ver profissionais",
        [{ rows: eligible.map((p) => ({ id: `pro:${p.id}`, title: p.name, description: p.specialties.join(", ") || undefined })) }]
      );
    }
    return;
  }
  if (raw.startsWith("slot:")) {
    const time = raw.slice(5);
    if (!/^\d{2}:\d{2}$/.test(time) || !conv.data.date) {
      await askDate(conv, ctx);
      return;
    }
    await updateConversation(conv.id, { state: "AWAITING_NAME", data: { ...conv.data, time } });
    await sendText(credentials, conv.customerPhone, `Horário ${time} selecionado! Para finalizar, me diga seu nome completo.`);
    return;
  }
  if (raw.startsWith("confirm:") || /^(sim|s|confirmar|confirmo|pode ser|combina|certo|ok|blz)$/i.test(lower)) {
    if (conv.state === "AWAITING_CONFIRMATION") {
      await finalizeBooking(conv, ctx);
      return;
    }
  }
  if (/^(nao|não|n|cancelar|desistir)$/i.test(lower) && conv.state === "AWAITING_CONFIRMATION") {
    await reset(conv, catalog, ctx, "Tudo bem, não agendei nada. Se mudar de ideia, é só me chamar!");
    return;
  }

  // Interpretação por IA + fallback para regras.
  const intent = await interpret(raw, catalog, {
    aiEnabled: config.aiEnabled,
  });

  if (intent.action === "cancel") {
    await sendText(
      credentials,
      conv.customerPhone,
      "Para cancelar, me informe o dia do agendamento (ex.: 28/11) ou acesse sua área no app: /cliente/agendamentos. Se quiser, posso te ajudar a remarcar também."
    );
    return;
  }

  if (intent.action === "help") {
    await sendText(
      credentials,
      conv.customerPhone,
      "Posso te ajudar com:\n• Listar serviços e preços (digite *serviços*)\n• Ver horários livres (digite *horários*)\n• Agendar um horário (ex.: *quero cortar cabelo amanhã às 14h*)\n\nDigite *menu* para recomeçar."
    );
    return;
  }

  if (intent.action === "services") {
    await sendList(
      credentials,
      conv.customerPhone,
      `Serviços da ${ctx.company.name}:`,
      "Ver serviços",
      [{ title: "Cardápio", rows: catalog.services.map((s) => ({ id: `svc:${s.id}`, title: s.name, description: `${formatCurrency(s.priceCents)} · ${s.durationMin} min` })) }]
    );
    return;
  }

  // Estado AWAITING_SERVICE: a escolha pode ser texto livre.
  if (conv.state === "AWAITING_SERVICE" || conv.state === "IDLE") {
    const matchedService = intent.serviceQuery
      ? catalog.services.find((s) => s.id === intent.serviceQuery)
      : undefined;
    if (matchedService) {
      const current = conv.data.serviceIds || [];
      const data: ConversationData = {
        ...conv.data,
        serviceIds: current.includes(matchedService.id) ? current : [...current, matchedService.id],
      };
      // Se o cliente já vinha escolhendo serviços, continua o cardápio até ele dizer "pronto".
      if (conv.state === "AWAITING_SERVICE" && current.length > 0) {
        await askNextService(conv, data, catalog, ctx);
        return;
      }
      const eligible = catalog.professionals.filter((p) => p.serviceIds.includes(matchedService.id));
      if (eligible.length === 1) {
        await updateConversation(conv.id, {
          state: "AWAITING_DATE",
          data: { ...data, professionalId: eligible[0].id, professionalName: eligible[0].name },
        });
        await sendText(credentials, conv.customerPhone, `${matchedService.name} selecionado! ${eligible[0].name} vai te atender. Qual dia? (ex.: amanhã ou 28/11)`);
      } else if (eligible.length > 1) {
        await updateConversation(conv.id, { state: "AWAITING_PROFESSIONAL", data });
        await sendList(credentials, conv.customerPhone, "Escolha o profissional:", "Ver profissionais", [
          { rows: eligible.map((p) => ({ id: `pro:${p.id}`, title: p.name, description: p.specialties.join(", ") || undefined })) },
        ]);
      } else {
        await sendText(credentials, conv.customerPhone, "Esse serviço não está disponível no momento. Digite *serviços* para ver o cardápio.");
      }
      return;
    }
  }

  if (conv.state === "AWAITING_DATE") {
    const date = intent.date;
    if (!date) {
      await sendText(credentials, conv.customerPhone, "Não entendi a data. Me diga um dia, por exemplo: *amanhã*, *28/11* ou *sexta*.");
      return;
    }
    await askSlots(conv, { ...conv.data, date }, ctx);
    return;
  }

  if (conv.state === "AWAITING_TIME") {
    const time = intent.time;
    if (!time || !conv.data.date) {
      await askDate(conv, ctx);
      return;
    }
    await updateConversation(conv.id, { state: "AWAITING_NAME", data: { ...conv.data, time } });
    await sendText(credentials, conv.customerPhone, `Horário ${time} selecionado! Para finalizar, me diga seu nome completo.`);
    return;
  }

  if (conv.state === "AWAITING_NAME") {
    // Nome livre: aceita qualquer texto que não seja um comando.
    const name = raw.replace(/^(meu nome é|me chamo|sou o|sou a)\s*/i, "").trim();
    if (!name || name.length < 2) {
      await sendText(credentials, conv.customerPhone, "Me diga seu nome completo, por favor.");
      return;
    }
    await updateConversation(conv.id, { state: "AWAITING_CONFIRMATION", data: { ...conv.data, pendingName: name.slice(0, 120) } });
    const summary = bookingSummary(conv.data, name, catalog);
    await sendButtons(credentials, conv.customerPhone, `Confirma o agendamento?\n\n${summary}`, [
      { id: "confirm:yes", title: "✅ Confirmar" },
      { id: "menu", title: "✏️ Alterar" },
    ]);
    return;
  }

  // Estado IDLE / demais: tenta montar o agendamento a partir da mensagem inteira.
  await startBookingFromText(conv, raw, catalog, ctx, intent);
}

async function startBookingFromText(
  conv: Conversation,
  text: string,
  catalog: Catalog,
  ctx: Ctx,
  intent: Awaited<ReturnType<typeof interpret>>
): Promise<void> {
  const { credentials } = ctx;
  const serviceIds = intent.serviceQuery ? [intent.serviceQuery] : undefined;
  const date = intent.date;
  const time = intent.time;

  if (!serviceIds || !date) {
    await sendText(
      credentials,
      conv.customerPhone,
      `Posso te ajudar a agendar! 😊\n\nDigite *serviços* para ver o cardápio ou me diga o que você quer, por exemplo:\n"Quero cortar cabelo amanhã às 14h"`
    );
    return;
  }

  const eligible = catalog.professionals.filter((p) => serviceIds.every((id) => p.serviceIds.includes(id)));
  let professionalId = intent.professionalQuery && eligible.some((p) => p.id === intent.professionalQuery)
    ? intent.professionalQuery
    : eligible[0]?.id;
  const pro = catalog.professionals.find((p) => p.id === professionalId);
  if (!pro) {
    await sendText(credentials, conv.customerPhone, "Não encontramos um profissional para esse serviço. Digite *serviços* para ver o cardápio.");
    return;
  }

  const data: ConversationData = {
    serviceIds,
    professionalId: pro.id,
    professionalName: pro.name,
    date,
    time,
  };
  await updateConversation(conv.id, {
    state: time ? "AWAITING_NAME" : "AWAITING_TIME",
    data,
  });

  if (time) {
    await sendText(credentials, conv.customerPhone, `Anotado! ${pro.name}, ${date} às ${time}. Agora me diga seu nome completo.`);
  } else {
    await askSlots(await updateConversation(conv.id, { state: "AWAITING_TIME", data }), data, ctx);
  }
}

async function askSlots(conv: Conversation, data: ConversationData, ctx: Ctx): Promise<void> {
  const { credentials } = ctx;
  if (!data.date || !data.professionalId || !data.serviceIds?.length) {
    await askDate(conv, ctx);
    return;
  }
  const slots = await getAvailableSlots(ctx.company.id, data.professionalId, data.serviceIds, data.date);
  const free = slots.filter((s) => s.available).map((s) => s.time);
  if (free.length === 0) {
    await sendText(credentials, conv.customerPhone, `Não tenho horários livres em ${data.date} para esse serviço. Qual outro dia você prefere?`);
    await updateConversation(conv.id, { state: "AWAITING_DATE", data: { ...data, date: undefined } });
    return;
  }
  await updateConversation(conv.id, { state: "AWAITING_TIME", data });
  // Lista com no máximo 10 horários (limite da API).
  await sendList(
    credentials,
    conv.customerPhone,
    `Horários livres em ${data.date}:`,
    "Escolher horário",
    [{ title: "Horários", rows: free.slice(0, 10).map((t) => ({ id: `slot:${t}`, title: t })) }]
  );
}

async function askDate(conv: Conversation, ctx: Ctx): Promise<void> {
  await updateConversation(conv.id, { state: "AWAITING_DATE" });
  await sendText(ctx.credentials, conv.customerPhone, "Qual dia você prefere? (ex.: *hoje*, *amanhã*, *28/11* ou *sexta*)");
}

async function askNextService(conv: Conversation, data: ConversationData, catalog: Catalog, ctx: Ctx): Promise<void> {
  const names = (data.serviceIds || []).map((id) => catalog.services.find((s) => s.id === id)?.name).filter(Boolean);
  await updateConversation(conv.id, { state: "AWAITING_SERVICE", data });
  const buttons = [
    { id: "done:1", title: "✅ Pronto" },
    { id: "menu", title: "🔄 Recomeçar" },
  ];
  await sendList(
    ctx.credentials,
    conv.customerPhone,
    `Serviços selecionados: ${names.join(" + ")}. Quer adicionar outro?`,
    "Adicionar serviço",
    [{ title: "Serviços", rows: catalog.services.map((s) => ({ id: `svc:${s.id}`, title: s.name, description: formatCurrency(s.priceCents) })) }]
  );
  // Botões de confirmação separados (a lista já tem o botão "Adicionar serviço").
  await sendButtons(ctx.credentials, conv.customerPhone, "Se terminou, confirme abaixo:", buttons);
}

function bookingSummary(data: ConversationData, name: string, catalog: Catalog): string {
  const services = (data.serviceIds || [])
    .map((id) => catalog.services.find((s) => s.id === id))
    .filter((s): s is Catalog["services"][number] => Boolean(s));
  const price = services.reduce((sum, s) => sum + s.priceCents, 0);
  return `👤 ${name}\n💇 ${services.map((s) => s.name).join(" + ")}\n🧑‍🦱 ${data.professionalName || "Profissional"}\n📅 ${data.date} às ${data.time}\n💰 ${formatCurrency(price)}`;
}

/** Cria o agendamento no banco usando as mesmas regras do fluxo web. */
async function finalizeBooking(conv: Conversation, ctx: Ctx): Promise<void> {
  const { credentials, company } = ctx;
  const d = conv.data;
  if (!d.serviceIds?.length || !d.professionalId || !d.date || !d.time || !d.pendingName) {
    await sendText(credentials, conv.customerPhone, "Faltaram alguns dados. Vamos recomeçar? Digite *menu*.");
    return;
  }

  const error = await validateSlot(company.id, d.professionalId, d.serviceIds, d.date, d.time);
  if (error) {
    await sendText(credentials, conv.customerPhone, `Não foi possível reservar: ${error}. Digite *menu* para escolher outro horário.`);
    await updateConversation(conv.id, { state: "IDLE", data: {} });
    return;
  }

  const [services, pro] = await Promise.all([
    prisma.service.findMany({ where: { id: { in: d.serviceIds }, companyId: company.id } }),
    prisma.professional.findFirst({ where: { id: d.professionalId, companyId: company.id } }),
  ]);
  const ordered = d.serviceIds.map((id) => services.find((s) => s.id === id)).filter((s): s is (typeof services)[number] => Boolean(s));
  if (ordered.length !== d.serviceIds.length || !pro) {
    await sendText(credentials, conv.customerPhone, "Algum dado não é mais válido. Vamos recomeçar? Digite *menu*.");
    return;
  }

  const totalDuration = ordered.reduce((sum, s) => sum + s.durationMin, 0);
  const totalPrice = ordered.reduce((sum, s) => sum + s.priceCents, 0);
  const names = ordered.map((s) => s.name).join(" + ");
  const startAt = combineDateTime(d.date, d.time);
  const endAt = addMinutes(startAt, totalDuration);
  const email = guestEmailFor(conv.customerPhone);
  const name = d.pendingName;

  // Cliente reutilizado por número de WhatsApp (conta global gratuita).
  let client = await prisma.user.findUnique({ where: { email } });
  if (!client) {
    client = await prisma.user.create({
      data: {
        name,
        email,
        phone: displayPhone(conv.customerPhone),
        passwordHash: await hashPassword(generateToken()),
        role: "CLIENT",
      },
    });
  }

  const blocked = await prisma.clientSubscription.findFirst({
    where: {
      companyId: company.id,
      clientId: client.id,
      status: { in: ["PENDING", "EXPIRED", "CANCELLED"] },
      currentPeriodEnd: { lt: new Date() },
    },
  });
  if (blocked) {
    await sendText(credentials, conv.customerPhone, "Seu plano está vencido ou com pagamento pendente. Regularize o pagamento para agendar novamente.");
    return;
  }

  await prisma.$transaction(async (tx) => {
    const appt = await tx.appointment.create({
      data: {
        companyId: company.id,
        clientId: client!.id,
        professionalId: pro.id,
        serviceId: ordered[0].id,
        startAt,
        endAt,
        status: "CONFIRMED",
        notes: "Agendado via WhatsApp",
        serviceName: names,
        servicePriceCents: totalPrice,
        professionalName: pro.name,
        clientName: name,
        clientPhone: displayPhone(conv.customerPhone),
        appointmentServices: {
          create: ordered.map((s) => ({
            serviceId: s.id,
            serviceName: s.name,
            servicePriceCents: s.priceCents,
            durationMin: s.durationMin,
          })),
        },
      },
    });
    await tx.notification.create({
      data: {
        userId: client!.id,
        companyId: company.id,
        appointmentId: appt.id,
        type: "APPOINTMENT_CONFIRMED",
        title: "Agendamento confirmado!",
        message: `${names} com ${pro.name} em ${d.date} às ${d.time} (via WhatsApp).`,
      },
    });
  });

  await updateConversation(conv.id, { state: "IDLE", data: {}, customerName: name });
  await sendButtons(
    credentials,
    conv.customerPhone,
    `✅ Agendamento confirmado!\n\n${bookingSummary(d, name, { services: ordered, professionals: [] })}\n\nObrigado por escolher a ${company.name}!`,
    [
      { id: "menu", title: "Novo agendamento" },
      { id: "serviços", title: "Ver serviços" },
    ]
  );
}

async function reset(conv: Conversation, catalog: Catalog, ctx: Ctx, message?: string): Promise<void> {
  await updateConversation(conv.id, { state: "IDLE", data: {} });
  const text = message || ctx.config.greetingMessage || `Olá${conv.customerName ? `, ${conv.customerName}` : ""}! 👋 Eu sou o assistente virtual da ${ctx.company.name}.\n\nPosso te ajudar a ver os serviços, horários disponíveis e agendar um horário.\n\nDigite *serviços* para começar ou me diga o que você deseja (ex.: "quero cortar cabelo amanhã às 14h").`;
  await sendText(ctx.credentials, conv.customerPhone, text);
}

async function updateConversation(
  id: string,
  patch: { state?: ConversationState; data?: ConversationData; customerName?: string }
): Promise<Conversation> {
  const current = await prisma.whatsAppConversation.findUnique({ where: { id } });
  if (!current) throw new Error("Conversa não encontrada");
  const updated = await prisma.whatsAppConversation.update({
    where: { id },
    data: {
      ...(patch.state ? { state: patch.state } : {}),
      ...(patch.data ? { data: patch.data as any } : {}),
      ...(patch.customerName ? { customerName: patch.customerName } : {}),
      lastMessageAt: new Date(),
    },
  });
  return {
    id: updated.id,
    companyId: updated.companyId,
    customerPhone: updated.customerPhone,
    customerName: updated.customerName,
    state: updated.state as ConversationState,
    data: updated.data as ConversationData,
  };
}

/** Garante que a conversa exista (upsert por salão + telefone). */
export async function ensureConversation(
  companyId: string,
  customerPhone: string
): Promise<Conversation> {
  const record = await prisma.whatsAppConversation.upsert({
    where: { companyId_customerPhone: { companyId, customerPhone } },
    create: { companyId, customerPhone, state: "IDLE", data: {} },
    update: { lastMessageAt: new Date() },
  });
  return {
    id: record.id,
    companyId: record.companyId,
    customerPhone: record.customerPhone,
    customerName: record.customerName,
    state: record.state as ConversationState,
    data: record.data as ConversationData,
  };
}
