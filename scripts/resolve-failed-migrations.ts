/**
 * Recupera migrations que falharam em produção antes de `migrate deploy`.
 *
 * Uma migration que falha fica registrada em _prisma_migrations sem
 * finished_at/rolled_back_at, e o Prisma se recusa a aplicar as próximas
 * (P3009). Em PostgreSQL o DDL é transacional, então a migration falha não
 * deixou mudanças parciais: basta marcá-la como rolled-back para que o
 * `migrate deploy` a tente novamente.
 *
 * Roda no boot do serviço (antes das migrações) e é idempotente.
 */
import "dotenv/config";
import pg from "pg";
import { execFileSync } from "child_process";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("[migrate-resolve] DATABASE_URL não definida");
    process.exit(1);
  }

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query<{ migration_name: string }>(
      `SELECT migration_name FROM _prisma_migrations
       WHERE finished_at IS NULL AND rolled_back_at IS NULL
       ORDER BY started_at ASC`
    );
    for (const row of rows) {
      console.log(`[migrate-resolve] marcando como rolled-back: ${row.migration_name}`);
      execFileSync(
        "npx",
        ["prisma", "migrate", "resolve", "--rolled-back", row.migration_name],
        { stdio: "inherit", env: process.env }
      );
    }
    if (rows.length === 0) {
      console.log("[migrate-resolve] nenhuma migration falha pendente");
    }
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error("[migrate-resolve] erro:", e);
  process.exit(1);
});
