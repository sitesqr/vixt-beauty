import "server-only";
import { prisma } from "./prisma";

/** Cliente da API Asaas v3. A chave e o ambiente vêm do banco (AsaasConfig) ou env. */
export type AsaasEnv = "sandbox" | "production";

export async function getAsaasConfig() {
  const cfg = await prisma.asaasConfig.findFirst({ where: { active: true } });
  const apiKey = cfg?.apiKey || process.env.ASAAS_API_KEY || "";
  const environment = (cfg?.environment || process.env.ASAAS_ENVIRONMENT || "sandbox") as AsaasEnv;
  const walletId = cfg?.walletId || process.env.ASAAS_WALLET_ID || null;
  const webhookToken = cfg?.webhookToken || process.env.ASAAS_WEBHOOK_TOKEN || null;
  const baseUrl =
    environment === "production"
      ? "https://api.asaas.com/v3"
      : "https://sandbox.asaas.com/api/v3";
  return { apiKey, environment, walletId, webhookToken, baseUrl, configured: Boolean(apiKey) };
}

export class AsaasError extends Error {
  status: number;
  details?: unknown;
  constructor(message: string, status = 500, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

/** Dados mínimos do salão exigidos pelo Asaas para gerar uma cobrança. */
export type BillingReadiness = {
  ready: boolean;
  /** Somente uso interno (painel do salão). Nunca exponha ao cliente final. */
  missing: string[];
};

export function checkBillingReadiness(company: {
  cpfCnpj?: string | null;
  addressNumber?: string | null;
  zipCode?: string | null;
} | null): BillingReadiness {
  const missing: string[] = [];
  if (!company?.cpfCnpj || ![11, 14].includes(company.cpfCnpj.replace(/\D/g, "").length)) {
    missing.push("CPF/CNPJ");
  }
  if (!company?.addressNumber) missing.push("número do endereço");
  if (!company?.zipCode || company.zipCode.replace(/\D/g, "").length !== 8) missing.push("CEP");
  return { ready: missing.length === 0, missing };
}

/** Exige CPF/CNPJ, número e CEP do salão antes de gerar qualquer cobrança. */
export async function assertBillingReady(companyId: string) {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { cpfCnpj: true, addressNumber: true, zipCode: true },
  });
  const { ready, missing } = checkBillingReadiness(company);
  if (!ready) {
    throw new AsaasError(
      `Este salão ainda não habilitou pagamentos online. Avise o salão para cadastrar ${missing.join(", ")} em Configurações.`,
      400
    );
  }
  return company;
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  overrideKey?: string
): Promise<T> {
  const cfg = await getAsaasConfig();
  const key = overrideKey || cfg.apiKey;
  if (!key) throw new AsaasError("Asaas não configurado", 503);

  const res = await fetch(`${cfg.baseUrl}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      access_token: key,
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message = json?.errors?.[0]?.description || json?.message || `Erro Asaas (${res.status})`;
    throw new AsaasError(message, res.status, json);
  }
  return json as T;
}

export type AsaasCustomer = {
  id: string;
  name: string;
  email?: string;
  cpfCnpj?: string;
};

/** Cria (ou reaproveita) um cliente Asaas para a empresa. */
export async function ensureCustomer(company: {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  cpfCnpj?: string | null;
  address?: string | null;
  addressNumber?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
}): Promise<AsaasCustomer> {
  function addressPayload() {
    const a: Record<string, string> = {};
    if (company.address) a.address = company.address.slice(0, 100);
    if (company.addressNumber) a.addressNumber = company.addressNumber;
    if (company.neighborhood) a.province = company.neighborhood;
    if (company.city) a.city = company.city;
    if (company.state) a.state = company.state;
    if (company.zipCode) a.postalCode = company.zipCode.replace(/\D/g, "");
    return a;
  }

  const existing = await prisma.asaasCustomer.findUnique({ where: { companyId: company.id } });
  if (existing) {
    // Atualiza CPF/CNPJ e endereço no Asaas se mudaram depois da criação do cliente.
    const patch: Record<string, string> = {};
    if (company.cpfCnpj && company.cpfCnpj !== existing.cpfCnpj) patch.cpfCnpj = company.cpfCnpj;
    Object.assign(patch, addressPayload());
    if (Object.keys(patch).length) {
      try {
        await request("PUT", `/customers/${existing.customerId}`, patch);
        if (patch.cpfCnpj) await prisma.asaasCustomer.update({ where: { id: existing.id }, data: { cpfCnpj: patch.cpfCnpj } });
      } catch { /* mantém cliente existente se a atualização falhar */ }
    }
    return { id: existing.customerId, name: company.name, email: existing.email || undefined };
  }

  const cfg = await getAsaasConfig();
  const payload: Record<string, string> = {
    name: company.name,
    email: company.email || `contato+${company.id}@vixtbeauty.com`,
    ...addressPayload(),
  };
  if (company.cpfCnpj) payload.cpfCnpj = company.cpfCnpj;
  if (company.phone) payload.mobilePhone = company.phone.replace(/\D/g, "");
  if (cfg.walletId) payload.walletId = cfg.walletId;

  const created = await request<AsaasCustomer>("POST", "/customers", payload);

  await prisma.asaasCustomer.create({
    data: {
      companyId: company.id,
      customerId: created.id,
      walletId: cfg.walletId,
      email: payload.email,
      cpfCnpj: payload.cpfCnpj || null,
    },
  });
  return created;
}

export type AsaasPayment = {
  id: string;
  status: string;
  value: number;
  netValue?: number;
  billingType: string;
  dueDate: string;
  invoiceUrl?: string;
  bankSlipUrl?: string;
  pixQrCode?: string;
  pixCopyPaste?: string;
  customer?: string;
  externalReference?: string | null;
};

/** Cria uma cobrança (PIX + boleto) no Asaas para uma fatura. */
export async function createCharge(params: {
  customerId: string;
  valueCents: number;
  dueDate: Date;
  description: string;
  externalReference: string;
  walletId?: string | null;
}): Promise<AsaasPayment> {
  const cfg = await getAsaasConfig();
  const payload: Record<string, unknown> = {
    customer: params.customerId,
    billingType: "PIX",
    value: params.valueCents / 100,
    dueDate: params.dueDate.toISOString().slice(0, 10),
    description: params.description.slice(0, 120),
    externalReference: params.externalReference,
  };
  if (params.walletId || cfg.walletId) payload.walletId = params.walletId || cfg.walletId;

  return request<AsaasPayment>("POST", "/payments", payload);
}

/** Busca uma cobrança pelo ID do Asaas. */
export async function getPayment(paymentId: string): Promise<AsaasPayment> {
  return request<AsaasPayment>("GET", `/payments/${paymentId}`);
}

/** Busca o QR Code e o código copia-e-cola de um PIX. */
export async function getPixQrCode(paymentId: string): Promise<{ encodedImage?: string; payload?: string }> {
  try {
    return await request<{ encodedImage?: string; payload?: string }>("GET", `/payments/${paymentId}/pixQrCode`);
  } catch {
    return {};
  }
}

/** Cria um checkout de cartão de crédito no Asaas (página de pagamento hospedada). */
export async function createCheckout(params: {
  customerId: string;
  valueCents: number;
  description: string;
  externalReference: string;
  billingType?: "CREDIT_CARD" | "UNDEFINED";
}): Promise<{ id: string; link: string }> {
  const cfg = await getAsaasConfig();
  const baseUrl = process.env.RENDER_EXTERNAL_URL || process.env.NEXT_PUBLIC_APP_URL || "";
  const payload: Record<string, unknown> = {
    customer: params.customerId,
    billingTypes: ["CREDIT_CARD"],
    chargeTypes: ["DETACHED"],
    minutesToExpire: 60,
    externalReference: params.externalReference,
    items: [
      {
        name: "Assinatura VIXT Beauty".slice(0, 30),
        description: params.description.slice(0, 120),
        quantity: 1,
        value: params.valueCents / 100,
      },
    ],
  };
  if (baseUrl) {
    payload.callback = {
      successUrl: `${baseUrl}/dashboard/assinatura?status=success`,
      cancelUrl: `${baseUrl}/dashboard/assinatura?status=canceled`,
      expiredUrl: `${baseUrl}/dashboard/assinatura?status=expired`,
    };
  }
  if (cfg.walletId) payload.walletId = cfg.walletId;
  return request<{ id: string; link: string }>("POST", "/checkouts", payload);
}

/** Consulta o saldo da carteira (conta) no Asaas. */
export async function getWalletBalance(): Promise<{ balance: number }> {
  const res = await request<{ balance?: number }>("GET", "/finance/balance");
  return { balance: res.balance ?? 0 };
}

/** Configura o webhook de pagamentos no Asaas. */
export async function configureWebhook(webhookUrl: string, authToken?: string | null) {
  const payload: Record<string, unknown> = {
    name: "VIXT Beauty - Assinaturas",
    url: webhookUrl,
    email: process.env.ASAAS_WEBHOOK_EMAIL || "admin@vixtbeauty.com",
    enabled: true,
    interrupted: false,
    apiVersion: 3,
    sendType: "SEQUENTIALLY",
    events: ["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED", "PAYMENT_OVERDUE"],
  };
  if (authToken) payload.authToken = authToken;
  return request<unknown>("POST", "/webhooks", payload);
}

/** Prefixo usado no externalReference de toda cobrança criada pelo VIXT Beauty. */
export const ASAAS_REFERENCE_PREFIX = "VB-";

/** Lista apenas as cobranças geradas por este app (externalReference prefixado com VB-). */
export async function listPayments(limit = 100) {
  // Filtro nativo da API: só traz cobranças com externalReference iniciado por VB-.
  const res = await request<{ data: AsaasPayment[] }>(
    "GET",
    `/payments?externalReference=${encodeURIComponent(ASAAS_REFERENCE_PREFIX)}&limit=${limit}`
  );
  const data = (res.data || []).filter(
    (p) => typeof p.externalReference === "string" && p.externalReference.startsWith(ASAAS_REFERENCE_PREFIX)
  );
  return { data };
}

/** Cria uma transferência PIX (saque da carteira do salão). */
export async function createPixTransfer(params: {
  valueCents: number;
  pixKey: string;
  pixKeyType: "CPF" | "CNPJ" | "EMAIL" | "PHONE" | "EVP";
  description?: string;
  externalReference: string;
}): Promise<{ id: string; status: string }> {
  return request<{ id: string; status: string }>("POST", "/transfers", {
    value: params.valueCents / 100,
    pixAddressKey: params.pixKey,
    pixAddressKeyType: params.pixKeyType,
    description: (params.description || "Saque VIXT Beauty").slice(0, 80),
    externalReference: params.externalReference,
  });
}

/** Lista os webhooks cadastrados na conta Asaas. */
export async function listWebhooks(): Promise<{ data: Array<{ id: string; url: string; enabled?: boolean }> }> {
  return request<{ data: Array<{ id: string; url: string; enabled?: boolean }> }>("GET", "/webhooks?limit=100");
}

/** ID do evento do webhook a partir do payload (suporta vários formatos). */
export function extractEventId(payload: Record<string, any>): string | null {
  return payload?.id || payload?.eventId || payload?.data?.id || null;
}
