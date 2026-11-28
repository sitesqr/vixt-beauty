/**
 * Configura o robô de WhatsApp de um salão diretamente no banco.
 *
 * Uso:
 *   npx tsx --env-file=.env scripts/configure-whatsapp.ts listar
 *   npx tsx --env-file=.env scripts/configure-whatsapp.ts configurar <slug> <phoneNumberId> <accessToken> <verifyToken> <appSecret> [greeting]
 *   npx tsx --env-file=.env scripts/configure-whatsapp.ts desativar <slug>
 *
 * Os segredos são cifrados com AES-256-GCM usando JWT_SECRET (mesmo esquema da aplicação).
 */
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { createCipheriv, createHash, randomBytes } from "crypto";

const PREFIX = "enc:v1:";

function encryptSecret(value: string): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET não configurado no .env");
  const key = createHash("sha256").update(secret).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `${PREFIX}${iv.toString("base64")}.${cipher.getAuthTag().toString("base64")}.${encrypted.toString("base64")}`;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === "ajuda") {
    console.log(`
Comandos:
  listar                                      Lista salãos e status do bot
  configurar <slug> <phoneId> <token> <verify> <secret> [saudacao]
                                              Ativa o bot com as credenciais da Meta
  desativar <slug>                            Desativa o bot do salão
`);
    return;
  }

  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

  try {
    if (command === "listar") {
      const companies = await prisma.company.findMany({
        select: {
          slug: true, name: true,
          whatsappConfig: { select: { phoneNumberId: true, enabled: true, aiEnabled: true, greetingMessage: true } },
        },
        orderBy: { name: "asc" },
      });
      console.table(
        companies.map((c) => ({
          slug: c.slug,
          nome: c.name,
          bot: c.whatsappConfig?.enabled ? "ATIVO" : "desativado",
          phoneNumberId: c.whatsappConfig?.phoneNumberId || "—",
          ia: c.whatsappConfig?.aiEnabled ? "sim" : "não",
        }))
      );
      return;
    }

    const slug = args[0];
    if (!slug) throw new Error("Informe o slug do salão (use 'listar' para ver)");

    const company = await prisma.company.findUnique({ where: { slug }, select: { id: true, name: true } });
    if (!company) throw new Error(`Salão com slug "${slug}" não encontrada`);

    if (command === "desativar") {
      await prisma.whatsAppConfig.update({
        where: { companyId: company.id },
        data: { enabled: false },
      });
      console.log(`✅ Bot desativado: ${company.name}`);
      return;
    }

    if (command === "configurar") {
      const [phoneNumberId, accessToken, verifyToken, appSecret, greeting] = args.slice(1);
      if (!phoneNumberId || !accessToken || !verifyToken || !appSecret) {
        throw new Error("Informe: <slug> <phoneNumberId> <accessToken> <verifyToken> <appSecret>");
      }
      await prisma.whatsAppConfig.upsert({
        where: { companyId: company.id },
        create: {
          companyId: company.id,
          phoneNumberId,
          accessToken: encryptSecret(accessToken),
          verifyToken: encryptSecret(verifyToken),
          appSecret: encryptSecret(appSecret),
          greetingMessage: greeting || null,
          enabled: true,
          aiEnabled: true,
        },
        update: {
          phoneNumberId,
          accessToken: encryptSecret(accessToken),
          verifyToken: encryptSecret(verifyToken),
          appSecret: encryptSecret(appSecret),
          greetingMessage: greeting || null,
          enabled: true,
        },
      });
      console.log(`✅ Bot configurado e ativado: ${company.name}`);
      console.log(`   Webhook: ${process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"}/api/whatsapp/webhook`);
      console.log("   Verify token: use o mesmo valor no painel da Meta");
      return;
    }

    throw new Error(`Comando desconhecido: ${command}`);
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

main().catch((error) => {
  console.error("❌", error instanceof Error ? error.message : error);
  process.exit(1);
});
