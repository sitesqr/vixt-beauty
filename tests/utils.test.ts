import { describe, expect, it } from "vitest";
import { addMinutes, combineDateTime, formatCurrency, formatDate, formatDateTime, slugify } from "@/lib/utils";

describe("combineDateTime", () => {
  it("converte data e hora de São Paulo para UTC corretamente", () => {
    // 10:00 em SP = 13:00 UTC (offset -03:00)
    const d = combineDateTime("2026-11-23", "10:00");
    expect(d.toISOString()).toBe("2026-11-23T13:00:00.000Z");
  });

  it("meia-noite em SP vira 03:00 UTC do mesmo dia", () => {
    expect(combineDateTime("2026-11-23", "00:00").toISOString()).toBe("2026-11-23T03:00:00.000Z");
  });

  it("23:30 em SP vira 02:30 UTC do dia seguinte", () => {
    expect(combineDateTime("2026-11-23", "23:30").toISOString()).toBe("2026-11-24T02:30:00.000Z");
  });

  it("respeita meses com 30/31 dias", () => {
    expect(combineDateTime("2026-02-28", "12:00").toISOString()).toBe("2026-02-28T15:00:00.000Z");
    expect(combineDateTime("2026-12-31", "22:00").toISOString()).toBe("2027-01-01T01:00:00.000Z");
  });
});

describe("addMinutes", () => {
  it("soma minutos corretamente", () => {
    const start = combineDateTime("2026-11-23", "10:00");
    expect(addMinutes(start, 30).toISOString()).toBe("2026-11-23T13:30:00.000Z");
    expect(addMinutes(start, 90).toISOString()).toBe("2026-11-23T14:30:00.000Z");
  });

  it("atravessa meia-noite", () => {
    const start = combineDateTime("2026-11-23", "23:45");
    expect(addMinutes(start, 30).toISOString()).toBe("2026-11-24T03:15:00.000Z");
  });
});

describe("formatCurrency", () => {
  it("formata centavos em BRL", () => {
    expect(formatCurrency(5000)).toBe("R$ 50,00");
    expect(formatCurrency(0)).toBe("R$ 0,00");
    expect(formatCurrency(123456)).toBe("R$ 1.234,56");
  });
});

describe("formatDate / formatDateTime", () => {
  it("usa America/Sao_Paulo independente do fuso do processo", () => {
    // 03:00 UTC = 00:00 em SP (mesmo dia)
    const utc = new Date("2026-11-23T03:00:00.000Z");
    expect(formatDate(utc)).toMatch(/23.*nov.*2026/);
    // 02:30 UTC = 23:30 do dia ANTERIOR em SP
    const late = new Date("2026-11-24T02:30:00.000Z");
    expect(formatDate(late)).toMatch(/23.*nov.*2026/);
  });

  it("formata data e hora em SP", () => {
    const d = new Date("2026-11-23T13:00:00.000Z");
    expect(formatDateTime(d)).toMatch(/23.*nov.*10:00/);
  });
});

describe("slugify", () => {
  it("remove acentos e gera slug válido", () => {
    expect(slugify("Salão fabrica de régua")).toBe("salao-fabrica-de-regua");
    expect(slugify("Corte Urbano Salão")).toBe("corte-urbano-salao");
  });
});
