
const PROJECT_URL =
  'https://eixbmsethgrtezhdmgsh.supabase.co';

export interface ProductVariant {
  id: string;
  sku: string | null;
  sizeMl: number | null;
  priceMinor: number;
  currency: string;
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

  return { url, publishableKey };
}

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
  return value === null || typeof value === 'string';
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
    Number.isSafeInteger(value.priceMinor) &&
    value.priceMinor >= 0 &&
    value.currency === 'NGN'
  );
}

function isImage(
  value: unknown,
): value is ProductImage {
  return (
    isRecord(value) &&
    typeof value.storagePath === 'string' &&
    nullableString(value.altText)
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

export async function loadCatalogue({
  search = '',
  offset = 0,
  signal,
}: {
  search?: string;
  offset?: number;
  signal?: AbortSignal;
} = {}): Promise<CataloguePage> {
  const { url, publishableKey } =
    getConfiguration();

  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset > 1_000_000
  ) {
    throw new Error('Invalid catalogue page.');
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

  const query = search.trim().slice(0, 120);

  if (query) {
    endpoint.searchParams.set('search', query);
  }

  const controller = new AbortController();

  const cancel = () => controller.abort();

  if (signal?.aborted) {
    controller.abort();
  } else {
    signal?.addEventListener('abort', cancel);
  }

  const timer = setTimeout(cancel, 20_000);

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
      await response.json().catch(() => null);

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
    signal?.removeEventListener('abort', cancel);
  }
}

export function productImageUrl(
  path: string | undefined,
): string | null {
  if (!path) return null;

  const segments = path.split('/');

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
    segments.map(encodeURIComponent).join('/')
  );
}

export function lowestPrice(
  product: Product,
): number | null {
  const prices = product.variants
    .filter(
      variant =>
        variant.currency === 'NGN' &&
        Number.isSafeInteger(variant.priceMinor) &&
        variant.priceMinor >= 0,
    )
    .map(variant => variant.priceMinor);

  return prices.length
    ? Math.min(...prices)
    : null;
}