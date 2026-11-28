-- Baixa de insumos descartáveis por atendimento (ex.: uma gilete por corte).
-- Usa IF NOT EXISTS para tolerar ambientes onde parte já foi aplicada.

CREATE TABLE IF NOT EXISTS "stock_consumptions" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "appointment_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "consumed_by_id" TEXT,
    "consumed_by_name" TEXT NOT NULL,
    "product_name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_consumptions_pkey" PRIMARY KEY ("id")
);

-- Um mesmo produto só é descontado uma vez por agendamento (idempotência).
CREATE UNIQUE INDEX IF NOT EXISTS "stock_consumptions_appointment_id_product_id_key" ON "stock_consumptions"("appointment_id", "product_id");
CREATE INDEX IF NOT EXISTS "stock_consumptions_company_id_created_at_idx" ON "stock_consumptions"("company_id", "created_at");

DO $$ BEGIN
  ALTER TABLE "stock_consumptions" ADD CONSTRAINT "stock_consumptions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "stock_consumptions" ADD CONSTRAINT "stock_consumptions_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "stock_consumptions" ADD CONSTRAINT "stock_consumptions_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
