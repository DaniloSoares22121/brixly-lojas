-- AlterTable
ALTER TABLE "SupplierConnection" ADD COLUMN     "autoSendOrders" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "autoSendSince" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "AgentLink" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "phone" TEXT,
    "linkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "ordersSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentLinkCode" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentLinkCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentEvent" (
    "id" SERIAL NOT NULL,
    "storeId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "data" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MlOrder" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "shipmentId" TEXT NOT NULL,
    "mlOrderIds" TEXT[],
    "buyer" TEXT,
    "status" TEXT NOT NULL DEFAULT 'paid',
    "totalCents" INTEGER NOT NULL,
    "paidAt" TIMESTAMP(3),
    "shipStatus" TEXT,
    "supplierState" TEXT NOT NULL DEFAULT 'new',
    "supplierOrderId" TEXT,
    "supplierOrderNumber" TEXT,
    "supplierTotalCents" INTEGER,
    "supplierPixCode" TEXT,
    "supplierPixAt" TIMESTAMP(3),
    "supplierLabelPath" TEXT,
    "supplierDraft" JSONB,
    "supplierPaidAt" TIMESTAMP(3),
    "supplierError" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MlOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MlOrderItem" (
    "id" TEXT NOT NULL,
    "mlOrderId" TEXT NOT NULL,
    "productId" TEXT,
    "variantId" TEXT,
    "mlItemId" TEXT NOT NULL,
    "mlVariationId" TEXT NOT NULL DEFAULT '',
    "sku" TEXT,
    "title" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPriceCents" INTEGER NOT NULL,

    CONSTRAINT "MlOrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AgentLink_storeId_key" ON "AgentLink"("storeId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentLink_tokenHash_key" ON "AgentLink"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "AgentLinkCode_codeHash_key" ON "AgentLinkCode"("codeHash");

-- CreateIndex
CREATE INDEX "AgentLinkCode_storeId_idx" ON "AgentLinkCode"("storeId");

-- CreateIndex
CREATE INDEX "AgentEvent_storeId_id_idx" ON "AgentEvent"("storeId", "id");

-- CreateIndex
CREATE INDEX "MlOrder_storeId_createdAt_idx" ON "MlOrder"("storeId", "createdAt");

-- CreateIndex
CREATE INDEX "MlOrder_storeId_supplierState_idx" ON "MlOrder"("storeId", "supplierState");

-- CreateIndex
CREATE UNIQUE INDEX "MlOrder_storeId_shipmentId_key" ON "MlOrder"("storeId", "shipmentId");

-- CreateIndex
CREATE INDEX "MlOrderItem_mlOrderId_idx" ON "MlOrderItem"("mlOrderId");

-- AddForeignKey
ALTER TABLE "AgentLink" ADD CONSTRAINT "AgentLink_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentLinkCode" ADD CONSTRAINT "AgentLinkCode_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentEvent" ADD CONSTRAINT "AgentEvent_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MlOrder" ADD CONSTRAINT "MlOrder_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MlOrderItem" ADD CONSTRAINT "MlOrderItem_mlOrderId_fkey" FOREIGN KEY ("mlOrderId") REFERENCES "MlOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MlOrderItem" ADD CONSTRAINT "MlOrderItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MlOrderItem" ADD CONSTRAINT "MlOrderItem_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

