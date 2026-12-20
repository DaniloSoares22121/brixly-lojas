-- CreateEnum
CREATE TYPE "MlPublishStatus" AS ENUM ('QUEUED', 'PUBLISHED', 'NEEDS_INFO', 'ERROR', 'OFF');

-- AlterTable
ALTER TABLE "MlConnection" ADD COLUMN     "attrDefaults" JSONB,
ADD COLUMN     "brand" TEXT,
ADD COLUMN     "listingType" TEXT NOT NULL DEFAULT 'gold_special',
ADD COLUMN     "markupPct" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "noStockQty" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN     "publishAll" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "MlListing" ADD COLUMN     "pausedByStore" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pushedHash" TEXT,
ADD COLUMN     "pushedPriceCents" INTEGER;

-- CreateTable
CREATE TABLE "MlPublish" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "status" "MlPublishStatus" NOT NULL DEFAULT 'QUEUED',
    "categoryId" TEXT,
    "categoryName" TEXT,
    "domainId" TEXT,
    "family" BOOLEAN,
    "answers" JSONB,
    "missing" JSONB,
    "pictures" JSONB,
    "lastError" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MlPublish_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MlPublish_productId_key" ON "MlPublish"("productId");

-- CreateIndex
CREATE INDEX "MlPublish_storeId_status_idx" ON "MlPublish"("storeId", "status");

-- AddForeignKey
ALTER TABLE "MlPublish" ADD CONSTRAINT "MlPublish_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MlPublish" ADD CONSTRAINT "MlPublish_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

