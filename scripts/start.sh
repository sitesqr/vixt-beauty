#!/bin/sh
# Start de produção do VIXT Beauty.
#
# Aplica as migrações antes de subir o Next.js. O banco fica no Neon e, no free
# tier, a conexão pode falhar de forma transitória enquanto o compute "acorda".
# Por isso tentamos algumas vezes. Se ainda falhar, abortamos: subir com o schema
# desatualizado causaria 500 silenciosos nas rotas das tabelas novas, e o
# health check (SELECT 1) não detectaria o problema.
set -u

MIGRATION_OK=0
ATTEMPTS="${MIGRATION_ATTEMPTS:-5}"
INTERVAL="${MIGRATION_RETRY_INTERVAL:-3}"

i=1
while [ "$i" -le "$ATTEMPTS" ]; do
  echo "[start] aplicando migrações (tentativa $i/$ATTEMPTS)..."
  if npx prisma migrate deploy; then
    MIGRATION_OK=1
    break
  fi
  i=$((i + 1))
  if [ "$i" -le "$ATTEMPTS" ]; then
    echo "[start] falha transitória; tentando novamente em ${INTERVAL}s..."
    sleep "$INTERVAL"
  fi
done

if [ "$MIGRATION_OK" -ne 1 ]; then
  echo "[start] ERRO: não foi possível aplicar as migrações após $ATTEMPTS tentativas. Abortando." >&2
  exit 1
fi
echo "[start] migrações aplicadas com sucesso."

echo "[start] iniciando Next.js..."
exec npx next start -H 0.0.0.0 -p "${PORT:-3001}"
