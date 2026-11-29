-- Remove o vínculo de um cliente com um salão específico, sem desativar a conta global.
-- A conta do cliente continua válida para login e para os demais salões.

CREATE TABLE IF NOT EXISTS "client_removals" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "client_removals_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "client_removals_user_id_company_id_key"
    ON "client_removals"("user_id", "company_id");

CREATE INDEX IF NOT EXISTS "client_removals_company_id_idx"
    ON "client_removals"("company_id");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'client_removals_user_id_fkey'
    ) THEN
        ALTER TABLE "client_removals" ADD CONSTRAINT "client_removals_user_id_fkey"
            FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'client_removals_company_id_fkey'
    ) THEN
        ALTER TABLE "client_removals" ADD CONSTRAINT "client_removals_company_id_fkey"
            FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- Recupera contas de clientes que haviam sido desativadas pela antiga exclusão
-- global (antes deste modelo, a rota fazia user.active=false). Agora a exclusão
-- é por salão, então a conta volta a valer para login e para os demais salões.
-- A única origem de User.active=false era essa rota, então é seguro reativar.
UPDATE "users" SET "active" = true WHERE "role" = 'CLIENT' AND "active" = false;
