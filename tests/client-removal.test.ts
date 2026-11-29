import { describe, expect, it, vi, beforeEach } from "vitest";

const state = {
  user: { id: "cli1", role: "CLIENT", active: true, name: "João" },
  removalUpsert: vi.fn(async (_args?: any) => ({})),
  userUpdate: vi.fn(async (_args?: any) => ({})),
  subscriptionCancel: vi.fn(async (_args?: any) => ({ count: 1 })),
  invoiceAggregate: vi.fn(async (_args?: any) => ({ _sum: { amountCents: 0 } })),
};

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findFirst: async () => state.user,
      update: (args: any) => state.userUpdate(args),
    },
    clientRemoval: { upsert: (args: any) => state.removalUpsert(args) },
    clientSubscription: { updateMany: (args: any) => state.subscriptionCancel(args) },
    shopInvoice: { aggregate: (args: any) => state.invoiceAggregate(args) },
    $transaction: async (fn: any) => fn({
      clientRemoval: { upsert: state.removalUpsert },
      user: { update: state.userUpdate },
      clientSubscription: { updateMany: state.subscriptionCancel },
      shopInvoice: { aggregate: state.invoiceAggregate },
    }),
  },
}));

vi.mock("@/lib/auth", () => ({ requireCompanyContext: async () => ({ companyId: "salao1" }) }));
vi.mock("@/lib/api", () => ({
  ok: (data: any) => ({ ok: true, data }),
  fail: (message: string, status = 400) => ({ ok: false, status, error: { message } }),
  handleError: (e: any) => ({ ok: false, status: 500, error: { message: String(e) } }),
}));
vi.mock("@/lib/wallet", () => ({ refundClientPlans: async () => 0 }));
vi.mock("next/server", () => ({ NextRequest: class {} }));

const { DELETE } = await import("@/app/api/clients/[id]/route");

describe("DELETE /api/clients/[id]", () => {
  beforeEach(() => {
    state.removalUpsert.mockClear();
    state.userUpdate.mockClear();
    state.subscriptionCancel.mockClear();
  });

  it("registra a remoção apenas no salão e NÃO desativa a conta global", async () => {
    const res: any = await DELETE({} as any, { params: Promise.resolve({ id: "cli1" }) });

    expect(res.ok).toBe(true);
    expect(state.removalUpsert).toHaveBeenCalledTimes(1);
    expect(state.removalUpsert.mock.calls[0][0]).toMatchObject({
      where: { userId_companyId: { userId: "cli1", companyId: "salao1" } },
      create: { userId: "cli1", companyId: "salao1" },
    });
    // O ponto crítico: a conta do cliente continua ativa para login.
    expect(state.userUpdate).not.toHaveBeenCalled();
  });

  it("cancela assinaturas apenas do salão informado", async () => {
    await DELETE({} as any, { params: Promise.resolve({ id: "cli1" }) });

    expect(state.subscriptionCancel.mock.calls[0][0]).toMatchObject({
      where: { companyId: "salao1", clientId: "cli1", status: { in: ["ACTIVE", "PENDING"] } },
    });
  });
});
