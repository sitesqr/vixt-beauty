import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Regras da baixa de insumo descartável ao final de um atendimento
 * (rota POST /api/appointments/:id/consumption), com Prisma em memória.
 */

type Appt = { id: string; companyId: string; professionalId: string; clientId: string; status: string };
type Product = { id: string; companyId: string; name: string; quantity: number; active: boolean };

const state = {
  session: { userId: "u-pro", role: "PROFESSIONAL", companyId: "c1", name: "Rafael" } as any,
  appt: { id: "a1", companyId: "c1", professionalId: "p1", clientId: "cli1", status: "COMPLETED" } as Appt | null,
  proUserId: "u-pro" as string | null,
  products: [
    { id: "gilete", companyId: "c1", name: "Gilete descartável", quantity: 3, active: true },
    { id: "outra", companyId: "c1", name: "Pomada", quantity: 10, active: true },
  ] as Product[],
  consumptions: [] as { appointmentId: string; productId: string; productName: string; quantity: number; consumedByName: string }[],
};

const productFindFirst = vi.fn(async ({ where }: any) =>
  state.products.find((p) => p.id === where.id && p.companyId === where.companyId && p.active) ?? null
);
const productUpdateMany = vi.fn(async ({ where, data }: any) => {
  const p = state.products.find((x) => x.id === where.id && x.companyId === where.companyId);
  if (!p || p.quantity < (where.quantity?.gte ?? 0)) return { count: 0 };
  p.quantity -= data.quantity.decrement;
  return { count: 1 };
});
const productFindUniqueOrThrow = vi.fn(async ({ where }: any) =>
  state.products.find((p) => p.id === where.id) ?? null
);
const consumptionFindUnique = vi.fn(async ({ where }: any) => {
  const { appointmentId, productId } = where.appointmentId_productId;
  return state.consumptions.find((c) => c.appointmentId === appointmentId && c.productId === productId) ?? null;
});
const consumptionCreate = vi.fn(async ({ data }: any) => {
  const record = { ...data, id: "cons1", createdAt: new Date() };
  state.consumptions.push(record);
  return record;
});
const appointmentFindUnique = vi.fn(async () => state.appt);
const professionalFindFirst = vi.fn(async ({ where }: any) =>
  where.userId === state.proUserId && where.id === state.appt?.professionalId ? { id: "p1" } : null
);
const userFindUnique = vi.fn(async () => ({ name: state.session.name }));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    appointment: { findUnique: appointmentFindUnique },
    professional: { findFirst: professionalFindFirst },
    user: { findUnique: userFindUnique },
    product: { findFirst: productFindFirst, updateMany: productUpdateMany, findUniqueOrThrow: productFindUniqueOrThrow },
    stockConsumption: { findUnique: consumptionFindUnique, create: consumptionCreate, findMany: vi.fn(async () => []) },
    $transaction: async (fn: any) => fn({ product: { findFirst: productFindFirst, updateMany: productUpdateMany, findUniqueOrThrow: productFindUniqueOrThrow }, stockConsumption: { findUnique: consumptionFindUnique, create: consumptionCreate } }),
  },
}));

vi.mock("@/lib/auth", () => ({ getSession: async () => state.session }));
vi.mock("next/server", () => ({ NextRequest: class {} }));
vi.mock("@/lib/api", () => ({
  ok: (data: any, status = 200) => ({ ok: true, status, data }),
  fail: (message: string, status = 400) => ({ ok: false, status, error: { message } }),
  handleError: (e: any) => ({ ok: false, status: 500, error: { message: String(e) } }),
}));

const { POST } = await import("@/app/api/appointments/[id]/consumption/route");

function request(body: any) {
  return { json: async () => body } as any;
}
const ctx = { params: Promise.resolve({ id: "a1" }) };

beforeEach(() => {
  state.session = { userId: "u-pro", role: "PROFESSIONAL", companyId: "c1", name: "Rafael" };
  state.appt = { id: "a1", companyId: "c1", professionalId: "p1", clientId: "cli1", status: "COMPLETED" };
  state.proUserId = "u-pro";
  state.products = [
    { id: "gilete", companyId: "c1", name: "Gilete descartável", quantity: 3, active: true },
    { id: "outra", companyId: "c1", name: "Pomada", quantity: 10, active: true },
  ];
  state.consumptions = [];
  vi.clearAllMocks();
});

describe("POST /api/appointments/:id/consumption", () => {
  it("profissional desconta 1 gilete do próprio corte e registra quem descontou", async () => {
    const res: any = await POST(request({ productId: "gilete", quantity: 1 }), ctx);
    expect(res.ok).toBe(true);
    expect(res.status).toBe(201);
    expect(state.products[0].quantity).toBe(2);
    expect(state.consumptions).toHaveLength(1);
    expect(state.consumptions[0]).toMatchObject({
      appointmentId: "a1", productId: "gilete", productName: "Gilete descartável",
      quantity: 1, consumedByName: "Rafael", companyId: "c1",
    });
  });

  it("não permite descontar antes de concluir o corte", async () => {
    state.appt = { ...state.appt!, status: "CONFIRMED" };
    const res: any = await POST(request({ productId: "gilete" }), ctx);
    expect(res.ok).toBe(false);
    expect(res.status).toBe(400);
    expect(res.error.message).toContain("concluir");
    expect(state.products[0].quantity).toBe(3);
  });

  it("não permite que outro profissional desconte o corte de alguém", async () => {
    state.proUserId = "u-outro";
    const res: any = await POST(request({ productId: "gilete" }), ctx);
    expect(res.ok).toBe(false);
    expect(res.status).toBe(403);
    expect(state.products[0].quantity).toBe(3);
  });

  it("nunca deixa o estoque negativo", async () => {
    state.products[0].quantity = 0;
    const res: any = await POST(request({ productId: "gilete" }), ctx);
    expect(res.ok).toBe(false);
    expect(res.status).toBe(400);
    expect(res.error.message).toContain("Estoque insuficiente");
    expect(state.products[0].quantity).toBe(0);
    expect(state.consumptions).toHaveLength(0);
  });

  it("é idempotente: o mesmo produto não é descontado duas vezes do mesmo corte", async () => {
    await POST(request({ productId: "gilete" }), ctx);
    const res: any = await POST(request({ productId: "gilete" }), ctx);
    expect(res.ok).toBe(false);
    expect(res.status).toBe(409);
    expect(res.error.message).toContain("já foi descontado");
    expect(state.products[0].quantity).toBe(2);
    expect(state.consumptions).toHaveLength(1);
  });

  it("rejeita produto de outra salão", async () => {
    state.products[0].companyId = "c-outra";
    const res: any = await POST(request({ productId: "gilete" }), ctx);
    expect(res.ok).toBe(false);
    expect(res.status).toBe(404);
    expect(state.consumptions).toHaveLength(0);
  });
});
