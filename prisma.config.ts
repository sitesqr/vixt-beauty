import "dotenv/config";
import { defineConfig } from "prisma/config";

/**
 * Normaliza a URL do banco para o Prisma CLI.
 *
 * O Prisma 7 trata `sslmode=require` como alias de `verify-full` no engine de
 * migrações. Com o host do Neon isso pode falhar com P1001 mesmo quando a URL
 * funciona no runtime (que usa @prisma/adapter-pg). Tornar o modo explícito
 * (`verify-full` ou `uselibpqcompat=true`) mantém a conexão segura e faz o CLI
 * usar a mesma interpretação do driver `pg`.
 *
 * O comportamento do runtime não é alterado: apenas o datasource usado pelo
 * Prisma CLI (migrate, generate, studio, seed) passa por aqui.
 */
function normalizeCliDatabaseUrl(url: string | undefined): string {
  if (!url) {
    throw new Error("DATABASE_URL não está definida no ambiente.");
  }

  try {
    const parsed = new URL(url);

    if (parsed.searchParams.get("sslmode") === "require") {
      // O engine do Prisma 7 interpreta `require` como `verify-full`, mas não
      // Herda a configuração de CA do `pg`. Declarar `verify-full` explicita a
      // intenção e faz o CLI usar o mesmo caminho que já funciona no runtime.
      parsed.searchParams.set("sslmode", "verify-full");
    }

    return parsed.toString();
  } catch {
    // URL incomum: devolve o valor original e deixa o Prisma validar.
    return url;
  }
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
  },
  datasource: {
    url: normalizeCliDatabaseUrl(process.env.DATABASE_URL),
  },
});
