
import 'react-native-url-polyfill/auto';

import {
  useState,
  type ReactNode,
} from 'react';

import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import {
  SafeAreaView,
} from 'react-native-safe-area-context';

import { Image } from 'expo-image';

import {
  Heart,
  Package,
  ShoppingBag,
} from 'lucide-react-native';

import { useQueries } from '@tanstack/react-query';

import AsyncStorage from
  '@react-native-async-storage/async-storage';

import { create } from 'zustand';

import {
  persist,
  createJSONStorage,
} from 'zustand/middleware';

import {
  loadCatalogue,
  lowestPrice,
  productImageUrl,
  type Product,
} from '../lib/catalogue';

import {
  colors,
  typography,
  formatPrice,
  usePalette,
  useThemedStyles,
} from '../theme/brand';

import {
  SeasonalBackground,
} from './seasonal-background';

/* =====================================================
   PERSISTENT SHOPPING STATE
===================================================== */

export const MAX_QUANTITY = 20;
export const MAX_BAG_LINES = 50;

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SavedProduct = {
  productId: string;
  name: string;
};

export type BagLine = SavedProduct & {
  variantId: string;
  quantity: number;
};

type ShopState = {
  wishlist: SavedProduct[];
  bag: BagLine[];

  toggleWishlist: (product: Product) => void;

  addToBag: (
    product: Product,
    variantId: string,
    quantity?: number,
  ) => boolean;

  setQuantity: (
    variantId: string,
    quantity: number,
  ) => void;

  removeFromBag: (variantId: string) => void;
};

function validSaved(
  value: unknown,
): value is SavedProduct {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const item = value as Partial<SavedProduct>;

  return (
    typeof item.productId === 'string' &&
    UUID.test(item.productId) &&
    typeof item.name === 'string' &&
    item.name.trim().length > 0 &&
    item.name.length <= 500
  );
}

function validLine(
  value: unknown,
): value is BagLine {
  if (!validSaved(value)) return false;

  const item = value as Partial<BagLine>;

  return (
    typeof item.variantId === 'string' &&
    UUID.test(item.variantId) &&
    typeof item.quantity === 'number' &&
    Number.isInteger(item.quantity) &&
    item.quantity >= 1 &&
    item.quantity <= MAX_QUANTITY
  );
}

export const useShop = create<ShopState>()(
  persist(
    (set, get) => ({
      wishlist: [],
      bag: [],

      toggleWishlist: product => {
        const item = {
          productId: product.id,
          name: product.name,
        };

        if (!validSaved(item)) return;

        set(state => ({
          wishlist: state.wishlist.some(
            entry =>
              entry.productId === product.id,
          )
            ? state.wishlist.filter(
                entry =>
                  entry.productId !== product.id,
              )
            : [...state.wishlist, item].slice(-100),
        }));
      },

      addToBag: (
        product,
        variantId,
        quantity = 1,
      ) => {
        const variant = product.variants.find(
          item => item.id === variantId,
        );

        if (
          !UUID.test(product.id) ||
          !UUID.test(variantId) ||
          !variant ||
          variant.currency !== 'NGN' ||
          !Number.isSafeInteger(
            variant.priceMinor,
          ) ||
          variant.priceMinor < 0 ||
          !Number.isInteger(quantity) ||
          quantity < 1 ||
          quantity > MAX_QUANTITY
        ) {
          return false;
        }

        const bag = get().bag;

        const existing = bag.find(
          item => item.variantId === variantId,
        );

        if (existing) {
          if (
            existing.productId !== product.id ||
            existing.quantity + quantity >
              MAX_QUANTITY
          ) {
            return false;
          }

          set({
            bag: bag.map(item =>
              item.variantId === variantId
                ? {
                    ...item,

                    quantity:
                      item.quantity + quantity,
                  }
                : item,
            ),
          });

          return true;
        }

        if (bag.length >= MAX_BAG_LINES) {
          return false;
        }

        const next: BagLine = {
          productId: product.id,
          name: product.name,
          variantId,
          quantity,
        };

        if (!validLine(next)) return false;

        set({ bag: [...bag, next] });

        return true;
      },

      setQuantity: (variantId, quantity) => {
        if (!Number.isInteger(quantity)) return;

        set(state => ({
          bag:
            quantity <= 0
              ? state.bag.filter(
                  item =>
                    item.variantId !== variantId,
                )
              : state.bag.map(item =>
                  item.variantId === variantId
                    ? {
                        ...item,

                        quantity: Math.min(
                          quantity,
                          MAX_QUANTITY,
                        ),
                      }
                    : item,
                ),
        }));
      },

      removeFromBag: variantId => {
        set(state => ({
          bag: state.bag.filter(
            item => item.variantId !== variantId,
          ),
        }));
      },
    }),

    {
      name: 'golden-rose-customer-shop-v1',

      storage: createJSONStorage(
        () => AsyncStorage,
      ),

      skipHydration: true,

      partialize: state => ({
        wishlist: state.wishlist,
        bag: state.bag,
      }),

      merge: (persisted, current) => {
        const saved =
          persisted &&
          typeof persisted === 'object'
            ? (persisted as Partial<ShopState>)
            : {};

        const wishlist = Array.isArray(
          saved.wishlist,
        )
          ? saved.wishlist.filter(validSaved)
          : [];

        const bag = Array.isArray(saved.bag)
          ? saved.bag.filter(validLine)
          : [];

        return {
          ...current,

          wishlist: Array.from(
            new Map(
              wishlist.map(item => [
                item.productId,
                item,
              ]),
            ).values(),
          ).slice(0, 100),

          bag: Array.from(
            new Map(
              bag.map(item => [
                item.variantId,
                item,
              ]),
            ).values(),
          ).slice(0, MAX_BAG_LINES),
        };
      },
    },
  ),
);

/* =====================================================
   LIVE PRODUCT RESOLUTION
===================================================== */

export async function findPublicProduct(
  reference: SavedProduct,
  signal?: AbortSignal,
): Promise<Product | null> {
  let offset = 0;

  while (true) {
    if (signal?.aborted) {
      throw new Error(
        'Product request cancelled.',
      );
    }

    const page = await loadCatalogue({
      search: reference.name.slice(0, 120),
      offset,
      signal,
    });

    const product = page.items.find(
      item => item.id === reference.productId,
    );

    if (product) return product;

    if (page.nextOffset === undefined || page.nextOffset <= offset) {
      return null;
    }

    offset = page.nextOffset;
  }
}

export function useSavedProducts(
  references: SavedProduct[],
) {
  const unique = Array.from(
    new Map(
      references.map(item => [
        item.productId,
        item,
      ]),
    ).values(),
  );

  const queries = useQueries({
    queries: unique.map(item => ({
      queryKey: [
        'public-product',
        item.productId,
        item.name,
      ],

      queryFn: ({
        signal,
      }: {
        signal: AbortSignal;
      }) =>
        findPublicProduct(item, signal),

      staleTime: 30_000,
      retry: 1,
    })),
  });

  return {
    products: new Map(
      unique.map((item, index) => [
        item.productId,
        queries[index].data ?? null,
      ]),
    ),

    loading: queries.some(
      query => query.isPending,
    ),

    refreshing: queries.some(
      query => query.isRefetching,
    ),

    error: queries.some(
      query => query.isError,
    ),

    refresh: () =>
      Promise.all(
        queries.map(query => query.refetch()),
      ),
  };
}

/* =====================================================
   WHATSAPP ORDERING
===================================================== */

export async function getOrderingNumber(
  signal?: AbortSignal,
): Promise<string> {
  const url =
    process.env.EXPO_PUBLIC_SUPABASE_URL;

  const key =
    process.env
      .EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (
    url !==
      'https://eixbmsethgrtezhdmgsh.supabase.co' ||
    !key?.startsWith('sb_publishable_')
  ) {
    throw new Error(
      'Golden Rose is not configured correctly.',
    );
  }

  const response = await fetch(
    `${url}/functions/v1/store-contacts`,
    {
      headers: {
        apikey: key,
        Accept: 'application/json',
      },
      signal,
    },
  );

  const data = await response.json();

  if (
    !response.ok ||
    data?.ok !== true ||
    !Array.isArray(data.numbers)
  ) {
    throw new Error(
      'Store contact information is unavailable.',
    );
  }

  const contacts = data.numbers.filter(
    (item: {
      number?: unknown;
      purpose?: unknown;
    }) =>
      typeof item?.number === 'string' &&
      /^[1-9]\d{7,14}$/.test(item.number) &&
      item.purpose === 'orders',
  );

  const contact =
    contacts.find(
      (item: { id: string }) =>
        item.id === data.primaryId,
    ) ?? contacts[0];

  if (!contact) {
    throw new Error(
      'WhatsApp ordering is temporarily unavailable.',
    );
  }

  return contact.number as string;
}

export function buildWhatsAppUrl(
  number: string,
  message: string,
): string {
  if (!/^[1-9]\d{7,14}$/.test(number)) {
    throw new Error(
      'Invalid ordering contact.',
    );
  }

  const text = message.trim();

  if (!text) {
    throw new Error(
      'The order message is empty.',
    );
  }

  const url =
    `https://wa.me/${number}?text=` +
    encodeURIComponent(text);

  if (url.length > 7500) {
    throw new Error(
      'This order is too large for one WhatsApp message. Please split the order.',
    );
  }

  return url;
}

export async function openWhatsAppUrl(
  url: string,
): Promise<void> {
  const parsed = new URL(url);

  const number =
    parsed.pathname.replace(/^\//, '');

  const message =
    parsed.searchParams.get('text') ?? '';

  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname !== 'wa.me' ||
    parsed.username ||
    parsed.password ||
    parsed.port ||
    !/^[1-9]\d{7,14}$/.test(number) ||
    !message.trim()
  ) {
    throw new Error(
      'Invalid WhatsApp ordering link.',
    );
  }

  const webUrl =
    buildWhatsAppUrl(number, message);

  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') {
      window.location.assign(webUrl);
      return;
    }

    await Linking.openURL(webUrl);
    return;
  }

  const nativeUrl =
    `whatsapp://send?phone=${number}` +
    `&text=${encodeURIComponent(message)}`;

  try {
    await Linking.openURL(nativeUrl);
  } catch {
    await Linking.openURL(webUrl);
  }
}

export async function openWhatsApp(
  number: string,
  message: string,
): Promise<void> {
  await openWhatsAppUrl(
    buildWhatsAppUrl(number, message),
  );
}

/* =====================================================
   SHARED SEASONAL APPLICATION SCREEN
===================================================== */

export function Screen({
  children,
  title,
  subtitle,
  refreshing,
  onRefresh,
}: {
  children: ReactNode;
  title?: string;
  subtitle?: string;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const palette = usePalette();
  const styles = useUI();

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={styles.screen}
    >
      <SeasonalBackground />

      <KeyboardAvoidingView
        style={{ flex: 1 }}

        behavior={
          Platform.OS === 'ios'
            ? 'padding'
            : undefined
        }
      >
        <ScrollView
          style={styles.transparent}

          showsVerticalScrollIndicator={false}

          keyboardShouldPersistTaps="handled"

          contentContainerStyle={
            styles.scrollContent
          }

          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={Boolean(refreshing)}
                onRefresh={onRefresh}
                tintColor={palette.goldDark}
                colors={[palette.goldDark]}
              />
            ) : undefined
          }
        >
          <View style={styles.container}>
            {title ? (
              <View style={styles.heading}>
                <Text style={styles.title}>
                  {title}
                </Text>

                {subtitle ? (
                  <Text style={styles.muted}>
                    {subtitle}
                  </Text>
                ) : null}
              </View>
            ) : null}

            {children}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/*
 * Compatibility with any older homepage imports.
 * Seasonal announcement banners are disabled.
 */
export function SeasonRibbon() {
  return null;
}

/* =====================================================
   BUTTONS AND COMMON STATES
===================================================== */

export function Button({
  children,
  onPress,
  disabled,
  secondary = false,
  whatsapp = false,
}: {
  children: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
  whatsapp?: boolean;
}) {
  const palette = usePalette();
  const styles = useUI();

  return (
    <Pressable
      accessibilityRole="button"

      accessibilityState={{
        disabled: Boolean(disabled),
      }}

      disabled={disabled}
      onPress={onPress}

      style={({ pressed }) => [
        styles.button,

        secondary &&
          styles.secondaryButton,

        whatsapp && {
          backgroundColor: '#176747',
        },

        (disabled || pressed) && {
          opacity: 0.55,
        },
      ]}
    >
      <Text
        style={[
          styles.buttonText,

          secondary && {
            color: palette.goldDark,
          },

          whatsapp && {
            color: '#FFFFFF',
          },
        ]}
      >
        {children}
      </Text>
    </Pressable>
  );
}

export function EmptyState({
  title,
  description,
  action,
  onPress,
}: {
  title: string;
  description: string;
  action?: string;
  onPress?: () => void;
}) {
  const palette = usePalette();
  const styles = useUI();

  return (
    <View style={styles.empty}>
      <ShoppingBag
        size={38}
        color={palette.goldDark}
        strokeWidth={1.3}
      />

      <Text
        style={[
          styles.sectionTitle,
          { textAlign: 'center' },
        ]}
      >
        {title}
      </Text>

      <Text
        style={[
          styles.muted,
          { textAlign: 'center' },
        ]}
      >
        {description}
      </Text>

      {action && onPress ? (
        <Button
          onPress={onPress}
          secondary
        >
          {action}
        </Button>
      ) : null}
    </View>
  );
}

export function Loading() {
  const palette = usePalette();
  const styles = useUI();

  return (
    <View style={styles.empty}>
      <ActivityIndicator
        size="large"
        color={palette.goldDark}
      />

      <Text style={styles.muted}>
        Loading Golden Rose...
      </Text>
    </View>
  );
}

/* =====================================================
   PRODUCT PHOTOGRAPH
===================================================== */

export function ProductPhoto({
  product,
  large,
  imageIndex = 0,
}: {
  product: Product;
  large?: boolean;
  imageIndex?: number;
}) {
  const palette = usePalette();
  const styles = useUI();

  const [failed, setFailed] =
    useState<string | null>(null);

  const selected =
    product.images?.[imageIndex];

  const uri = productImageUrl(
    selected?.storagePath,
  );

  return (
    <View
      style={[
        styles.artwork,

        large && {
          aspectRatio: 1,
        },
      ]}
    >
      {uri && failed !== uri ? (
        <Image
          alt={selected?.altText ?? product.name}
          source={{ uri }}
          style={styles.image}
          contentFit="contain"
          cachePolicy="memory-disk"
          transition={150}

          accessibilityLabel={
            selected?.altText ??
            product.name
          }

          onError={() => setFailed(uri)}
        />
      ) : (
        <View style={styles.imageMissing}>
          <Package
            color={palette.goldDark}
            size={30}
            strokeWidth={1.3}
          />

          <Text style={styles.small}>
            Photo unavailable
          </Text>
        </View>
      )}
    </View>
  );
}

/* =====================================================
   PRODUCT CARD
===================================================== */

export function ProductCard({
  product,
  onPress,
  width,
}: {
  product: Product;
  onPress: () => void;
  width?: number;
}) {
  const palette = usePalette();
  const styles = useUI();

  const saved = useShop(state =>
    state.wishlist.some(
      item =>
        item.productId === product.id,
    ),
  );

  const toggle = useShop(
    state => state.toggleWishlist,
  );

  const price = lowestPrice(product);

  return (
    <View
      style={[
        styles.card,
        width !== undefined && { width },
      ]}
    >
      <Pressable
        accessibilityRole="button"

        accessibilityLabel={
          `View ${product.name}`
        }

        onPress={onPress}
      >
        <ProductPhoto product={product} />
      </Pressable>

      <Pressable
        accessibilityRole="button"

        accessibilityLabel={
          saved
            ? 'Remove from wishlist'
            : 'Add to wishlist'
        }

        accessibilityState={{
          selected: saved,
        }}

        onPress={() => toggle(product)}

        style={styles.heart}
      >
        <Heart
          size={21}
          strokeWidth={1.7}

          color={
            saved
              ? palette.danger
              : palette.text
          }

          fill={
            saved
              ? palette.danger
              : 'none'
          }
        />
      </Pressable>

      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        style={styles.cardBody}
      >
        <Text
          style={styles.productBrand}
          numberOfLines={1}
        >
          {product.brand ??
            product.category ??
            'Fragrance'}
        </Text>

        <Text
          style={styles.productName}
          numberOfLines={3}
        >
          {product.name}
        </Text>

        <Text style={styles.price}>
          {price === null
            ? 'Price unavailable'
            : `${
                product.variants.length > 1
                  ? 'From '
                  : ''
              }${formatPrice(price)}`}
        </Text>

        {product.variants.length > 0 ? (
          <Text style={styles.small}>
            {product.variants.length > 1
              ? `${product.variants.length} options`
              : product.variants[0].sizeMl
                ? `${product.variants[0].sizeMl} ml`
                : 'Standard size'}
          </Text>
        ) : null}
      </Pressable>
    </View>
  );
}

/* =====================================================
   RESPONSIVE PRODUCT GRID
===================================================== */

export function ProductGrid({
  products,
  onProduct,
}: {
  products: Product[];
  onProduct: (product: Product) => void;
}) {
  const styles = useUI();

  const {
    width: windowWidth,
    fontScale,
  } = useWindowDimensions();

  const [measurement, setMeasurement] =
    useState({
      width: 0,
      windowWidth: 0,
    });

  const availableWidth =
    measurement.width > 0 &&
    measurement.windowWidth === windowWidth
      ? measurement.width
      : Math.max(
          1,
          Math.min(windowWidth - 36, 1044),
        );

  const minimumWidth =
    144 * Math.max(1, fontScale);

  const gap = 12;

  const columns = Math.max(
    1,

    Math.min(
      4,

      Math.floor(
        (availableWidth + gap) /
          (minimumWidth + gap),
      ),
    ),
  );

  const itemWidth = Math.max(
    1,

    Math.floor(
      (
        availableWidth -
        gap * (columns - 1)
      ) / columns,
    ),
  );

  return (
    <View
      style={styles.grid}

      onLayout={event => {
        const next =
          event.nativeEvent.layout.width;

        if (next > 0) {
          setMeasurement(previous =>
            previous.width === next &&
            previous.windowWidth === windowWidth
              ? previous
              : {
                  width: next,
                  windowWidth,
                },
          );
        }
      }}
    >
      {products.map(product => (
        <ProductCard
          key={product.id}
          product={product}
          width={itemWidth}

          onPress={() =>
            onProduct(product)
          }
        />
      ))}
    </View>
  );
}

/* =====================================================
   SHARED APPLICATION STYLING
===================================================== */

export const ui = StyleSheet.create({
  screen: {
    flex: 1,
    position: 'relative',
    backgroundColor: colors.background,
  },

  transparent: {
    flex: 1,
    backgroundColor: 'transparent',
  },

  scrollContent: {
    paddingBottom: 28,
  },

  container: {
    width: '100%',
    maxWidth: 1080,
    alignSelf: 'center',
    paddingHorizontal: 18,
    paddingTop: 14,
    gap: 16,
  },

  heading: {
    gap: 6,
    paddingVertical: 8,
  },

  title: {
    fontFamily: typography.editorial,
    fontSize: 30,
    color: colors.text,
  },

  sectionTitle: {
    fontFamily: typography.editorial,
    fontSize: 22,
    color: colors.text,
  },

  muted: {
    color: colors.secondary,
    fontSize: 13,
    lineHeight: 21,
  },

  small: {
    color: colors.secondary,
    fontSize: 11,
  },

  price: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.goldDark,
  },

  button: {
    minHeight: 52,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.espresso,
    paddingHorizontal: 18,
    paddingVertical: 13,
    borderRadius: 12,
  },

  buttonText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.white,
    textAlign: 'center',
  },

  secondaryButton: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.goldLight,
  },

  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 210,
    padding: 22,
    gap: 14,
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
  },

  panel: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    borderRadius: 16,
    gap: 14,
  },

  input: {
    minHeight: 52,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: colors.text,
    backgroundColor: colors.surface,
    fontSize: 16,
  },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },

  between: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },

  grid: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    gap: 12,
  },

  card: {
    width: '47%',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 15,
    overflow: 'hidden',
  },

  artwork: {
    aspectRatio: 1,
    backgroundColor: colors.cream,
    overflow: 'hidden',
  },

  image: {
    width: '100%',
    height: '100%',
  },

  imageMissing: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 10,
    gap: 9,
  },

  heart: {
    position: 'absolute',
    right: 6,
    top: 6,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },

  cardBody: {
    gap: 7,
    padding: 12,
    minHeight: 94,
  },

  productBrand: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.goldDark,
  },

  productName: {
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 21,
    color: colors.text,
  },

  error: {
    fontSize: 13,
    color: colors.danger,
    lineHeight: 21,
  },
});

export function useUI() {
  return useThemedStyles(ui);
}
