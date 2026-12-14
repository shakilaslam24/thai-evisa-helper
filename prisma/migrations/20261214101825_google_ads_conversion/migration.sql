-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_GlobalSettings" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'global',
    "companyName" TEXT NOT NULL DEFAULT 'DreamFly Consultancy',
    "tagline" TEXT NOT NULL DEFAULT 'Fly Beyond Your Dreams',
    "logoLightId" TEXT,
    "logoDarkId" TEXT,
    "faviconId" TEXT,
    "addressLine1" TEXT NOT NULL DEFAULT '',
    "addressLine2" TEXT NOT NULL DEFAULT '',
    "city" TEXT NOT NULL DEFAULT '',
    "country" TEXT NOT NULL DEFAULT '',
    "googleMapsUrl" TEXT NOT NULL DEFAULT '',
    "googleMapsEmbed" TEXT NOT NULL DEFAULT '',
    "facebookUrl" TEXT NOT NULL DEFAULT '',
    "instagramUrl" TEXT NOT NULL DEFAULT '',
    "tiktokUrl" TEXT NOT NULL DEFAULT '',
    "youtubeUrl" TEXT NOT NULL DEFAULT '',
    "linkedinUrl" TEXT NOT NULL DEFAULT '',
    "officeHours" TEXT NOT NULL DEFAULT '',
    "footerText" TEXT NOT NULL DEFAULT '',
    "googleSiteVerification" TEXT NOT NULL DEFAULT '',
    "bingSiteVerification" TEXT NOT NULL DEFAULT '',
    "gaMeasurementId" TEXT NOT NULL DEFAULT '',
    "gtmContainerId" TEXT NOT NULL DEFAULT '',
    "metaPixelId" TEXT NOT NULL DEFAULT '',
    "googleAdsId" TEXT NOT NULL DEFAULT '',
    "googleAdsConversionLabel" TEXT NOT NULL DEFAULT '',
    "defaultSeoTitle" TEXT NOT NULL DEFAULT '',
    "defaultSeoDescription" TEXT NOT NULL DEFAULT '',
    "defaultSocialImageId" TEXT,
    "siteUrl" TEXT NOT NULL DEFAULT 'https://www.dreamflyconsultancy.com',
    "allowIndexing" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "GlobalSettings_logoLightId_fkey" FOREIGN KEY ("logoLightId") REFERENCES "Media" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "GlobalSettings_logoDarkId_fkey" FOREIGN KEY ("logoDarkId") REFERENCES "Media" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "GlobalSettings_faviconId_fkey" FOREIGN KEY ("faviconId") REFERENCES "Media" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "GlobalSettings_defaultSocialImageId_fkey" FOREIGN KEY ("defaultSocialImageId") REFERENCES "Media" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_GlobalSettings" ("addressLine1", "addressLine2", "allowIndexing", "bingSiteVerification", "city", "companyName", "country", "defaultSeoDescription", "defaultSeoTitle", "defaultSocialImageId", "facebookUrl", "faviconId", "footerText", "gaMeasurementId", "googleMapsEmbed", "googleMapsUrl", "googleSiteVerification", "gtmContainerId", "id", "instagramUrl", "linkedinUrl", "logoDarkId", "logoLightId", "metaPixelId", "officeHours", "siteUrl", "tagline", "tiktokUrl", "updatedAt", "youtubeUrl") SELECT "addressLine1", "addressLine2", "allowIndexing", "bingSiteVerification", "city", "companyName", "country", "defaultSeoDescription", "defaultSeoTitle", "defaultSocialImageId", "facebookUrl", "faviconId", "footerText", "gaMeasurementId", "googleMapsEmbed", "googleMapsUrl", "googleSiteVerification", "gtmContainerId", "id", "instagramUrl", "linkedinUrl", "logoDarkId", "logoLightId", "metaPixelId", "officeHours", "siteUrl", "tagline", "tiktokUrl", "updatedAt", "youtubeUrl" FROM "GlobalSettings";
DROP TABLE "GlobalSettings";
ALTER TABLE "new_GlobalSettings" RENAME TO "GlobalSettings";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
