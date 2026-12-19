-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "accountCostCents" INTEGER,
ADD COLUMN     "catalogProductId" TEXT;

-- AlterTable
ALTER TABLE "SupplierConnection" ADD COLUMN     "accountDiffers" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "accountNote" TEXT;

-- CreateTable
CREATE TABLE "SupplierCatalogProduct" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'DROPSYSTEM',
    "externalId" TEXT NOT NULL,
    "sku" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "costCents" INTEGER,
    "stock" INTEGER,
    "available" BOOLEAN NOT NULL DEFAULT true,
    "weightGrams" INTEGER,
    "categoryRef" TEXT,
    "categoryName" TEXT,
    "data" JSONB,
    "contentHash" TEXT NOT NULL,
    "imagesKey" TEXT NOT NULL,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierCatalogProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierCatalogImage" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "path" TEXT,
    "width" INTEGER,
    "height" INTEGER,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SupplierCatalogImage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierCatalogState" (
    "provider" TEXT NOT NULL,
    "lastSyncedAt" TIMESTAMP(3),
    "lastSyncOk" BOOLEAN,
    "lastError" TEXT,
    "productCount" INTEGER NOT NULL DEFAULT 0,
    "syncing" BOOLEAN NOT NULL DEFAULT false,
    "progress" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierCatalogState_pkey" PRIMARY KEY ("provider")
);

-- CreateTable
CREATE TABLE "SupplierCatalogChange" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'DROPSYSTEM',
    "externalId" TEXT NOT NULL,
    "title" TEXT,
    "kind" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupplierCatalogChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SupplierCatalogProduct_provider_removedAt_idx" ON "SupplierCatalogProduct"("provider", "removedAt");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierCatalogProduct_provider_externalId_key" ON "SupplierCatalogProduct"("provider", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierCatalogImage_productId_sourceKey_key" ON "SupplierCatalogImage"("productId", "sourceKey");

-- CreateIndex
CREATE INDEX "SupplierCatalogChange_createdAt_idx" ON "SupplierCatalogChange"("createdAt");

-- CreateIndex
CREATE INDEX "Product_catalogProductId_idx" ON "Product"("catalogProductId");

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_catalogProductId_fkey" FOREIGN KEY ("catalogProductId") REFERENCES "SupplierCatalogProduct"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierCatalogImage" ADD CONSTRAINT "SupplierCatalogImage_productId_fkey" FOREIGN KEY ("productId") REFERENCES "SupplierCatalogProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;

