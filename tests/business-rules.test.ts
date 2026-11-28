import { describe, expect, it } from "vitest";

/**
 * Testes das regras de negócio críticas do sistema de planos.
 * Replicam os cálculos usados em:
 *  - src/app/api/shop-plans/assign/route.ts
 *  - src/app/api/shop-subscriptions/subscribe/route.ts
 *  - src/app/api/asaas/webhook/route.ts
 *  - src/lib/subscription-reminders.ts
 */

const DAY = 86_400_000;

function periodEnd(now: Date, durationMonths: number) {
  return new Date(now.getTime() + durationMonths * 30 * DAY);
}

function externalReference(invoiceNumber: string, subscriptionId: string) {
  return `${invoiceNumber}:${subscriptionId}`;
}

function parseExternalReference(ref: string) {
  if (!ref.startsWith("BP-")) return null;
  const [invoiceNumber, subscriptionId] = ref.split(":");
  return { invoiceNumber, subscriptionId: subscriptionId || null };
}

function daysUntil(end: Date, today: Date) {
  const endDay = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  const todayDay = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((endDay.getTime() - todayDay.getTime()) / DAY);
}

describe("período de assinatura", () => {
  it("plano de 1 mês = 30 dias", () => {
    const now = new Date("2026-11-22T12:00:00Z");
    expect(periodEnd(now, 1).toISOString()).toBe("2026-12-22T12:00:00.000Z");
  });

  it("plano de 3 meses = 90 dias", () => {
    const now = new Date("2026-01-01T12:00:00Z");
    expect(periodEnd(now, 3).toISOString()).toBe("2026-04-01T12:00:00.000Z");
  });
});

describe("externalReference do webhook Asaas", () => {
  it("codifica fatura e assinatura", () => {
    expect(externalReference("BP-ABC123", "sub-456")).toBe("BP-ABC123:sub-456");
  });

  it("decodifica corretamente", () => {
    expect(parseExternalReference("BP-ABC123:sub-456")).toEqual({
      invoiceNumber: "BP-ABC123",
      subscriptionId: "sub-456",
    });
  });

  it("ignora referências que não são de plano da salão", () => {
    expect(parseExternalReference("INV-123")).toBeNull();
  });

  it("marca assinatura ausente como null (fallback seguro)", () => {
    expect(parseExternalReference("BP-ABC123")).toEqual({
      invoiceNumber: "BP-ABC123",
      subscriptionId: null,
    });
  });
});

describe("aviso de vencimento", () => {
  const today = new Date(2026, 10, 22); // 22/11/2026

  it("detecta vencimento hoje", () => {
    expect(daysUntil(new Date(2026, 10, 22), today)).toBe(0);
  });

  it("detecta vencimento amanhã", () => {
    expect(daysUntil(new Date(2026, 10, 23), today)).toBe(1);
  });

  it("detecta vencimento em 3 dias", () => {
    expect(daysUntil(new Date(2026, 10, 25), today)).toBe(3);
  });

  it("não avisa com mais de 3 dias", () => {
    const days = daysUntil(new Date(2026, 10, 26), today);
    expect(days).toBe(4);
    expect(days <= 3).toBe(false);
  });
});

describe("intervalo dos horários disponíveis", () => {
  const SLOT_STEP = 30;

  function firstSlot(startTime: string) {
    const [h, m] = startTime.split(":").map(Number);
    return Math.ceil((h * 60 + m) / SLOT_STEP) * SLOT_STEP;
  }

  function formatMinute(total: number) {
    return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  }

  it("começa em múltiplos de 30", () => {
    expect(formatMinute(firstSlot("09:00"))).toBe("09:00");
    expect(formatMinute(firstSlot("09:15"))).toBe("09:30");
    expect(formatMinute(firstSlot("10:45"))).toBe("11:00");
  });

  it("gera apenas horários de meia em meia hora", () => {
    let cursor = firstSlot("09:15");
    const times: string[] = [];
    for (let i = 0; i < 5; i++) {
      times.push(formatMinute(cursor));
      cursor += SLOT_STEP;
    }
    expect(times).toEqual(["09:30", "10:00", "10:30", "11:00", "11:30"]);
  });
});

describe("disponibilidade isolada por profissional", () => {
  type Slot = { startAt: number; endAt: number; professionalId: string };

  function isSlotBooked(slots: Slot[], professionalId: string, start: number, end: number) {
    // Replica a query de getAvailableSlots: filtra POR profissional antes de checar conflito.
    return slots.some(
      (s) => s.professionalId === professionalId && s.startAt < end && s.endAt > start
    );
  }

  const BASE = Date.UTC(2026, 10, 23, 12, 0, 0);
  const appointments: Slot[] = [
    { professionalId: "joao", startAt: BASE, endAt: BASE + 90 * 60_000, },
    { professionalId: "maria", startAt: BASE + 120 * 60_000, endAt: BASE + 150 * 60_000 },
  ];

  it("horário ocupado por um profissional não bloqueia o outro", () => {
    expect(isSlotBooked(appointments, "joao", BASE, BASE + 30 * 60_000)).toBe(true);
    expect(isSlotBooked(appointments, "maria", BASE, BASE + 30 * 60_000)).toBe(false);
  });

  it("cada profissional respeita apenas os seus próprios agendamentos", () => {
    const mariaSlot = BASE + 120 * 60_000;
    expect(isSlotBooked(appointments, "joao", mariaSlot, mariaSlot + 30 * 60_000)).toBe(false);
    expect(isSlotBooked(appointments, "maria", mariaSlot, mariaSlot + 30 * 60_000)).toBe(true);
  });
});

describe("idempotência de eventos do webhook", () => {
  it("mesmo eventId é tratado como duplicata", () => {
    const processed = new Set<string>(["evt-123"]);
    expect(processed.has("evt-123")).toBe(true);
    expect(processed.has("evt-456")).toBe(false);
  });
});
