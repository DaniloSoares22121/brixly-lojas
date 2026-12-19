-- Vitrine pública e checkout: aparência da loja, frete fixo dos produtos próprios e link público do pedido.
ALTER TABLE "Store" ADD COLUMN "logoUrl" TEXT,
ADD COLUMN "logoPath" TEXT,
ADD COLUMN "brandColor" TEXT,
ADD COLUMN "tagline" TEXT,
ADD COLUMN "contactWhatsapp" TEXT,
ADD COLUMN "contactInstagram" TEXT,
ADD COLUMN "manualShippingCents" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "Order" ADD COLUMN "publicToken" TEXT,
ADD COLUMN "source" TEXT,
ADD COLUMN "shippingService" TEXT,
ADD COLUMN "shippingEtaDays" INTEGER,
ADD COLUMN "pixQrImage" TEXT;

CREATE UNIQUE INDEX "Order_publicToken_key" ON "Order"("publicToken");
