import "server-only";
import { addMinutes, combineDateTime } from "./utils";

/** Configuração do intervalo de almoço, guardada em Company.settings (JSON). */
export type LunchSettings = {
  enabled: boolean;
  /** Horário de início no formato "HH:mm". */
  startTime: string;
  /** Duração em minutos (padrão: 60). */
  durationMin: number;
};

export const DEFAULT_LUNCH: LunchSettings = {
  enabled: false,
  startTime: "12:00",
  durationMin: 60,
};

/** Lê e normaliza a config de almoço de um JSON arbitrário do banco. */
export function parseLunchSettings(value: unknown): LunchSettings {
  const raw =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>).lunch
      : null;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return DEFAULT_LUNCH;

  const obj = raw as Record<string, unknown>;
  const startTime =
    typeof obj.startTime === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(obj.startTime)
      ? obj.startTime
      : DEFAULT_LUNCH.startTime;
  const durationMin =
    typeof obj.durationMin === "number" && Number.isFinite(obj.durationMin)
      ? Math.min(Math.max(Math.round(obj.durationMin), 15), 240)
      : DEFAULT_LUNCH.durationMin;

  return {
    enabled: obj.enabled === true,
    startTime,
    durationMin,
  };
}

/** Converte "HH:mm" em minutos desde a meia-noite. */
export function timeToMinutes(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Verifica se o intervalo [start, end) intersecta o almoço do dia.
 * Usa combineDateTime (America/Sao_Paulo) para todos os horários, garantindo
 * consistência independentemente do fuso do servidor.
 */
export function overlapsLunch(
  lunch: LunchSettings,
  start: Date,
  end: Date,
  dateStr: string
): boolean {
  if (!lunch.enabled) return false;
  const lunchStart = combineDateTime(dateStr, lunch.startTime);
  const lunchEnd = addMinutes(lunchStart, lunch.durationMin);
  return start < lunchEnd && end > lunchStart;
}
