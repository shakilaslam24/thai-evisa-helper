-- CreateTable
CREATE TABLE "EnquiryReply" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "enquiryId" TEXT NOT NULL,
    "toEmail" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "error" TEXT NOT NULL DEFAULT '',
    "sentByUserId" TEXT,
    "sentByName" TEXT NOT NULL DEFAULT '',
    "fromEmail" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" DATETIME,
    CONSTRAINT "EnquiryReply_enquiryId_fkey" FOREIGN KEY ("enquiryId") REFERENCES "Enquiry" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "EnquiryReply_sentByUserId_fkey" FOREIGN KEY ("sentByUserId") REFERENCES "AdminUser" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Enquiry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "type" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "whatsapp" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "service" TEXT NOT NULL DEFAULT '',
    "destination" TEXT NOT NULL DEFAULT '',
    "message" TEXT NOT NULL DEFAULT '',
    "payloadJson" TEXT NOT NULL DEFAULT '{}',
    "sourcePage" TEXT NOT NULL DEFAULT '',
    "referrer" TEXT NOT NULL DEFAULT '',
    "utmSource" TEXT NOT NULL DEFAULT '',
    "utmMedium" TEXT NOT NULL DEFAULT '',
    "utmCampaign" TEXT NOT NULL DEFAULT '',
    "utmContent" TEXT NOT NULL DEFAULT '',
    "utmTerm" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'new',
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "externalId" TEXT,
    "externalState" TEXT NOT NULL DEFAULT 'not_dispatched',
    "externalSyncedAt" DATETIME,
    "assignedToId" TEXT,
    "followUpAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Enquiry_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "AdminUser" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Enquiry" ("archived", "createdAt", "destination", "email", "externalId", "externalState", "externalSyncedAt", "id", "message", "name", "payloadJson", "phone", "referrer", "service", "sourcePage", "status", "type", "updatedAt", "utmCampaign", "utmContent", "utmMedium", "utmSource", "utmTerm", "whatsapp") SELECT "archived", "createdAt", "destination", "email", "externalId", "externalState", "externalSyncedAt", "id", "message", "name", "payloadJson", "phone", "referrer", "service", "sourcePage", "status", "type", "updatedAt", "utmCampaign", "utmContent", "utmMedium", "utmSource", "utmTerm", "whatsapp" FROM "Enquiry";
DROP TABLE "Enquiry";
ALTER TABLE "new_Enquiry" RENAME TO "Enquiry";
CREATE INDEX "Enquiry_type_status_idx" ON "Enquiry"("type", "status");
CREATE INDEX "Enquiry_createdAt_idx" ON "Enquiry"("createdAt");
CREATE INDEX "Enquiry_archived_idx" ON "Enquiry"("archived");
CREATE INDEX "Enquiry_assignedToId_idx" ON "Enquiry"("assignedToId");
CREATE INDEX "Enquiry_followUpAt_idx" ON "Enquiry"("followUpAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "EnquiryReply_enquiryId_createdAt_idx" ON "EnquiryReply"("enquiryId", "createdAt");

-- CreateIndex
CREATE INDEX "EnquiryReply_status_idx" ON "EnquiryReply"("status");
