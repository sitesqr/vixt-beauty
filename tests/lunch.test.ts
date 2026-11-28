import { describe, expect, it } from "vitest";
import { DEFAULT_LUNCH, overlapsLunch, parseLunchSettings, timeToMinutes } from "@/lib/lunch";
import { addMinutes, combineDateTime } from "@/lib/utils";

describe("parseLunchSettings", () => {
  it("retorna o padrão quando não há configuração", () => {
    expect(parseLunchSettings(undefined)).toEqual(DEFAULT_LUNCH);
    expect(parseLunchSettings({})).toEqual(DEFAULT_LUNCH);
    expect(parseLunchSettings({ lunch: "invalid" })).toEqual(DEFAULT_LUNCH);
  });

  it("lê uma configuração válida", () => {
    expect(
      parseLunchSettings({
        createdFrom: "self-registration",
        lunch: { enabled: true, startTime: "12:30", durationMin: 90 },
      })
    ).toEqual({ enabled: true, startTime: "12:30", durationMin: 90 });
  });

  it("normaliza valores inválidos e limites", () => {
    expect(parseLunchSettings({ lunch: { enabled: true, startTime: "99:99", durationMin: 9999 } })).toEqual({
      enabled: true,
      startTime: "12:00",
      durationMin: 240,
    });
    expect(parseLunchSettings({ lunch: { enabled: false, startTime: "11:00", durationMin: 5 } })).toEqual({
      enabled: false,
      startTime: "11:00",
      durationMin: 15,
    });
  });
});

describe("timeToMinutes", () => {
  it("converte HH:mm para minutos", () => {
    expect(timeToMinutes("00:00")).toBe(0);
    expect(timeToMinutes("12:30")).toBe(750);
    expect(timeToMinutes("23:59")).toBe(1439);
  });
});

describe("overlapsLunch", () => {
  const lunch = { enabled: true, startTime: "12:00", durationMin: 60 };
  const date = "2026-11-28";

  it("não bloqueia quando desativado", () => {
    const off = { ...lunch, enabled: false };
    const start = combineDateTime(date, "12:15");
    expect(overlapsLunch(off, start, addMinutes(start, 30), date)).toBe(false);
  });

  it("bloqueia um horário que começa dentro do almoço", () => {
    const start = combineDateTime(date, "12:00");
    expect(overlapsLunch(lunch, start, addMinutes(start, 30), date)).toBe(true);
  });

  it("bloqueia um horário que termina dentro do almoço", () => {
    const start = combineDateTime(date, "11:45");
    expect(overlapsLunch(lunch, start, addMinutes(start, 30), date)).toBe(true);
  });

  it("bloqueia um serviço longo que cobre todo o almoço", () => {
    const start = combineDateTime(date, "11:00");
    expect(overlapsLunch(lunch, start, addMinutes(start, 120), date)).toBe(true);
  });

  it("permite horários antes e depois do almoço", () => {
    const before = combineDateTime(date, "11:00");
    const after = combineDateTime(date, "13:00");
    expect(overlapsLunch(lunch, before, addMinutes(before, 30), date)).toBe(false);
    expect(overlapsLunch(lunch, after, addMinutes(after, 30), date)).toBe(false);
  });

  it("respeita horário de início e duração personalizados", () => {
    const custom = { enabled: true, startTime: "13:00", durationMin: 90 };
    const before = combineDateTime(date, "12:00");
    const inside = combineDateTime(date, "13:30");
    const after = combineDateTime(date, "14:30");
    expect(overlapsLunch(custom, before, addMinutes(before, 30), date)).toBe(false);
    expect(overlapsLunch(custom, inside, addMinutes(inside, 30), date)).toBe(true);
    expect(overlapsLunch(custom, after, addMinutes(after, 30), date)).toBe(false);
  });
});
