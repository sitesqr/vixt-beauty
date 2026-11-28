import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock do Prisma: simula wallet, transação e o extrato em memória.
const state = {
  balance: 10_000,
  transactions: [] as { providerRef?: string | null; amountCents: number; type: string; description?: string | null }[],
};

const updateMany = vi.fn(async ({ where, data }: any) => {
  if (state.balance < (where.balanceCents?.gte ?? 0)) return { count: 0 };
  if (data.balanceCents?.decrement) state.balance -= data.balanceCents.decrement;
  if (data.balanceCents?.increment) state.balance += data.balanceCents.increment;
  return { count: 1 };
});

const findFirst = vi.fn(async ({ where }: any) => {
  if (where.providerRef) {
    return state.transactions.find((t) => t.providerRef === where.providerRef) ?? null;
  }
  return null;
});

const walletUpsert = vi.fn(async () => ({ id: "w1", companyId: "c1", balanceCents: state.balance }));

const walletUpdate = vi.fn(async ({ data }: any) => {
  if (data.balanceCents?.increment) state.balance += data.balanceCents.increment;
  if (data.balanceCents?.decrement) state.balance -= data.balanceCents.decrement;
  return { id: "w1", balanceCents: state.balance };
});

const transactionCreate = vi.fn(async ({ data }: any) => {
  state.transactions.push(data);
  return data;
});

vi.mock("@/lib/prisma", () => ({
  prisma: {
    wallet: { upsert: walletUpsert, update: walletUpdate, updateMany },
    walletTransaction: { findFirst, create: transactionCreate },
  },
}));

// Importa DEPOIS do mock para que o módulo use as funções mockadas.
const { refundClientPlans, creditWallet } = await import("@/lib/wallet");

describe("refundClientPlans", () => {
  beforeEach(() => {
    state.balance = 10_000;
    state.transactions = [];
    vi.clearAllMocks();
  });

  const params = {
    companyId: "c1",
    clientId: "u1",
    clientName: "João",
    amountCents: 5000,
  };

  it("estorna o valor e registra no extrato", async () => {
    const refunded = await refundClientPlans(params);
    expect(refunded).toBe(5000);
    expect(state.balance).toBe(5000);
    expect(state.transactions).toHaveLength(1);
    expect(state.transactions[0]).toMatchObject({
      type: "WITHDRAWAL",
      amountCents: 5000,
      providerRef: "REFUND:c1:u1",
    });
  });

  it("NÃO estorna duas vezes o mesmo cliente (idempotência)", async () => {
    const first = await refundClientPlans(params);
    const second = await refundClientPlans(params);
    expect(first).toBe(5000);
    expect(second).toBe(0);
    expect(state.balance).toBe(5000);
    expect(state.transactions).toHaveLength(1);
  });

  it("nunca deixa saldo negativo: estorna no máximo o saldo disponível", async () => {
    state.balance = 2000;
    const refunded = await refundClientPlans({ ...params, amountCents: 5000 });
    expect(refunded).toBe(2000);
    expect(state.balance).toBe(0);
  });

  it("não faz nada se o cliente nunca pagou (valor zero)", async () => {
    const refunded = await refundClientPlans({ ...params, amountCents: 0 });
    expect(refunded).toBe(0);
    expect(state.transactions).toHaveLength(0);
    expect(state.balance).toBe(10_000);
  });

  it("diferencia estornos de clientes diferentes", async () => {
    await refundClientPlans(params);
    await refundClientPlans({ ...params, clientId: "u2" });
    expect(state.transactions).toHaveLength(2);
    expect(state.balance).toBe(0);
  });
});

describe("creditWallet", () => {
  beforeEach(() => {
    state.balance = 10_000;
    state.transactions = [];
    vi.clearAllMocks();
  });

  it("credita valor e registra descrição", async () => {
    await creditWallet({ companyId: "c1", amountCents: 3000, description: "Pagamento plano BP-1" });
    expect(state.balance).toBe(13_000);
    expect(state.transactions[0]).toMatchObject({
      type: "CREDIT",
      amountCents: 3000,
      description: "Pagamento plano BP-1",
    });
  });
});
