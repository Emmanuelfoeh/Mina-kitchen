-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'REFUNDED');

-- AlterTable
ALTER TABLE "vendors" ADD COLUMN     "billingCancelAt" TIMESTAMP(3),
ADD COLUMN     "billingCustomerId" TEXT,
ADD COLUMN     "billingEmailToken" TEXT,
ADD COLUMN     "billingPeriodEndsAt" TIMESTAMP(3),
ADD COLUMN     "billingProvider" TEXT,
ADD COLUMN     "billingSubscriptionId" TEXT,
ADD COLUMN     "gracePeriodEndsAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "invoices" (
    "id" TEXT NOT NULL,
    "providerInvoiceId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "reference" TEXT,
    "amount" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'PENDING',
    "periodStart" TIMESTAMP(3),
    "periodEnd" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "planAtIssue" TEXT,
    "vendorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "billing_events" (
    "id" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "error" TEXT,
    "vendorId" TEXT,

    CONSTRAINT "billing_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "invoices_providerInvoiceId_key" ON "invoices"("providerInvoiceId");

-- CreateIndex
CREATE INDEX "invoices_vendorId_createdAt_idx" ON "invoices"("vendorId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "billing_events_eventKey_key" ON "billing_events"("eventKey");

-- CreateIndex
CREATE INDEX "billing_events_type_receivedAt_idx" ON "billing_events"("type", "receivedAt");

-- CreateIndex
CREATE INDEX "billing_events_vendorId_receivedAt_idx" ON "billing_events"("vendorId", "receivedAt");

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "vendors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

