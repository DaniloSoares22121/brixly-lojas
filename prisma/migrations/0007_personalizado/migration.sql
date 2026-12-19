-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "customIssue" TEXT,
ADD COLUMN     "isCustom" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "artworks" JSONB;

-- CreateTable
CREATE TABLE "ProductArtwork" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "placementId" TEXT NOT NULL,
    "placementName" TEXT NOT NULL,
    "placementPriceCents" INTEGER NOT NULL,
    "url" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "hasAlpha" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductArtwork_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProductArtwork_productId_placementId_key" ON "ProductArtwork"("productId", "placementId");

-- AddForeignKey
ALTER TABLE "ProductArtwork" ADD CONSTRAINT "ProductArtwork_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

