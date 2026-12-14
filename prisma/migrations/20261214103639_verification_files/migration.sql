-- CreateTable
CREATE TABLE "VerificationFile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "path" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "VerificationFile_path_key" ON "VerificationFile"("path");

-- CreateIndex
CREATE INDEX "VerificationFile_path_idx" ON "VerificationFile"("path");
