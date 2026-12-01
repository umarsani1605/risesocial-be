CREATE TABLE "ryls_leads" (
    "event_id" UUID NOT NULL,
    "edition" VARCHAR(32) NOT NULL,
    "email_hash" CHAR(64) NOT NULL,
    "registration_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ryls_leads_pkey" PRIMARY KEY ("event_id")
);

CREATE UNIQUE INDEX "ryls_leads_edition_email_hash_key" ON "ryls_leads"("edition", "email_hash");
CREATE UNIQUE INDEX "ryls_leads_registration_id_key" ON "ryls_leads"("registration_id");
