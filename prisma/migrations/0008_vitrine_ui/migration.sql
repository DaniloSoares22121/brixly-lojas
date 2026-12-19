-- AlterTable
ALTER TABLE "Store" ADD COLUMN     "accentColor" TEXT,
ADD COLUMN     "announcement" TEXT,
ADD COLUMN     "bgColor" TEXT,
ADD COLUMN     "cardShape" TEXT NOT NULL DEFAULT 'SQUARE',
ADD COLUMN     "cornerStyle" TEXT NOT NULL DEFAULT 'ROUNDED',
ADD COLUMN     "faviconPath" TEXT,
ADD COLUMN     "faviconUrl" TEXT,
ADD COLUMN     "fontFamily" TEXT NOT NULL DEFAULT 'inter',
ADD COLUMN     "logoLightPath" TEXT,
ADD COLUMN     "logoLightUrl" TEXT,
ADD COLUMN     "shareImagePath" TEXT,
ADD COLUMN     "shareImageUrl" TEXT;

-- CreateTable
CREATE TABLE "StoreBanner" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "imagePath" TEXT,
    "width" INTEGER,
    "height" INTEGER,
    "mobileUrl" TEXT,
    "mobilePath" TEXT,
    "link" TEXT,
    "alt" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoreBanner_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StoreBanner_storeId_position_idx" ON "StoreBanner"("storeId", "position");

-- AddForeignKey
ALTER TABLE "StoreBanner" ADD CONSTRAINT "StoreBanner_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

