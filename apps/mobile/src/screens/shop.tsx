import { SHOP_PATH } from '../lib/shopping-routes';

import { useFragranceDiscovery } from '../lib/fragrance-discovery';
import { WhatsAppIcon } from '../components/whatsapp-icon';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';

import {
  useFocusEffect,
  useLocalSearchParams,
  useRouter,
} from 'expo-router';

import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import {
  ArrowLeft,
  Heart,
  Check,
  Minus,
  Plus,
  Search,
  X,
} from 'lucide-react-native';

import {
  Screen,
  Button,
  Loading,
  EmptyState,
  ProductGrid,
  ProductPhoto,
  findPublicProduct,
  getOrderingNumber,
  openWhatsApp,
  MAX_QUANTITY,
  useShop,
  useUI,
} from '../components/commerce';

import {
  loadCatalogue,
  type Product,
} from '../lib/catalogue';

import {
  useCustomerSession,
  normalizeDisplayName,
} from '../lib/customer-auth';

import {
  colors,
  typography,
  formatPrice,
  usePalette,
  useThemedStyles,
} from '../theme/brand';

/* =====================================================
   PRODUCT DETAIL SCREEN
===================================================== */

function ProductDetail({
  product,
  onBack,
}: {
  product: Product;
  onBack: () => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const palette = usePalette();
  const ui = useUI();
  const styles = useThemedStyles(baseStyles);

  const customer = useCustomerSession();

  const catalogue = useQuery({
    queryKey: ['catalogue-home'],
    queryFn: ({ signal }) => loadCatalogue({ signal }),
  });
  const relatedProducts = useMemo(() => (catalogue.data?.items ?? []).filter(item =>
    item.id !== product.id && (
      (product.category && item.category === product.category) ||
      (product.brand && item.brand === product.brand)
    ),
  ), [catalogue.data, product]);
  const { recordView, recommendations } = useFragranceDiscovery(relatedProducts);

  useFocusEffect(useCallback(() => {
    recordView(product);
  }, [product, recordView]));


  const { width, fontScale } =
    useWindowDimensions();

  const tablet =
    width >= 760 && fontScale <= 1.3;

  const [variantId, setVariantId] =
    useState('');

  const [imageIndex, setImageIndex] =
    useState(0);

  const [quantity, setQuantity] =
    useState(1);

  const [guestName, setGuestName] =
    useState('');

  const [showOrderDetails, setShowOrderDetails] =
    useState(false);

  const [busy, setBusy] =
    useState(false);

  const [message, setMessage] =
    useState('');

  const [added, setAdded] =
    useState(false);

  const request =
    useRef<AbortController | null>(null);

  const focused = useRef(false);

  const addToBag = useShop(
    state => state.addToBag,
  );

  const toggleWishlist = useShop(
    state => state.toggleWishlist,
  );

  const saved = useShop(state =>
    state.wishlist.some(
      item => item.productId === product.id,
    ),
  );

  const selected =
    product.variants.find(
      item => item.id === variantId,
    ) ??
    (
      product.variants.length === 1
        ? product.variants[0]
        : undefined
    );

  const totalMinor = selected
    ? selected.priceMinor * quantity
    : null;

  const validTotal =
    totalMinor !== null &&
    Number.isSafeInteger(totalMinor) &&
    totalMinor >= 0 &&
    selected?.currency === 'NGN';

  const customerName = normalizeDisplayName(
    customer.displayName || guestName,
  );

  useFocusEffect(
    useCallback(() => {
      focused.current = true;

      return () => {
        focused.current = false;
        request.current?.abort();
      };
    }, []),
  );

  function add() {
    if (!selected || !validTotal) return;

    const success = addToBag(
      product,
      selected.id,
      quantity,
    );

    setAdded(success);

    setMessage(
      success
        ? 'Added to your shopping bag.'
        : 'The bag quantity limit has been reached or this option is unavailable.',
    );
  }

  async function orderNow() {
    if (
      request.current ||
      !selected ||
      !validTotal
    ) {
      return;
    }

    setAdded(false);
    setMessage('');

    if (!customer.ready) {
      setMessage(
        'Your customer session is loading. Please try again.',
      );
      return;
    }

    if (customerName.length < 2) {
      setShowOrderDetails(true);
      setMessage(
        'Enter your name to continue with this order.',
      );
      return;
    }

    const controller = new AbortController();

    request.current = controller;

    const timeout = setTimeout(
      () => controller.abort(),
      30_000,
    );

    setBusy(true);

    try {
      const latest =
        await findPublicProduct(
          {
            productId: product.id,
            name: product.name,
          },
          controller.signal,
        );

      queryClient.setQueryData(
        [
          'public-product',
          product.id,
          product.name,
        ],
        latest,
      );

      const variant = latest?.variants.find(
        item => item.id === selected.id,
      );

      if (!latest || !variant) {
        throw new Error(
          'This fragrance option is no longer available.',
        );
      }

      if (
        variant.currency !== 'NGN' ||
        !Number.isSafeInteger(variant.priceMinor) ||
        variant.priceMinor < 0
      ) {
        throw new Error(
          'The product price is unavailable.',
        );
      }

      if (
        variant.priceMinor !== selected.priceMinor
      ) {
        throw new Error(
          'The price has changed. Review the updated price and try again.',
        );
      }

      const verifiedTotal =
        variant.priceMinor * quantity;

      if (
        !Number.isSafeInteger(verifiedTotal) ||
        verifiedTotal < 0
      ) {
        throw new Error(
          'Unable to verify the order total.',
        );
      }

      const number =
        await getOrderingNumber(
          controller.signal,
        );

      if (
        controller.signal.aborted ||
        !focused.current
      ) {
        return;
      }

      const orderMessage = [
        'Hello Golden Rose Perfume.',
        'I would like to order this fragrance:',
        `Customer: ${customerName}`,
        `Product: ${latest.name}`,
        variant.sizeMl
          ? `Size: ${variant.sizeMl} ml`
          : 'Size: Standard',
        variant.sku
          ? `SKU: ${variant.sku}`
          : '',
        `Quantity: ${quantity}`,
        `Unit price: ${formatPrice(variant.priceMinor)}`,
        `Estimated total: ${formatPrice(verifiedTotal)}`,
        'Please confirm availability, delivery and payment details.',
      ]
        .filter(Boolean)
        .join('\n');

      await openWhatsApp(
        number,
        orderMessage,
      );
    } catch (issue) {
      if (focused.current) {
        setMessage(
          controller.signal.aborted
            ? 'The request timed out. Please try again.'
            : issue instanceof Error
              ? issue.message
              : 'Unable to prepare the order.',
        );
      }
    } finally {
      clearTimeout(timeout);
      request.current = null;
      setBusy(false);
    }
  }

  const imageCount =
    product.images?.length ?? 0;

  const currentImageIndex =
    Math.min(
      imageIndex,
      Math.max(0, imageCount - 1),
    );

  return (
    <Screen>
      <View style={ui.between}>
        <Pressable
          accessibilityRole="button"
          onPress={onBack}
          style={styles.back}
        >
          <ArrowLeft
            size={21}
            color={palette.text}
          />

          <Text style={styles.link}>
            Collection
          </Text>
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
          onPress={() =>
            toggleWishlist(product)
          }
          style={styles.iconButton}
        >
          <Heart
            size={23}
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
      </View>

      <View
        style={[
          styles.detailLayout,
          tablet && styles.tabletLayout,
        ]}
      >
        <View
          style={[
            styles.gallery,
            tablet && styles.tabletColumn,
          ]}
        >
          <View style={styles.mainPhoto}>
            <ProductPhoto
              product={product}
              large
              imageIndex={currentImageIndex}
            />
          </View>

          {imageCount > 1 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={
                styles.thumbnails
              }
            >
              {product.images?.map(
                (image, index) => (
                  <Pressable
                    key={
                      `${image.storagePath}-${index}`
                    }
                    accessibilityRole="button"
                    accessibilityLabel={
                      `View photograph ${index + 1}`
                    }
                    accessibilityState={{
                      selected:
                        index === currentImageIndex,
                    }}
                    onPress={() =>
                      setImageIndex(index)
                    }
                    style={[
                      styles.thumbnail,
                      index === currentImageIndex &&
                        styles.selectedThumbnail,
                    ]}
                  >
                    <ProductPhoto
                      product={product}
                      imageIndex={index}
                    />
                  </Pressable>
                ),
              )}
            </ScrollView>
          ) : null}
        </View>

        <View
          style={[
            styles.detailInfo,
            tablet && styles.tabletColumn,
          ]}
        >
          <View style={{ gap: 8 }}>
            {product.brand ? (
              <Text style={styles.eyebrow}>
                {product.brand}
              </Text>
            ) : null}

            <Text
              accessibilityRole="header"
              style={styles.productTitle}
            >
              {product.name}
            </Text>

            {product.category ? (
              <Text style={ui.muted}>
                {product.category}
              </Text>
            ) : null}

            {selected ? (
              <Text style={styles.detailPrice}>
                {formatPrice(
                  selected.priceMinor,
                  selected.currency,
                )}
              </Text>
            ) : null}
          </View>

          <View style={ui.panel}>
            <Text style={styles.label}>
              Select size
            </Text>

            {product.variants.map(variant => {
              const active =
                selected?.id === variant.id;

              return (
                <Pressable
                  key={variant.id}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityState={{
                    selected: active,
                    disabled: busy,
                  }}
                  onPress={() => {
                    setVariantId(variant.id);
                    setMessage('');
                    setAdded(false);
                  }}
                  style={[
                    styles.variant,
                    active && styles.selectedVariant,
                  ]}
                >
                  <Text style={styles.variantName}>
                    {variant.sizeMl
                      ? `${variant.sizeMl} ml`
                      : 'Standard size'}
                  </Text>

                  <Text style={ui.price}>
                    {formatPrice(
                      variant.priceMinor,
                      variant.currency,
                    )}
                  </Text>

                  {active ? (
                    <Check
                      size={17}
                      color={palette.goldDark}
                    />
                  ) : null}
                </Pressable>
              );
            })}

            {!product.variants.length ? (
              <Text style={ui.muted}>
                No purchasable options are available.
              </Text>
            ) : null}

            <View style={styles.quantityRow}>
              <Text style={styles.label}>
                Quantity
              </Text>

              <View style={styles.quantity}>
                <Pressable
                  disabled={busy || quantity <= 1}
                  accessibilityRole="button"
                  accessibilityLabel="Decrease quantity"
                  style={styles.iconButton}
                  onPress={() => {
                    setQuantity(value =>
                      Math.max(1, value - 1),
                    );
                    setAdded(false);
                    setMessage('');
                  }}
                >
                  <Minus
                    size={18}
                    color={palette.text}
                  />
                </Pressable>

                <Text style={styles.quantityValue}>
                  {quantity}
                </Text>

                <Pressable
                  disabled={
                    busy ||
                    quantity >= MAX_QUANTITY
                  }
                  accessibilityRole="button"
                  accessibilityLabel="Increase quantity"
                  style={styles.iconButton}
                  onPress={() => {
                    setQuantity(value =>
                      Math.min(
                        MAX_QUANTITY,
                        value + 1,
                      ),
                    );
                    setAdded(false);
                    setMessage('');
                  }}
                >
                  <Plus
                    size={18}
                    color={palette.text}
                  />
                </Pressable>
              </View>
            </View>

            {validTotal && totalMinor !== null ? (
              <View style={ui.between}>
                <Text style={ui.muted}>
                  Product total
                </Text>

                <Text style={ui.price}>
                  {formatPrice(totalMinor)}
                </Text>
              </View>
            ) : null}
          </View>

          {showOrderDetails &&
          !customer.displayName ? (
            <View style={ui.panel}>
              <Text style={styles.label}>
                Name for your order
              </Text>

              <TextInput
                style={ui.input}
                value={guestName}
                onChangeText={setGuestName}
                editable={!busy}
                autoComplete="name"
                autoCapitalize="words"
                maxLength={80}
                accessibilityLabel="Name for your order"
                placeholder="Your name"
                placeholderTextColor={palette.muted}
              />

              {!customer.user ? (
                <Button
                  secondary
                  disabled={busy}
                  onPress={() =>
                    router.navigate({
                      pathname: '/auth',
                      params: {
                        returnTo: '/shop',
                        product: product.id,
                        name: product.name,
                      },
                    })
                  }
                >
                  Sign in instead
                </Button>
              ) : null}
            </View>
          ) : null}

          <Pressable
            accessibilityRole="button"
            accessibilityState={{
              disabled: busy || !validTotal,
            }}
            disabled={busy || !validTotal}
            onPress={() => {
              void orderNow();
            }}
            style={({ pressed }) => [
              styles.whatsappButton,
              (busy || !validTotal || pressed) &&
                { opacity: 0.55 },
            ]}
          >
            <WhatsAppIcon size={23} />

            <Text style={styles.whatsappText}>
              {busy
                ? 'Preparing your order...'
                : 'Order on WhatsApp'}
            </Text>
          </Pressable>

          <Button
            secondary
            disabled={busy || !validTotal}
            onPress={add}
          >
            Add to bag
          </Button>

          {message ? (
            <Text
              accessibilityLiveRegion="polite"
              style={
                added
                  ? styles.success
                  : ui.error
              }
            >
              {message}
            </Text>
          ) : null}

          {added ? (
            <Button
              secondary
              onPress={() =>
                router.navigate('/bag')
              }
            >
              View shopping bag
            </Button>
          ) : null}

          {product.description ? (
            <View style={ui.panel}>
              <Text style={ui.sectionTitle}>
                About this fragrance
              </Text>

              <Text style={ui.muted}>
                {product.description}
              </Text>
            </View>
          ) : null}

          {recommendations.length ? (
            <View style={ui.panel}>
              <Text style={ui.sectionTitle}>Similar fragrances</Text>
              {recommendations.slice(0, 3).map(({ product: related }) => (
                <Button key={related.id} secondary onPress={() => router.push({
                  pathname: '/shop/[product]',
                  params: { product: related.id, name: related.name },
                })}>{related.name}</Button>
              ))}
            </View>
          ) : null}

          {selected?.sku ? (
            <Text style={ui.small}>
              SKU: {selected.sku}
            </Text>
          ) : null}

          <Text style={ui.small}>
            Your name and selected product details
            will be included in the WhatsApp order
            request. Golden Rose will confirm
            availability, delivery and payment.
          </Text>
        </View>
      </View>
    </Screen>
  );
}

/* =====================================================
   SHOP CATALOGUE AND PRODUCT ROUTING
===================================================== */

export default function ShopScreen() {
  const router = useRouter();
  const customer = useCustomerSession();
  const palette = usePalette();
  const ui = useUI();

  const styles =
    useThemedStyles(baseStyles);

  const params = useLocalSearchParams<{
    product?: string;
    name?: string;
    category?: string;
  }>();

  const productId =
    typeof params.product === 'string'
      ? params.product
      : '';

  const productName =
    typeof params.name === 'string'
      ? params.name
      : '';

  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const category = typeof params.category === 'string' ? params.category : '';

  useEffect(() => {
    const timeout = setTimeout(
      () => setQuery(search.trim().slice(0, 120)),
      300,
    );

    return () => clearTimeout(timeout);
  }, [search]);

  const searchTerm = query || category;

  const allCategories = useQuery({
    queryKey: ['catalogue-home'],
    queryFn: ({ signal }) =>
      loadCatalogue({ signal }),
  });

  const catalogue = useInfiniteQuery({
    queryKey: ['customer-shop', searchTerm],
    initialPageParam: 0,

    queryFn: ({ pageParam, signal }) =>
      loadCatalogue({
        search: searchTerm,
        offset: pageParam,
        signal,
      }),

    getNextPageParam: page =>
      page.nextOffset,
  });

  const detail = useQuery({
    queryKey: [
      'public-product',
      productId,
      productName,
    ],

    queryFn: ({ signal }) =>
      findPublicProduct(
        {
          productId,
          name: productName,
        },
        signal,
      ),

    enabled: Boolean(productId),

    staleTime: 30_000,
  });

  const products = useMemo(() => {
    const unique = new Map<string, Product>();

    for (
      const page of
        catalogue.data?.pages ?? []
    ) {
      for (const product of page.items) {
        unique.set(product.id, product);
      }
    }

    const items = Array.from(unique.values());

    return category
      ? items.filter(
          product => product.category === category,
        )
      : items;
  }, [catalogue.data, category]);

  const categories =
    allCategories.data?.categories ?? [];

  function closeDetail() {
    if (router.canGoBack()) router.back();
    else router.replace(SHOP_PATH);
  }

  function openProduct(product: Product) {
    router.push({ pathname: '/shop/[product]', params: {
      product: product.id,
      name: product.name,
    } });
  }

  function clearFilters() {
    setSearch('');
    setQuery('');

    router.setParams({
      category: '',
      product: '',
      name: '',
    });
  }

  /*
   * A product request is handled exclusively
   * by the product detail screen.
   */

  if (productId) {
    if (detail.isPending) {
      return (
        <Screen title="Fragrance">
          <Loading />
        </Screen>
      );
    }

    if (detail.isError) {
      return (
        <Screen title="Fragrance">
          <EmptyState
            title="Unable to load fragrance"
            description="Check your connection and try again."
            action="Retry"
            onPress={() => {
              void detail.refetch();
            }}
          />

          <Button
            secondary
            onPress={closeDetail}
          >
            Return to shop
          </Button>
        </Screen>
      );
    }

    if (!detail.data) {
      return (
        <Screen title="Fragrance">
          <EmptyState
            title="Product unavailable"
            description="This fragrance is no longer available."
            action="Return to shop"
            onPress={closeDetail}
          />
        </Screen>
      );
    }

    return (
      <ProductDetail
        key={detail.data.id + ':' + (customer.user?.id ?? 'guest')}
        product={detail.data}
        onBack={closeDetail}
      />
    );
  }

  return (
    <Screen
      title="Shop"
      subtitle="Explore the fragrance collection"
      refreshing={
        catalogue.isRefetching &&
        !catalogue.isFetchingNextPage
      }
      onRefresh={() => {
        void catalogue.refetch();
        void allCategories.refetch();
      }}
    >
      <View style={styles.search}>
        <Search
          size={21}
          color={palette.secondary}
        />

        <TextInput
          value={search}
          onChangeText={setSearch}
          style={styles.searchInput}
          maxLength={120}
          placeholder="Search perfumes, brands..."
          placeholderTextColor={palette.muted}
          accessibilityLabel="Search fragrances"
          autoCorrect={false}
          returnKeyType="search"
        />

        {search ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            onPress={() => setSearch('')}
            style={styles.iconButton}
          >
            <X size={19} color={palette.secondary} />
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.categories}
      >
        {['', ...categories].map(item => (
          <Pressable
            key={item || 'all'}
            accessibilityRole="button"
            accessibilityState={{
              selected: item === category,
            }}
            onPress={() => {

              router.setParams({
                category: item,
              });
            }}
            style={[
              styles.chip,
              item === category &&
                styles.selectedChip,
            ]}
          >
            <Text
              style={[
                styles.chipText,
                item === category && {
                  color: palette.white,
                },
              ]}
            >
              {item || 'All fragrances'}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

      {catalogue.isPending ? (
        <Loading />
      ) : catalogue.isError &&
        !catalogue.data ? (
        <EmptyState
          title="Collection unavailable"
          description="Unable to load the catalogue."
          action="Try again"
          onPress={() => {
            void catalogue.refetch();
          }}
        />
      ) : products.length ? (
        <>
          <Text style={ui.small}>
            {products.length} fragrances loaded
          </Text>

          <ProductGrid
            products={products}
            onProduct={openProduct}
          />
        </>
      ) : (
        <EmptyState
          title={
            query || category
              ? 'No matching fragrances loaded'
              : 'No products available yet'
          }
          description={
            catalogue.hasNextPage
              ? 'Load more products to continue browsing.'
              : 'Try another search or refresh the collection.'
          }
          action={
            query || category
              ? 'Clear filters'
              : 'Refresh collection'
          }
          onPress={
            query || category
              ? clearFilters
              : () => {
                  void catalogue.refetch();
                }
          }
        />
      )}

      {catalogue.isRefetchError &&
      !catalogue.isFetchNextPageError ? (
        <Text style={ui.error}>
          Unable to refresh the collection.
          Previously loaded products are shown.
        </Text>
      ) : null}

      {catalogue.hasNextPage ? (
        <Button
          secondary
          disabled={catalogue.isFetchingNextPage}
          onPress={() => {
            void catalogue.fetchNextPage();
          }}
        >
          {catalogue.isFetchingNextPage
            ? 'Loading...'
            : catalogue.isFetchNextPageError
              ? 'Retry loading more'
              : 'Load more fragrances'}
        </Button>
      ) : null}
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 13,
  },

  searchInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 52,
    fontSize: 16,
    color: colors.text,
  },

  categories: {
    gap: 8,
    paddingVertical: 2,
  },

  chip: {
    minHeight: 44,
    paddingHorizontal: 15,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 24,
    backgroundColor: colors.surface,
  },

  selectedChip: {
    backgroundColor: colors.espresso,
    borderColor: colors.espresso,
  },

  chipText: {
    color: colors.text,
    fontSize: 13,
  },

  back: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },

  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },

  link: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.goldDark,
  },

  detailLayout: {
    gap: 20,
  },

  tabletLayout: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 26,
  },

  tabletColumn: {
    flex: 1,
    flexBasis: 0,
    minWidth: 0,
    width: undefined,
  },

  gallery: {
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    gap: 12,
  },

  mainPhoto: {
    borderRadius: 17,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
  },

  thumbnails: {
    gap: 8,
  },

  thumbnail: {
    width: 64,
    padding: 3,
    borderWidth: 1,
    borderRadius: 10,
    borderColor: colors.border,
    overflow: 'hidden',
  },

  selectedThumbnail: {
    borderColor: colors.goldDark,
    borderWidth: 2,
  },

  detailInfo: {
    width: '100%',
    minWidth: 0,
    gap: 15,
  },

  eyebrow: {
    textTransform: 'uppercase',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.6,
    color: colors.goldDark,
  },

  productTitle: {
    fontFamily: typography.editorial,
    fontSize: 29,
    color: colors.text,
  },

  detailPrice: {
    fontSize: 25,
    fontWeight: '700',
    color: colors.goldDark,
  },

  label: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },

  variant: {
    minHeight: 50,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
  },

  selectedVariant: {
    borderColor: colors.goldDark,
    backgroundColor: colors.cream,
  },

  variantName: {
    flex: 1,
    minWidth: 65,
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },

  quantityRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },

  quantity: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
  },

  quantityValue: {
    minWidth: 28,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },

  whatsappButton: {
    minHeight: 54,
    backgroundColor: '#176747',
    borderRadius: 12,
    paddingHorizontal: 15,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },

  whatsappText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    flexShrink: 1,
    textAlign: 'center',
  },

  success: {
    color: colors.success,
    fontSize: 14,
    textAlign: 'center',
  },
});
