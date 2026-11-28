import "server-only";
import { createCipheriv, createDecipheriv, randomBytes, createHash } from "crypto";

/**
 * Criptografa tokens do WhatsApp em repouso usando AES-256-GCM.
 * A chave é derivada de JWT_SECRET (já obrigatório no projeto), sem nova variável de ambiente.
 */
function deriveKey(): Buffer {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET não configurado — não é possível proteger credenciais do WhatsApp");
  return createHash("sha256").update(secret).digest();
}

const PREFIX = "enc:v1:";

/** Cifra um segredo. Textos já cifrados passam direto (idempotente). */
export function encryptSecret(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value.startsWith(PREFIX)) return value;

  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString("base64")}.${tag.toString("base64")}.${encrypted.toString("base64")}`;
}

/** Decifra um segredo. Retorna null se inválido ou não cifrado. */
export function decryptSecret(value: string | null | undefined): string | null {
  if (!value) return null;
  if (!value.startsWith(PREFIX)) return null;

  try {
    const [ivB64, tagB64, dataB64] = value.slice(PREFIX.length).split(".");
    const decipher = createDecipheriv("aes-256-gcm", deriveKey(), Buffer.from(ivB64, "base64"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataB64, "base64")),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    console.error("[WHATSAPP CRYPTO] Falha ao decifrar segredo");
    return null;
  }
}
