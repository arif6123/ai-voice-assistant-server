-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('CUSTOMER', 'ADMIN');

-- CreateEnum
CREATE TYPE "VoiceName" AS ENUM ('Aoede', 'Kore', 'Zephyr', 'Leda', 'Puck', 'Charon', 'Fenrir', 'Orus');

-- CreateEnum
CREATE TYPE "EmailDeliveryMode" AS ENUM ('PLATFORM', 'CUSTOM_SMTP');

-- AlterTable
ALTER TABLE "conversations" ADD COLUMN     "assistant_id" TEXT;

-- AlterTable
ALTER TABLE "meetings" ADD COLUMN     "assistant_id" TEXT;

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'CUSTOMER',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistants" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "public_key" TEXT NOT NULL,
    "brand_name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "voice_name" "VoiceName" NOT NULL DEFAULT 'Aoede',
    "website_url" TEXT,
    "company_summary" TEXT NOT NULL DEFAULT '',
    "location" TEXT NOT NULL DEFAULT '',
    "working_hours" TEXT NOT NULL DEFAULT '',
    "contact_email" TEXT NOT NULL DEFAULT '',
    "contact_phone" TEXT NOT NULL DEFAULT '',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Dhaka',
    "services" JSONB NOT NULL DEFAULT '[]',
    "faqs" JSONB NOT NULL DEFAULT '[]',
    "ai_rules" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "extra_notes" TEXT NOT NULL DEFAULT '',
    "compiled_prompt" TEXT NOT NULL DEFAULT '',
    "booking_enabled" BOOLEAN NOT NULL DEFAULT true,
    "booking_days" TEXT[] DEFAULT ARRAY['Sun', 'Mon', 'Tue', 'Wed', 'Thu']::TEXT[],
    "booking_start_time" TEXT NOT NULL DEFAULT '10:00',
    "booking_end_time" TEXT NOT NULL DEFAULT '18:00',
    "booking_duration_minutes" INTEGER NOT NULL DEFAULT 30,
    "static_meeting_url" TEXT,
    "email_mode" "EmailDeliveryMode" NOT NULL DEFAULT 'PLATFORM',
    "notification_email" TEXT NOT NULL DEFAULT '',
    "smtp_host" TEXT,
    "smtp_port" INTEGER,
    "smtp_user" TEXT,
    "smtp_password_encrypted" TEXT,
    "allowed_domains" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assistants_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "assistants_public_key_key" ON "assistants"("public_key");

-- CreateIndex
CREATE UNIQUE INDEX "assistants_slug_key" ON "assistants"("slug");

-- CreateIndex
CREATE INDEX "assistants_user_id_idx" ON "assistants"("user_id");

-- CreateIndex
CREATE INDEX "conversations_assistant_id_created_at_idx" ON "conversations"("assistant_id", "created_at");

-- CreateIndex
CREATE INDEX "meetings_assistant_id_preferred_date_preferred_time_idx" ON "meetings"("assistant_id", "preferred_date", "preferred_time");

-- AddForeignKey
ALTER TABLE "assistants" ADD CONSTRAINT "assistants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_assistant_id_fkey" FOREIGN KEY ("assistant_id") REFERENCES "assistants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "meetings" ADD CONSTRAINT "meetings_assistant_id_fkey" FOREIGN KEY ("assistant_id") REFERENCES "assistants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
