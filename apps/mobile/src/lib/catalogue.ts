
/* =====================================================
   GOLDEN ROSE PERFUME
   PUBLIC CATALOGUE AND INVENTORY CONTRACT
===================================================== */

const PROJECT_URL =
  'https://eixbmsethgrtezhdmgsh.supabase.co';

export interface ProductVariant {
  id: string;
  sku: string | null;
  sizeMl: number | null;
  priceMinor: number;
  currency: string;

  /*
   * Supabase supplies these values from the
   * current store inventory.
   *
   * Older cached catalogue records may not
   * contain them. Missing stock information
   * must never authorize a purchase.
   */

  availableQuantity?: number;
  available?: boolean;
}

export interface ProductImage {
  storagePath: string;
  altText: string | null;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  brand: string | null;
  category: string | null;
  description: string | null;
  variants: ProductVariant[];
  images?: ProductImage[];
  createdAt?: string;
}

export interface CataloguePage {
  items: Product[];
  categories: string[];
  newArrivals: Product[];
  nextOffset: number | undefined;
}

export const PAGE_SIZE = 24;

export const MAX_ORDER_QUANTITY = 20;

/* =====================================================
   SUPABASE PUBLIC CONFIGURATION
===================================================== */

function getConfiguration() {
  const url =
    process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();

  const publishableKey =
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

  if (url !== PROJECT_URL) {
    throw new Error(
      'Configure the designated Golden Rose Supabase URL.',
    );
  }

  if (
    !publishableKey ||
    !publishableKey.startsWith('sb_publishable_')
  ) {
    throw new Error(
      'Configure the Golden Rose public API key.',
    );
  }

  return {
    url,
    publishableKey,
  };
}

/* =====================================================
   CATALOGUE RESPONSE VALIDATION
===================================================== */

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value)
  );
}

function nullableString(
  value: unknown,
): value is string | null {
  return (
    value === null ||
    typeof value === 'string'
  );
}

function isVariant(
  value: unknown,
): value is ProductVariant {
  return (
    isRecord(value) &&

    typeof value.id === 'string' &&

    nullableString(value.sku) &&

    (
      value.sizeMl === null ||
      (
        typeof value.sizeMl === 'number' &&
        Number.isFinite(value.sizeMl) &&
        value.sizeMl > 0
      )
    ) &&

    typeof value.priceMinor === 'number' &&

    Number.isSafeInteger(
      value.priceMinor,
    ) &&

    value.priceMinor >= 0 &&

    value.currency === 'NGN' &&

    (
      value.availableQuantity === undefined ||
      (
        typeof value.availableQuantity === 'number' &&

        Number.isSafeInteger(
          value.availableQuantity,
        ) &&

        value.availableQuantity >= 0
      )
    ) &&

    (
      value.available === undefined ||
      typeof value.available === 'boolean'
    )
  );
}

function isImage(
  value: unknown,
): value is ProductImage {
  return (
    isRecord(value) &&

    typeof value.storagePath === 'string' &&

    nullableString(
      value.altText,
    )
  );
}

function isProduct(
  value: unknown,
): value is Product {
  return (
    isRecord(value) &&

    typeof value.id === 'string' &&

    typeof value.slug === 'string' &&

    typeof value.name === 'string' &&

    nullableString(value.brand) &&

    nullableString(value.category) &&

    nullableString(value.description) &&

    Array.isArray(value.variants) &&

    value.variants.every(isVariant) &&

    (
      value.images === undefined ||
      (
        Array.isArray(value.images) &&
        value.images.every(isImage)
      )
    )
  );
}

/* =====================================================
   AUTHORITATIVE STOCK INFORMATION

   null = stock information unavailable.

   0 = product is currently unavailable.

   A positive integer = current sellable quantity
   reported by the catalogue service.
===================================================== */

export function getStockQuantity(
  variant: ProductVariant | undefined,
): number | null {
  if (
    !variant ||
    variant.currency !== 'NGN'
  ) {
    return null;
  }

  if (variant.available === false) {
    return 0;
  }

  const quantity =
    variant.availableQuantity;

  return (
    typeof quantity === 'number' &&

    Number.isSafeInteger(quantity) &&

    quantity >= 0
  )
    ? quantity
    : null;
}

/* =====================================================
   MAXIMUM ORDER QUANTITY

   Use the lower of:

   - Actual sellable inventory.
   - Maximum supported order quantity.

   Never assume that missing inventory means
   the product is available.
===================================================== */

export function maximumOrderQuantity(
  variant: ProductVariant | undefined,

  limit = MAX_ORDER_QUANTITY,
): number {
  if (
    !Number.isSafeInteger(limit) ||
    limit < 1
  ) {
    return 0;
  }

  return Math.min(
    limit,
    getStockQuantity(variant) ?? 0,
  );
}

/* =====================================================
   REMAINING QUANTITY THAT CAN BE ADDED

   Existing quantities already in the shopping
   bag must count toward the inventory limit.
===================================================== */

export function remainingOrderQuantity(
  variant: ProductVariant | undefined,

  existingQuantity: number,

  limit = MAX_ORDER_QUANTITY,
): number {
  if (
    !Number.isSafeInteger(existingQuantity) ||
    existingQuantity < 0
  ) {
    return 0;
  }

  return Math.max(
    0,

    maximumOrderQuantity(
      variant,
      limit,
    ) - existingQuantity,
  );
}

/* =====================================================
   HUMAN-READABLE STOCK STATUS
===================================================== */

export function stockStatusLabel(
  variant: ProductVariant | undefined,
): string {
  const quantity =
    getStockQuantity(variant);

  if (quantity === null) {
    return 'Availability not confirmed';
  }

  if (quantity === 0) {
    return 'Out of stock';
  }

  return `${quantity} available in stock`;
}

/* =====================================================
   LOAD LIVE PUBLIC CATALOGUE
===================================================== */

export async function loadCatalogue({
  search = '',
  offset = 0,
  signal,
}: {
  search?: string;
  offset?: number;
  signal?: AbortSignal;
} = {}): Promise<CataloguePage> {
  const {
    url,
    publishableKey,
  } = getConfiguration();

  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset > 1_000_000
  ) {
    throw new Error(
      'Invalid catalogue page.',
    );
  }

  const endpoint = new URL(
    '/functions/v1/catalog-public',
    url,
  );

  endpoint.searchParams.set(
    'limit',
    String(PAGE_SIZE),
  );

  endpoint.searchParams.set(
    'offset',
    String(offset),
  );

  const query =
    search.trim().slice(0, 120);

  if (query) {
    endpoint.searchParams.set(
      'search',
      query,
    );
  }

  const controller =
    new AbortController();

  const cancel =
    () => controller.abort();

  if (signal?.aborted) {
    controller.abort();
  } else {
    signal?.addEventListener(
      'abort',
      cancel,
    );
  }

  const timer =
    setTimeout(cancel, 20_000);

  try {
    const response = await fetch(
      endpoint.toString(),
      {
        method: 'GET',

        headers: {
          apikey: publishableKey,
          Accept: 'application/json',
        },

        signal: controller.signal,
      },
    );

    const data: unknown =
      await response.json()
        .catch(() => null);

    if (
      !response.ok ||
      !isRecord(data) ||
      data.ok !== true
    ) {
      throw new Error(
        'Unable to load the Golden Rose catalogue.',
      );
    }

    if (
      !Array.isArray(data.items) ||

      !data.items.every(isProduct) ||

      !Array.isArray(data.categories) ||

      !data.categories.every(
        item => typeof item === 'string',
      ) ||

      !Array.isArray(data.newArrivals) ||

      !data.newArrivals.every(isProduct)
    ) {
      throw new Error(
        'The catalogue returned incomplete product information.',
      );
    }

    return {
      items: data.items,

      categories: data.categories,

      newArrivals: data.newArrivals,

      nextOffset:
        data.items.length === PAGE_SIZE &&
        offset + PAGE_SIZE <= 1_000_000

          ? offset + PAGE_SIZE

          : undefined,
    };

  } finally {
    clearTimeout(timer);

    signal?.removeEventListener(
      'abort',
      cancel,
    );
  }
}

/* =====================================================
   SAFE PUBLIC PRODUCT IMAGE URL
===================================================== */

export function productImageUrl(
  path: string | undefined,
): string | null {
  if (!path) {
    return null;
  }

  const segments =
    path.split('/');

  if (
    segments.some(
      part =>
        !part ||
        part === '.' ||
        part === '..' ||
        part.includes('\\'),
    )
  ) {
    return null;
  }

  return (
    PROJECT_URL +

    '/storage/v1/object/public/golden-rose-products/' +

    segments
      .map(encodeURIComponent)
      .join('/')
  );
}

/* =====================================================
   PRODUCT PRICE DISPLAY

   Preserve the existing catalogue pricing
   behavior, including out-of-stock products.

   Purchase availability is determined separately
   by the inventory functions above.
===================================================== */

export function lowestPrice(
  product: Product,
): number | null {
  const prices = product.variants
    .filter(
      variant =>
        variant.currency === 'NGN' &&

        Number.isSafeInteger(
          variant.priceMinor,
        ) &&

        variant.priceMinor >= 0,
    )
    .map(
      variant => variant.priceMinor,
    );

  return prices.length

    ? Math.min(...prices)

    : null;
}
