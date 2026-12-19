-- SEO editável: loja, categoria e produto (nulos = gerado automaticamente)
ALTER TABLE "Store" ADD COLUMN "seoTitle" TEXT, ADD COLUMN "seoDescription" TEXT, ADD COLUMN "seoKeywords" TEXT;
ALTER TABLE "Category" ADD COLUMN "seoTitle" TEXT, ADD COLUMN "seoDescription" TEXT, ADD COLUMN "seoKeywords" TEXT;
ALTER TABLE "Product" ADD COLUMN "seoTitle" TEXT, ADD COLUMN "seoDescription" TEXT, ADD COLUMN "seoKeywords" TEXT;

-- Gerador de mockup: marca as fotos geradas (gerar de novo troca só essas)
ALTER TABLE "ProductImage" ADD COLUMN "mockupKey" TEXT;
