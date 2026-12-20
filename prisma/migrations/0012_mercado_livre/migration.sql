-- Mercado Livre: conta do lojista (OAuth) e ligação anúncio ↔ produto, com estoque nos dois lados
-- CreateEnum
CREATE TYPE "MlOrigin" AS ENUM ('ML', 'STORE');

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "mlStockAppliedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "MlConnection" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "mlUserId" TEXT NOT NULL,
    "nickname" TEXT,
    "accessTokenEnc" TEXT NOT NULL,
    "refreshTokenEnc" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "status" "SupplierStatus" NOT NULL DEFAULT 'CONNECTED',
    "autoSync" BOOLEAN NOT NULL DEFAULT true,
    "syncing" BOOLEAN NOT NULL DEFAULT false,
    "syncProgress" JSONB,
    "lastSyncAt" TIMESTAMP(3),
    "lastSyncOk" BOOLEAN,
    "lastSyncError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MlConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MlListing" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "mlUserId" TEXT NOT NULL,
    "mlItemId" TEXT NOT NULL,
    "mlVariationId" TEXT NOT NULL DEFAULT '',
    "groupKey" TEXT NOT NULL,
    "productId" TEXT,
    "variantId" TEXT,
    "origin" "MlOrigin" NOT NULL DEFAULT 'ML',
    "permalink" TEXT,
    "syncedStock" INTEGER,
    "pushingStock" INTEGER,
    "mlUpdatedAt" TEXT,
    "hiddenBySync" BOOLEAN NOT NULL DEFAULT false,
    "productHidden" BOOLEAN NOT NULL DEFAULT false,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MlListing_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MlConnection_storeId_key" ON "MlConnection"("storeId");

-- CreateIndex
CREATE UNIQUE INDEX "MlConnection_mlUserId_key" ON "MlConnection"("mlUserId");

-- CreateIndex
CREATE INDEX "MlListing_storeId_groupKey_idx" ON "MlListing"("storeId", "groupKey");

-- CreateIndex
CREATE INDEX "MlListing_productId_idx" ON "MlListing"("productId");

-- CreateIndex
CREATE INDEX "MlListing_variantId_idx" ON "MlListing"("variantId");

-- CreateIndex
CREATE UNIQUE INDEX "MlListing_storeId_mlItemId_mlVariationId_key" ON "MlListing"("storeId", "mlItemId", "mlVariationId");

-- AddForeignKey
ALTER TABLE "MlConnection" ADD CONSTRAINT "MlConnection_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MlListing" ADD CONSTRAINT "MlListing_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MlListing" ADD CONSTRAINT "MlListing_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MlListing" ADD CONSTRAINT "MlListing_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

