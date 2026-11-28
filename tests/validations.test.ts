import { describe, expect, it } from "vitest";
import {
  appointmentSchema,
  assignShopPlanSchema,
  changePasswordSchema,
  companySettingsSchema,
  productSchema,
  shopPlanSchema,
  subscribeShopPlanSchema,
} from "@/lib/validations";

describe("appointmentSchema", () => {
  const valid = {
    companyId: "c1",
    professionalId: "p1",
    serviceId: "s1",
    date: "2026-11-23",
    time: "10:00",
  };

  it("aceita agendamento válido com um serviço (formato legado)", () => {
    expect(appointmentSchema.parse(valid)).toMatchObject(valid);
  });

  it("aceita múltiplos serviços", () => {
    const parsed = appointmentSchema.parse({ ...valid, serviceId: undefined, serviceIds: ["s1", "s2"] });
    expect(parsed.serviceIds).toEqual(["s1", "s2"]);
  });

  it("rejeita agendamento sem nenhum serviço", () => {
    expect(() => appointmentSchema.parse({ ...valid, serviceId: undefined })).toThrow();
    expect(() => appointmentSchema.parse({ ...valid, serviceId: undefined, serviceIds: [] })).toThrow();
  });

  it("rejeita mais de 10 serviços", () => {
    expect(() => appointmentSchema.parse({ ...valid, serviceId: undefined, serviceIds: Array(11).fill("s1") })).toThrow();
  });

  it("rejeita horários impossíveis (99:99)", () => {
    expect(() => appointmentSchema.parse({ ...valid, time: "99:99" })).toThrow();
    expect(() => appointmentSchema.parse({ ...valid, time: "24:00" })).toThrow();
    expect(() => appointmentSchema.parse({ ...valid, time: "10:60" })).toThrow();
  });

  it("aceita limites válidos de horário", () => {
    expect(appointmentSchema.parse({ ...valid, time: "00:00" }).time).toBe("00:00");
    expect(appointmentSchema.parse({ ...valid, time: "23:59" }).time).toBe("23:59");
  });

  it("rejeita datas inválidas", () => {
    expect(() => appointmentSchema.parse({ ...valid, date: "2026-13-45" })).toThrow();
    expect(() => appointmentSchema.parse({ ...valid, date: "2026-02-30" })).toThrow();
    expect(() => appointmentSchema.parse({ ...valid, date: "23/11/2026" })).toThrow();
  });
});

describe("shopPlanSchema", () => {
  const valid = {
    name: "Plano Corte Mensal",
    priceCents: 5000,
    creditsPerMonth: 4,
    durationMonths: 1,
    active: true,
    sortOrder: 0,
  };

  it("aceita plano válido", () => {
    const parsed = shopPlanSchema.parse(valid);
    expect(parsed.priceCents).toBe(5000);
    expect(parsed.durationMonths).toBe(1);
  });

  it("rejeita preço abaixo do mínimo", () => {
    expect(() => shopPlanSchema.parse({ ...valid, priceCents: 50 })).toThrow();
  });

  it("rejeita zero créditos", () => {
    expect(() => shopPlanSchema.parse({ ...valid, creditsPerMonth: 0 })).toThrow();
  });

  it("rejeita duração acima de 12 meses", () => {
    expect(() => shopPlanSchema.parse({ ...valid, durationMonths: 13 })).toThrow();
  });

  it("converte strings numéricas", () => {
    const parsed = shopPlanSchema.parse({ ...valid, priceCents: "8990", creditsPerMonth: "8" });
    expect(parsed.priceCents).toBe(8990);
    expect(parsed.creditsPerMonth).toBe(8);
  });
});

describe("subscribeShopPlanSchema / assignShopPlanSchema", () => {
  it("subscribe usa PIX como método padrão", () => {
    expect(subscribeShopPlanSchema.parse({ planId: "p1" }).method).toBe("PIX");
  });

  it("assign usa PIX como método padrão", () => {
    expect(assignShopPlanSchema.parse({ clientId: "u1", planId: "p1" }).method).toBe("PIX");
  });

  it("rejeita método de pagamento inválido", () => {
    expect(() => subscribeShopPlanSchema.parse({ planId: "p1", method: "DINHEIRO" })).toThrow();
    expect(() => assignShopPlanSchema.parse({ clientId: "u1", planId: "p1", method: "BOLETO" })).toThrow();
  });

  it("exige clientId e planId na atribuição", () => {
    expect(() => assignShopPlanSchema.parse({ planId: "p1" })).toThrow();
  });
});

describe("companySettingsSchema (CPF/CNPJ)", () => {
  const base = {
    name: "Salão Teste",
    workingHours: [],
    minAdvanceHours: 4,
    minRescheduleHours: 2,
  };

  it("aceita CPF com 11 dígitos", () => {
    expect(companySettingsSchema.parse({ ...base, cpfCnpj: "123.456.789-00" }).cpfCnpj).toContain("123");
  });

  it("aceita CNPJ com 14 dígitos", () => {
    expect(companySettingsSchema.parse({ ...base, cpfCnpj: "12.345.678/0001-90" }).cpfCnpj).toContain("12");
  });

  it("rejeita CPF/CNPJ com quantidade inválida de dígitos", () => {
    expect(() => companySettingsSchema.parse({ ...base, cpfCnpj: "12345" })).toThrow();
  });

  it("permite CPF/CNPJ vazio", () => {
    expect(companySettingsSchema.parse({ ...base, cpfCnpj: "" }).cpfCnpj).toBe("");
  });

  it("valida CEP com 8 dígitos", () => {
    expect(companySettingsSchema.parse({ ...base, zipCode: "21941-900" }).zipCode).toBe("21941-900");
    expect(() => companySettingsSchema.parse({ ...base, zipCode: "123" })).toThrow();
  });

  it("aceita número e bairro do endereço", () => {
    const parsed = companySettingsSchema.parse({ ...base, addressNumber: "1200", neighborhood: "Consolação" });
    expect(parsed.addressNumber).toBe("1200");
    expect(parsed.neighborhood).toBe("Consolação");
  });
});

describe("productSchema", () => {
  const valid = { name: "Pomada modeladora", price: 39.9, quantity: 12 };

  it("aceita produto válido", () => {
    const parsed = productSchema.parse(valid);
    expect(parsed.price).toBe(39.9);
    expect(parsed.quantity).toBe(12);
    expect(parsed.active).toBe(true);
  });

  it("aceita preço zero e quantidade zero", () => {
    expect(productSchema.parse({ ...valid, price: 0, quantity: 0 })).toMatchObject({ price: 0, quantity: 0 });
  });

  it("rejeita nome curto", () => {
    expect(() => productSchema.parse({ ...valid, name: "P" })).toThrow();
  });

  it("rejeita preço negativo e quantidade negativa", () => {
    expect(() => productSchema.parse({ ...valid, price: -1 })).toThrow();
    expect(() => productSchema.parse({ ...valid, quantity: -1 })).toThrow();
  });

  it("aceita campos opcionais", () => {
    const parsed = productSchema.parse({ ...valid, category: "Cabelo", barcode: "7891234567890", description: "Fixação média" });
    expect(parsed.category).toBe("Cabelo");
    expect(parsed.barcode).toBe("7891234567890");
  });
});

describe("changePasswordSchema", () => {
  const valid = {
    currentPassword: "senhaAntiga1",
    newPassword: "novaSenha123",
    confirmPassword: "novaSenha123",
  };

  it("aceita senha forte com letras e números", () => {
    expect(changePasswordSchema.parse(valid)).toMatchObject(valid);
  });

  it("rejeita senhas sem números", () => {
    expect(() => changePasswordSchema.parse({ ...valid, newPassword: "novasenha", confirmPassword: "novasenha" })).toThrow();
  });

  it("rejeita senhas sem letras", () => {
    expect(() => changePasswordSchema.parse({ ...valid, newPassword: "12345678", confirmPassword: "12345678" })).toThrow();
  });

  it("rejeita senhas curtas", () => {
    expect(() => changePasswordSchema.parse({ ...valid, newPassword: "abc1", confirmPassword: "abc1" })).toThrow();
  });

  it("rejeita confirmação diferente", () => {
    expect(() => changePasswordSchema.parse({ ...valid, confirmPassword: "outraSenha1" })).toThrow();
  });
});
