-- Configuração do WhatsApp Business Cloud por salão.
-- Usa IF NOT EXISTS para tolerar ambientes onde parte já foi aplicada.

CREATE TABLE IF NOT EXISTS "whatsapp_configs" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "phone_number_id" TEXT,
    "display_phone" TEXT,
    "access_token" TEXT,
    "verify_token" TEXT,
    "app_secret" TEXT,
    "greeting_message" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "ai_enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "whatsapp_configs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "whatsapp_conversations" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "customer_phone" TEXT NOT NULL,
    "customer_name" TEXT,
    "state" TEXT NOT NULL DEFAULT 'IDLE',
    "data" JSONB NOT NULL DEFAULT '{}',
    "last_message_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "whatsapp_conversations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "whatsapp_events" (
    "id" TEXT NOT NULL,
    "message_id" TEXT NOT NULL,
    "company_id" TEXT,
    "payload" JSONB NOT NULL,
    "processed" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "whatsapp_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "whatsapp_configs_company_id_key" ON "whatsapp_configs"("company_id");
CREATE INDEX IF NOT EXISTS "whatsapp_configs_phone_number_id_idx" ON "whatsapp_configs"("phone_number_id");
CREATE UNIQUE INDEX IF NOT EXISTS "whatsapp_conversations_company_id_customer_phone_key" ON "whatsapp_conversations"("company_id", "customer_phone");
CREATE INDEX IF NOT EXISTS "whatsapp_conversations_company_id_last_message_at_idx" ON "whatsapp_conversations"("company_id", "last_message_at");
CREATE UNIQUE INDEX IF NOT EXISTS "whatsapp_events_message_id_key" ON "whatsapp_events"("message_id");
CREATE INDEX IF NOT EXISTS "whatsapp_events_company_id_created_at_idx" ON "whatsapp_events"("company_id", "created_at");

DO $$ BEGIN
  ALTER TABLE "whatsapp_configs" ADD CONSTRAINT "whatsapp_configs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "whatsapp_conversations" ADD CONSTRAINT "whatsapp_conversations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
