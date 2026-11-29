import { z } from "zod";

const password = z
  .string()
  .min(8, "A senha deve ter no mínimo 8 caracteres")
  .max(72, "A senha é muito longa")
  .regex(/[A-Za-z]/, "A senha deve conter letras")
  .regex(/\d/, "A senha deve conter números");

const phone = z
  .string()
  .min(10, "Informe um telefone válido")
  .max(15)
  .regex(/^\(?\d{2}\)?[\s-]?\d{4,5}[\s-]?\d{4}$/, "Telefone inválido");

export const loginSchema = z.object({
  email: z.string().email("E-mail inválido").toLowerCase(),
  password: z.string().min(1, "Informe a senha"),
});

export const clientRegisterSchema = z
  .object({
    name: z.string().min(2, "Informe seu nome").max(120),
    email: z.string().email("E-mail inválido").toLowerCase(),
    phone,
    password,
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: "As senhas não coincidem",
    path: ["confirmPassword"],
  });

export const shopRegisterSchema = z
  .object({
    // owner
    name: z.string().min(2, "Informe seu nome completo").max(120, "Nome muito longo"),
    email: z.string().email("E-mail inválido").toLowerCase(),
    phone,
    password,
    confirmPassword: z.string().min(1, "Confirme sua senha"),
    // company
    companyName: z.string().min(2, "Informe o nome do salão").max(120, "Nome muito longo"),
    slug: z
      .string()
      .min(3, "O identificador deve ter ao menos 3 caracteres")
      .max(60, "Identificador muito longo")
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use apenas letras minúsculas, números e hífens"),
    whatsapp: phone.optional().or(z.literal("")),
    address: z.string().min(3, "Informe o endereço do salão").max(200, "Endereço muito longo"),
    city: z.string().min(2, "Informe a cidade").max(80, "Cidade muito longa"),
    state: z.string().length(2, "Informe a UF com 2 letras (ex.: SP)"),
    planId: z.string().min(1, "Escolha um plano"),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: "As senhas não coincidem",
    path: ["confirmPassword"],
  });

/** Plano mensal do salão (criado pela dona). */
export const shopPlanSchema = z.object({
  name: z.string().min(2, "Informe o nome do plano").max(80, "Nome muito longo"),
  description: z.string().max(500, "Descrição muito longa").optional().or(z.literal("")),
  priceCents: z.coerce.number().int().min(100, "Preço mínimo de R$ 1,00").max(10000000, "Preço muito alto"),
  creditsPerMonth: z.coerce.number().int().min(1, "Informe ao menos 1 crédito").max(999, "Muitos créditos"),
  durationMonths: z.coerce.number().int().min(1).max(12).default(1),
  active: z.boolean().default(true),
  sortOrder: z.coerce.number().int().min(0).max(999).default(0),
});

/** Contratação de plano pelo cliente. */
export const subscribeShopPlanSchema = z.object({
  planId: z.string().min(1, "Escolha um plano"),
  method: z.enum(["PIX", "CREDIT_CARD"]).default("PIX"),
});

/** Atribuição de plano pela dona do salão (gera cobrança via Asaas). */
export const assignShopPlanSchema = z.object({
  clientId: z.string().min(1, "Escolha o cliente"),
  planId: z.string().min(1, "Escolha um plano"),
  method: z.enum(["PIX", "CREDIT_CARD"]).default("PIX"),
});

export const serviceSchema = z.object({
  name: z.string().min(2).max(100),
  description: z.string().max(500).optional(),
  category: z.string().max(60).optional(),
  price: z.coerce.number().min(0).max(100000),
  durationMin: z.coerce.number().int().min(5).max(480),
  imageUrl: z.string().url().optional().or(z.literal("")),
  active: z.boolean().default(true),
});

export const professionalSchema = z.object({
  name: z.string().min(2).max(120),
  photoUrl: z.string().url().optional().or(z.literal("")),
  email: z.string().email().toLowerCase().optional().or(z.literal("")),
  phone: phone.optional().or(z.literal("")),
  specialties: z.array(z.string()).default([]),
  bio: z.string().max(500).optional(),
  commissionRate: z.coerce.number().int().min(0).max(100).default(0),
  active: z.boolean().default(true),
  serviceIds: z.array(z.string()).default([]),
  // Conta do profissional no sistema (role PROFESSIONAL), para concluir seus próprios atendimentos.
  userId: z.string().optional().or(z.literal("")),
});

export const appointmentSchema = z.object({
  companyId: z.string().min(1),
  professionalId: z.string().min(1),
  // Aceita um serviço (formato antigo) ou vários (novo).
  serviceId: z.string().min(1).optional(),
  serviceIds: z.array(z.string().min(1)).min(1).max(10).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida").refine((d) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
    if (!match) return false;
    const [, y, m, day] = match.map(Number);
    const dt = new Date(Date.UTC(y, m - 1, day));
    // Rejeita datas que o JS normalizaria (ex.: 2026-02-30 vira 02/03).
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === day;
  }, "Data inválida"),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Horário inválido"),
  notes: z.string().max(500).optional(),
}).refine((d) => Boolean(d.serviceId || d.serviceIds?.length), {
  message: "Escolha ao menos um serviço",
  path: ["serviceIds"],
});

/** Produto do estoque do salão. */
export const productSchema = z.object({
  name: z.string().min(2, "Informe o nome do produto").max(120),
  description: z.string().max(500).optional().or(z.literal("")),
  category: z.string().max(60).optional().or(z.literal("")),
  price: z.coerce.number().min(0, "Preço inválido").max(1000000),
  quantity: z.coerce.number().int().min(0, "Quantidade inválida").max(999999),
  barcode: z.string().max(40).optional().or(z.literal("")),
  imageUrl: z.string().max(500).optional().or(z.literal("")),
  active: z.boolean().default(true),
});

/** Baixa de insumo descartável no final de um atendimento (ex.: gilete por corte). */
export const stockConsumptionSchema = z.object({
  productId: z.string().min(1, "Selecione um produto"),
  quantity: z.coerce.number().int().min(1, "Quantidade inválida").max(100).default(1),
});

export const reviewSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().max(1000).optional(),
});

export const companySettingsSchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(1000).optional(),
  logoUrl: z.string().max(500).optional().or(z.literal("")),
  phone: phone.optional().or(z.literal("")),
  whatsapp: phone.optional().or(z.literal("")),
  address: z.string().max(200).optional(),
  addressNumber: z.string().max(20).optional().or(z.literal("")),
  neighborhood: z.string().max(80).optional().or(z.literal("")),
  zipCode: z.string().max(20).optional().or(z.literal(""))
    .refine((v) => !v || v.replace(/\D/g, "").length === 8, "Informe um CEP válido com 8 dígitos"),
  city: z.string().max(80).optional(),
  state: z.string().max(2).optional(),
  cpfCnpj: z.string().max(20).optional().or(z.literal(""))
    .refine((v) => !v || [11, 14].includes(v.replace(/\D/g, "").length), "Informe um CPF ou CNPJ válido"),
  workingHours: z
    .array(
      z.object({
        dayOfWeek: z.number().int().min(0).max(6),
        openTime: z.string().regex(/^\d{2}:\d{2}$/),
        closeTime: z.string().regex(/^\d{2}:\d{2}$/),
        enabled: z.boolean(),
      })
    )
    .default([]),
  minAdvanceHours: z.coerce.number().int().min(0).max(720).default(4),
  minRescheduleHours: z.coerce.number().int().min(0).max(720).default(2),
  lunchEnabled: z.boolean().default(false),
  lunchStartTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Informe um horário válido").default("12:00"),
  lunchDurationMin: z.coerce.number().int().min(15).max(240).default(60),
  whatsappPhoneNumberId: z.string().max(60).optional().or(z.literal("")),
  whatsappDisplayPhone: z.string().max(30).optional().or(z.literal("")),
  whatsappAccessToken: z.string().max(2000).optional().or(z.literal("")),
  whatsappVerifyToken: z.string().max(120).optional().or(z.literal("")),
  whatsappAppSecret: z.string().max(200).optional().or(z.literal("")),
  whatsappGreetingMessage: z.string().max(600).optional().or(z.literal("")),
  whatsappEnabled: z.boolean().default(false),
  whatsappAiEnabled: z.boolean().default(true),
});

/** Dados fiscais/endereço do salão exigidos pelo Asaas para gerar cobranças. */
export const companyBillingSchema = z.object({
  cpfCnpj: z.string().min(1, "Informe o CPF ou CNPJ")
    .refine((v) => [11, 14].includes(v.replace(/\D/g, "").length), "Informe um CPF ou CNPJ válido"),
  address: z.string().max(200).optional().or(z.literal("")),
  addressNumber: z.string().min(1, "Informe o número do endereço").max(20),
  neighborhood: z.string().max(80).optional().or(z.literal("")),
  zipCode: z.string().min(1, "Informe o CEP")
    .refine((v) => v.replace(/\D/g, "").length === 8, "Informe um CEP válido com 8 dígitos"),
  city: z.string().max(80).optional().or(z.literal("")),
  state: z.string().max(2).optional().or(z.literal("")),
});

/** Configuração do bot de WhatsApp (painel da proprietária). */
export const whatsappConfigSchema = z.object({
  whatsappPhoneNumberId: z.string().max(60).optional().or(z.literal("")),
  whatsappDisplayPhone: z.string().max(30).optional().or(z.literal("")),
  whatsappAccessToken: z.string().max(2000).optional().or(z.literal("")),
  whatsappVerifyToken: z.string().max(120).optional().or(z.literal("")),
  whatsappAppSecret: z.string().max(200).optional().or(z.literal("")),
  whatsappGreetingMessage: z.string().max(600).optional().or(z.literal("")),
  whatsappEnabled: z.boolean().default(false),
  whatsappAiEnabled: z.boolean().default(true),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email().toLowerCase(),
});

export const resetPasswordSchema = z
  .object({
    token: z.string().min(1),
    password,
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: "As senhas não coincidem",
    path: ["confirmPassword"],
  });

/** Troca de senha pelo próprio usuário autenticado (cliente ou dona). */
export const changePasswordSchema = z
  .object({
    currentPassword: z.string(),
    newPassword: password,
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: "As senhas não coincidem",
    path: ["confirmPassword"],
  });
