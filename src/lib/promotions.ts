export const FREE_SHIPPING_THRESHOLD = 350

type PromotionItem = {
  productName: string
  quantity: number
  isDefault: boolean
  unitPrice: number
}

function getBundleProduct(name: string) {
  const normalized = name.toLowerCase().replace(/[^a-z0-9]/g, "")
  if (normalized.includes("aurashield") && normalized.includes("sun")) {
    return "sunscreen"
  }
  if (normalized.includes("ceraaura")) return "moisturizer"
  if (
    normalized.includes("melaaura") ||
    (normalized.includes("mela") && normalized.includes("pigmentation"))
  ) {
    return "pigmentation"
  }
  return null
}

export function getBundleDiscount(items: PromotionItem[]) {
  const products = {
    sunscreen: { quantity: 0, unitPrice: 0 },
    moisturizer: { quantity: 0, unitPrice: 0 },
    pigmentation: { quantity: 0, unitPrice: 0 },
  }

  for (const item of items) {
    if (!item.isDefault) continue
    const product = getBundleProduct(item.productName)
    if (product) {
      products[product].quantity += item.quantity
      products[product].unitPrice = item.unitPrice
    }
  }

  const threeProductBundles = Math.min(
    products.sunscreen.quantity,
    products.moisturizer.quantity,
    products.pigmentation.quantity,
  )
  const twoProductBundles = Math.min(
    products.sunscreen.quantity - threeProductBundles,
    products.moisturizer.quantity - threeProductBundles,
  )

  const threeProductSavings = Math.max(
    0,
    products.sunscreen.unitPrice +
      products.moisturizer.unitPrice +
      products.pigmentation.unitPrice -
      1199,
  )
  const twoProductSavings = Math.max(
    0,
    products.sunscreen.unitPrice + products.moisturizer.unitPrice - 849,
  )
  return threeProductBundles * threeProductSavings + twoProductBundles * twoProductSavings
}
