import { afterEach, describe, expect, it, vi } from "vitest";
import { extractDate, extractTime, interpretRuleBased, keywords, normalize } from "@/lib/whatsapp/ai";
import { guestEmailFor } from "@/lib/whatsapp/flow";
import { decryptSecret, encryptSecret } from "@/lib/whatsapp/crypto";

// flow.ts importa prisma/auth (server-only); o stub de server-only já existe no Vitest.
const catalog = {
  services: [
    { id: "svc1", name: "Corte de cabelo", description: "Corte masculino", priceCents: 4500, durationMin: 30 },
    { id: "svc2", name: "Barba", description: "Aparo e hidratação", priceCents: 3000, durationMin: 20 },
    { id: "svc3", name: "Corte + Barba", description: "Combo completo", priceCents: 7000, durationMin: 50 },
  ],
  professionals: [
    { id: "pro1", name: "João", specialties: ["Corte clássico"], serviceIds: ["svc1", "svc3"] },
    { id: "pro2", name: "Maria", specialties: ["Barba"], serviceIds: ["svc2", "svc3"] },
  ],
};

const now = new Date("2026-11-26T12:00:00-03:00");

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("WhatsApp — normalização e extração", () => {
  it("normaliza acentos e caixa", () => {
    expect(normalize("CORTÉ DE CABELO, BARBA!")).toBe("corte de cabelo barba");
  });

  it("extrai palavras-chave ignorando stopwords", () => {
    expect(keywords("quero cortar cabelo amanhã")).toContain("cortar");
    expect(keywords("quero cortar cabelo amanhã")).not.toContain("quero");
  });

  it("reconhece hoje e amanhã", () => {
    expect(extractDate("quero agendar hoje", now)).toBe("2026-11-26");
    expect(extractDate("quero agendar amanhã", now)).toBe("2026-11-27");
  });

  it("reconhece data numérica e dia da semana", () => {
    expect(extractDate("dia 28/11", now)).toBe("2026-11-28");
    expect(extractDate("28/11/2027", now)).toBe("2027-11-28");
    expect(extractDate("sexta", now)).toBe("2026-11-27");
  });

  it("reconhece horários em formatos comuns", () => {
    expect(extractTime("às 14h")).toBe("14:00");
    expect(extractTime("14:30")).toBe("14:30");
    expect(extractTime("às 2 da tarde")).toBe("14:00");
  });

  it("não confunde datas com horários", () => {
    expect(extractTime("28/11/2026")).toBeUndefined();
  });
});

describe("WhatsApp — interpretação de intenção", () => {
  it("reconhece pedido de serviços", () => {
    const intent = interpretRuleBased("quais são os serviços?", catalog, now);
    expect(intent.action).toBe("services");
  });

  it("reconhece pedido de horários", () => {
    const intent = interpretRuleBased("tem horário disponível amanhã?", catalog, now);
    expect(intent.action).toBe("availability");
    expect(intent.date).toBe("2026-11-27");
  });

  it("reconhece agendamento com serviço e horário", () => {
    const intent = interpretRuleBased("quero cortar cabelo amanhã às 14h", catalog, now);
    expect(intent.action).toBe("book");
    expect(intent.serviceQuery).toBe("svc1");
    expect(intent.date).toBe("2026-11-27");
    expect(intent.time).toBe("14:00");
  });

  it("reconhece cancelamento", () => {
    expect(interpretRuleBased("quero cancelar", catalog, now).action).toBe("cancel");
  });

  it("reconhece confirmação", () => {
    expect(interpretRuleBased("sim, pode confirmar", catalog, now).action).toBe("confirm");
  });
});

describe("WhatsApp — identidade do cliente", () => {
  it("gera e-mail estável a partir do número", () => {
    expect(guestEmailFor("+55 (11) 98888-7777")).toBe("whatsapp+5511988887777@vixtbeauty.local");
  });
});

describe("WhatsApp — proteção de credenciais", () => {
  it("cifra e decifra segredos com JWT_SECRET", () => {
    vi.stubEnv("JWT_SECRET", "segredo-de-teste-longo-e-aleatorio");
    const encrypted = encryptSecret("token-super-secreto");
    expect(encrypted).toMatch(/^enc:v1:/);
    expect(encrypted).not.toContain("token-super-secreto");
    expect(decryptSecret(encrypted)).toBe("token-super-secreto");
  });

  it("não cifra duas vezes e retorna null para valores vazios", () => {
    vi.stubEnv("JWT_SECRET", "segredo-de-teste-longo-e-aleatorio");
    const once = encryptSecret("abc");
    expect(encryptSecret(once!)).toBe(once);
    expect(encryptSecret("")).toBeNull();
    expect(decryptSecret("texto-plano")).toBeNull();
  });
});
