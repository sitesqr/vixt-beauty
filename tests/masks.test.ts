import { describe, expect, it } from "vitest";
import { maskCpfCnpj, maskZipCode } from "@/lib/utils";

describe("maskCpfCnpj", () => {
  it("formata CPF em tempo real", () => {
    expect(maskCpfCnpj("12345678909")).toBe("123.456.789-09");
  });

  it("formata CNPJ em tempo real", () => {
    expect(maskCpfCnpj("11222333000181")).toBe("11.222.333/0001-81");
  });

  it("mantém máscara parcial enquanto digita CPF", () => {
    expect(maskCpfCnpj("123")).toBe("123");
    expect(maskCpfCnpj("123456")).toBe("123.456");
    expect(maskCpfCnpj("123456789")).toBe("123.456.789");
    expect(maskCpfCnpj("1234567890")).toBe("123.456.789-0");
  });

  it("aceita valor já formatado e dígitos com pontuação", () => {
    expect(maskCpfCnpj("123.456.789-09")).toBe("123.456.789-09");
    expect(maskCpfCnpj("11.222.333/0001-81")).toBe("11.222.333/0001-81");
  });

  it("descarta caracteres não numéricos e limita a 14 dígitos", () => {
    expect(maskCpfCnpj("abc12.345-678/9012-34xyz")).toBe("12.345.678/9012-34");
  });
});

describe("maskZipCode", () => {
  it("formata CEP em tempo real", () => {
    expect(maskZipCode("01310100")).toBe("01310-100");
  });

  it("mantém máscara parcial e limita a 8 dígitos", () => {
    expect(maskZipCode("01310")).toBe("01310");
    expect(maskZipCode("013101")).toBe("01310-1");
    expect(maskZipCode("01310100123")).toBe("01310-100");
  });
});
