import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AuthError } from "./auth";
import { ClientRemovedError } from "./client-access";

export function ok<T>(data: T, status = 200) {
  return NextResponse.json({ success: true, data }, { status });
}

export function fail(message: string, status = 400, details?: unknown) {
  return NextResponse.json(
    { success: false, error: { message, details } },
    { status }
  );
}

/** Traduz apenas mensagens genéricas do Zod; mensagens customizadas já vêm em pt-BR. */
function translateZodMessage(message: string): string {
  const map: Record<string, string> = {
    "Invalid email address": "E-mail inválido",
    "Invalid url": "URL inválida",
    "Required": "Campo obrigatório",
    "Too small: expected string to have >=1 characters": "Campo obrigatório",
    "Too small: expected string to have >=2 characters": "Deve ter ao menos 2 caracteres",
    "Too small: expected string to have >=3 characters": "Deve ter ao menos 3 caracteres",
    "Too small: expected string to have >=8 characters": "Deve ter ao menos 8 caracteres",
    "Too big: expected string to have <=2 characters": "Deve ter no máximo 2 caracteres",
    "Invalid input: expected string, received number": "Informe um texto válido",
    "Invalid input: expected number, received string": "Informe um número válido",
    "Invalid input: expected boolean, received string": "Informe verdadeiro ou falso",
  };
  return map[message] || message;
}

export function handleError(error: unknown) {
  console.error("[API ERROR]", error);
  if (error instanceof ZodError) {
    const fields: Record<string, string> = {};
    for (const issue of error.issues) {
      fields[issue.path.join(".")] = translateZodMessage(issue.message);
    }
    return fail("Dados inválidos", 422, fields);
  }
  if (error instanceof AuthError) {
    return fail(error.message, error.status);
  }
  if (error instanceof ClientRemovedError) {
    return fail(error.message, error.status);
  }
  if (error instanceof Error && "code" in error && (error as any).code === "P2002") {
    return fail("Registro duplicado (valor já em uso)", 409);
  }
  return fail("Erro interno do servidor", 500);
}
