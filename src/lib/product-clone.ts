// "Clonar produto" (puro, testável): monta os dados da cópia.
//  - Produto próprio (MANUAL): cópia independente, como sempre foi.
//  - Produto do fornecedor (SUPPLIER): a cópia continua SUPPLIER e ligada ao mesmo item do catálogo compartilhado
//    (catalogProductId), com supplierRef nulo (supplierRef é único por loja). Assim o pedido com o clone vai ao
//    Drop System com o id do original (supplierRefOf) e a sincronização leva custo/estoque/disponibilidade — mas como
//    título, descrição e fotos ficam marcados como editados, ela nunca troca o que o lojista mudou no clone.
import type { Prisma, Product, ProductArtwork, ProductImage, ProductVariant } from '@prisma/client'

export function cloneProductData(p: Product & { images: ProductImage[]; variants: ProductVariant[]; artworks?: ProductArtwork[] }, opts: { custom?: boolean } = {}): Prisma.ProductUncheckedCreateInput {
  const fromSupplier = p.source === 'SUPPLIER' && !!(p.supplierRef || p.catalogProductId)
  return {
    storeId: p.storeId,
    source: fromSupplier ? 'SUPPLIER' : 'MANUAL',
    supplierRef: null,
    catalogProductId: fromSupplier ? p.catalogProductId : null,
    accountCostCents: fromSupplier ? p.accountCostCents : null,
    supplierRemovedAt: fromSupplier ? p.supplierRemovedAt : null,
    title: `${p.title} (${opts.custom ? 'personalizado' : 'cópia'})`.slice(0, 150),
    // personalizado: estampas copiadas junto (o PNG é o mesmo arquivo; remover no clone não apaga o original)
    isCustom: fromSupplier && (!!opts.custom || !!p.isCustom),
    ...(fromSupplier && p.artworks?.length
      ? { artworks: { create: p.artworks.map((a) => ({ placementId: a.placementId, placementName: a.placementName, placementPriceCents: a.placementPriceCents, url: a.url, path: a.path, width: a.width, height: a.height, hasAlpha: a.hasAlpha, notes: a.notes, position: a.position })) } }
      : {}),
    description: p.description,
    sku: p.sku ? `${p.sku}-C` : null,
    costCents: p.costCents,
    priceCents: p.priceCents,
    // Fornecedor: preço manual continua manual; quem seguia a regra continua seguindo pelo custo do fornecedor.
    manualPriceCents: fromSupplier ? p.manualPriceCents : p.manualPriceCents ?? (p.costCents ? null : p.priceCents),
    compareAtCents: p.compareAtCents,
    stock: p.stock,
    active: false,
    categoryId: p.categoryId,
    categoryEdited: p.categoryEdited,
    weightGrams: p.weightGrams,
    supplierData: (p.supplierData ?? undefined) as Prisma.InputJsonValue | undefined,
    titleEdited: true,
    descriptionEdited: true,
    imagesEdited: true,
    // fotos e vídeos apontam para os mesmos arquivos (sem "path": apagar na cópia não apaga o original)
    images: {
      create: p.images.map((i) => ({ url: i.url, path: null, kind: i.kind, alt: i.alt, posterUrl: i.posterUrl, posterPath: null, source: 'UPLOAD' as const, width: i.width, height: i.height, position: i.position, hidden: i.hidden })),
    },
    variants: {
      create: p.variants.map((v) => ({ name: v.name, color: v.color, size: v.size, sku: v.sku, costCents: v.costCents, priceCents: v.priceCents, stock: v.stock, active: v.active, position: v.position })),
    },
  }
}
