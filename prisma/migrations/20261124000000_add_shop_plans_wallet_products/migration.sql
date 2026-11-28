-- Planos mensais do salão, carteira interna, estoque e múltiplos serviços por agendamento.
-- Tudo com IF NOT EXISTS para tolerar ambientes onde parte já foi aplicada.

ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "pix_key" TEXT;

DO $$ BEGIN
  CREATE TYPE "client_subscription_status" AS ENUM ('PENDING', 'ACTIVE', 'EXPIRED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "WalletTransactionType" AS ENUM ('CREDIT', 'WITHDRAWAL');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "WalletTransactionStatus" AS ENUM ('PENDING', 'COMPLETED', 'FAILED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "shop_plans" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price_cents" INTEGER NOT NULL,
    "credits_per_month" INTEGER NOT NULL,
    "duration_months" INTEGER NOT NULL DEFAULT 1,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "shop_plans_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "client_subscriptions" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "shop_plan_id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "status" "client_subscription_status" NOT NULL DEFAULT 'PENDING',
    "credits_total" INTEGER NOT NULL,
    "credits_used" INTEGER NOT NULL DEFAULT 0,
    "current_period_start" TIMESTAMP(3) NOT NULL,
    "current_period_end" TIMESTAMP(3) NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'ASAAS',
    "provider_ref" TEXT,
    "invoice_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "client_subscriptions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "shop_invoices" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "shop_plan_id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "status" "invoice_status" NOT NULL DEFAULT 'PENDING',
    "provider_ref" TEXT,
    "paid_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "shop_invoices_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "credit_usages" (
    "id" TEXT NOT NULL,
    "subscription_id" TEXT NOT NULL,
    "appointment_id" TEXT NOT NULL,
    "client_id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "credit_usages_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "wallets" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "balance_cents" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "wallets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "wallet_transactions" (
    "id" TEXT NOT NULL,
    "wallet_id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "type" "WalletTransactionType" NOT NULL,
    "status" "WalletTransactionStatus" NOT NULL DEFAULT 'PENDING',
    "amount_cents" INTEGER NOT NULL,
    "description" TEXT,
    "pix_key" TEXT,
    "provider_ref" TEXT,
    "failure_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "wallet_transactions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "products" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT,
    "price_cents" INTEGER NOT NULL DEFAULT 0,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "barcode" TEXT,
    "image_url" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "appointment_services" (
    "id" TEXT NOT NULL,
    "appointment_id" TEXT NOT NULL,
    "service_id" TEXT,
    "service_name" TEXT NOT NULL,
    "service_price_cents" INTEGER NOT NULL,
    "duration_min" INTEGER NOT NULL,
    CONSTRAINT "appointment_services_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "shop_plans_company_id_active_idx" ON "shop_plans"("company_id", "active");
CREATE UNIQUE INDEX IF NOT EXISTS "shop_invoices_number_key" ON "shop_invoices"("number");
CREATE INDEX IF NOT EXISTS "shop_invoices_company_id_idx" ON "shop_invoices"("company_id");
CREATE INDEX IF NOT EXISTS "shop_invoices_client_id_idx" ON "shop_invoices"("client_id");
CREATE INDEX IF NOT EXISTS "client_subscriptions_company_client_status_idx" ON "client_subscriptions"("company_id", "client_id", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "credit_usages_appointment_id_key" ON "credit_usages"("appointment_id");
CREATE INDEX IF NOT EXISTS "credit_usages_subscription_id_idx" ON "credit_usages"("subscription_id");
CREATE UNIQUE INDEX IF NOT EXISTS "wallets_company_id_key" ON "wallets"("company_id");
CREATE INDEX IF NOT EXISTS "wallet_transactions_company_created_idx" ON "wallet_transactions"("company_id", "created_at");
CREATE INDEX IF NOT EXISTS "products_company_id_active_idx" ON "products"("company_id", "active");
CREATE INDEX IF NOT EXISTS "appointment_services_appointment_id_idx" ON "appointment_services"("appointment_id");

ALTER TABLE "shop_plans" ADD CONSTRAINT "shop_plans_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "client_subscriptions" ADD CONSTRAINT "client_subscriptions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "client_subscriptions" ADD CONSTRAINT "client_subscriptions_shop_plan_id_fkey" FOREIGN KEY ("shop_plan_id") REFERENCES "shop_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "client_subscriptions" ADD CONSTRAINT "client_subscriptions_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "client_subscriptions" ADD CONSTRAINT "client_subscriptions_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "shop_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "shop_invoices" ADD CONSTRAINT "shop_invoices_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "shop_invoices" ADD CONSTRAINT "shop_invoices_shop_plan_id_fkey" FOREIGN KEY ("shop_plan_id") REFERENCES "shop_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "shop_invoices" ADD CONSTRAINT "shop_invoices_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "credit_usages" ADD CONSTRAINT "credit_usages_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "client_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "credit_usages" ADD CONSTRAINT "credit_usages_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "credit_usages" ADD CONSTRAINT "credit_usages_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "credit_usages" ADD CONSTRAINT "credit_usages_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_wallet_id_fkey" FOREIGN KEY ("wallet_id") REFERENCES "wallets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "products" ADD CONSTRAINT "products_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "appointment_services" ADD CONSTRAINT "appointment_services_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "appointment_services" ADD CONSTRAINT "appointment_services_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE SET NULL ON UPDATE CASCADE;
