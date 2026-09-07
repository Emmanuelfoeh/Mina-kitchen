-- Persist contact-form enquiries.
--
-- The form previously never reached the server at all, and the route it should
-- have called logged a subject line and discarded the message while telling the
-- customer "we will get back to you within 24 hours". Storing the enquiry means
-- a failed email no longer loses it.
CREATE TYPE "InquiryStatus" AS ENUM ('NEW', 'READ', 'RESPONDED', 'ARCHIVED');

CREATE TABLE "inquiries" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "subject" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "status" "InquiryStatus" NOT NULL DEFAULT 'NEW',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "tenantId" TEXT NOT NULL,

    CONSTRAINT "inquiries_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "inquiries_tenantId_createdAt_idx" ON "inquiries"("tenantId", "createdAt");

ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
