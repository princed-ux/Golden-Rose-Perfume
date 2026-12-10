
import { SHOP_PATH } from '../lib/shopping-routes';

import {
  useFragranceDiscovery,
} from '../lib/fragrance-discovery';

import {
  WhatsAppIcon,
} from '../components/whatsapp-icon';

import {
  showMobileToast,
} from '../components/mobile-toast';

import {
  useCallback,
  useEffect,
  useMemo,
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
} from '@tanstack/react-query';

import {
  ArrowLeft,
  Heart,
  Check,
  Minus,
  Plus,
  Search,
  X,
  ShoppingBag,
} from 'lucide-react-native';

import {
  Screen,
  Button,
  Loading,
  EmptyState,
  ProductGrid,
  ProductPhoto,
  findPublicProduct,
  MAX_QUANTITY,
  MAX_BAG_LINES,
  useShop,
  useUI,
} from '../components/commerce';

import {
  loadCatalogue,
  getStockQuantity,
  maximumOrderQuantity,
  remainingOrderQuantity,
  stockStatusLabel,
  type Product,
} from '../lib/catalogue';

import {
  useCustomerSession,
} from '../lib/customer-auth';

import {
  colors,
  typography,
  formatPrice,
  usePalette,
  useThemedStyles,
} from '../theme/brand';

/* =====================================================
   GOLDEN ROSE PERFUME

   CUSTOMER SHOP AND PRODUCT DETAIL

   Features:
   - Live catalogue
   - Search and categories
   - Product image gallery
   - Fragrance recommendations
   - Wishlist management
   - Actual inventory limits
   - Shared shopping bag
   - Immediate quantity changes
   - Global toast notifications
   - Recorded WhatsApp checkout
   - Phone and tablet layouts
===================================================== */

/* =====================================================
   PRODUCT DETAIL SCREEN
===================================================== */

function ProductDetail({
  product,
  onBack,
  checkingStock,
  customerReady,
  onRefresh,
}: {
  product: Product;
  onBack: () => void;
  checkingStock: boolean;
  customerReady: boolean;
  onRefresh: () => void;
}) {
  const router = useRouter();

  const palette = usePalette();

  const ui = useUI();

  const styles =
    useThemedStyles(baseStyles);

  /* ===================================================
     FRAGRANCE DISCOVERY AND RECOMMENDATIONS
  =================================================== */

  const catalogue = useQuery({
    queryKey: ['catalogue-home'],

    queryFn: ({ signal }) =>
      loadCatalogue({ signal }),
  });

  const relatedProducts = useMemo(
    () =>
      (
        catalogue.data?.items ?? []
      ).filter(item =>
        item.id !== product.id &&
        (
          (
            product.category &&
            item.category === product.category
          ) ||
          (
            product.brand &&
            item.brand === product.brand
          )
        ),
      ),

    [
      catalogue.data,
      product,
    ],
  );

  const {
    recordView,
    recommendations,
  } = useFragranceDiscovery(
    relatedProducts,
  );

  useFocusEffect(
    useCallback(() => {
      recordView(product);
    }, [
      product,
      recordView,
    ]),
  );

  /* ===================================================
     RESPONSIVE PRODUCT DETAIL
  =================================================== */

  const {
    width,
    fontScale,
  } = useWindowDimensions();

  const tablet =
    width >= 760 &&
    fontScale <= 1.3;

  /* ===================================================
     PRODUCT SELECTION
  =================================================== */

  const [
    variantId,
    setVariantId,
  ] = useState('');

  const [
    imageIndex,
    setImageIndex,
  ] = useState(0);

  const [
    quantity,
    setQuantity,
  ] = useState(1);

  const [
    message,
    setMessage,
  ] = useState('');

  const [
    added,
    setAdded,
  ] = useState(false);

  /* ===================================================
     SHARED SHOPPING BAG AND WISHLIST
  =================================================== */

  const bag = useShop(
    state => state.bag,
  );

  const addToBag = useShop(
    state => state.addToBag,
  );

  const toggleWishlist = useShop(
    state => state.toggleWishlist,
  );

  const saved = useShop(state =>
    state.wishlist.some(
      item =>
        item.productId === product.id,
    ),
  );

  /* ===================================================
     SELECTED PRODUCT VARIANT
  =================================================== */

  const selected =
    product.variants.find(
      item => item.id === variantId,
    ) ??
    (
      product.variants.length === 1

        ? product.variants[0]

        : undefined
    );

  /* ===================================================
     CURRENT INVENTORY AND EXISTING BAG QUANTITIES

     Example:

       Available stock: 10
       Already in bag: 3
       Additional quantity allowed: 7

     A customer cannot bypass the stock limit
     by repeatedly pressing Add to bag.
  =================================================== */

  const existingQuantity =
    selected

      ? bag.reduce(
          (total, line) =>
            line.variantId === selected.id

              ? total + line.quantity

              : total,

          0,
        )

      : 0;

  const stock =
    getStockQuantity(selected);

  const orderLimit =
    maximumOrderQuantity(
      selected,
      MAX_QUANTITY,
    );

  const remaining =
    remainingOrderQuantity(
      selected,
      existingQuantity,
      MAX_QUANTITY,
    );

  const bagCapacityReached =
    existingQuantity === 0 &&
    bag.length >= MAX_BAG_LINES;

  const maximumAdditionalQuantity =
    bagCapacityReached

      ? 0

      : remaining;

  /* ===================================================
     SELECTED PRODUCT TOTAL
  =================================================== */

  const totalMinor =
    selected

      ? selected.priceMinor * quantity

      : null;

  const validTotal =
    totalMinor !== null &&
    Number.isSafeInteger(totalMinor) &&
    totalMinor >= 0 &&
    Number.isSafeInteger(quantity) &&
    quantity >= 1 &&
    selected?.currency === 'NGN';

  const purchaseReady =
    customerReady &&
    !checkingStock &&
    Boolean(selected) &&
    validTotal &&
    quantity <= maximumAdditionalQuantity;

  /* ===================================================
     PRODUCT AVAILABILITY DESCRIPTION
  =================================================== */

  function purchaseIssue(): string {
    if (!customerReady) {
      return 'Your shopping session is loading.';
    }

    if (checkingStock) {
      return 'Checking current availability.';
    }

    if (!selected) {
      return 'Select a fragrance size first.';
    }

    if (!validTotal) {
      return 'The selected product price or quantity is invalid.';
    }

    if (stock === null) {
      return 'Current stock could not be confirmed. Refresh the product.';
    }

    if (stock === 0) {
      return 'This fragrance is currently out of stock.';
    }

    if (bagCapacityReached) {
      return 'Your shopping bag has reached its product limit.';
    }

    if (existingQuantity >= orderLimit) {
      return 'The maximum available quantity is already in your bag.';
    }

    if (quantity > maximumAdditionalQuantity) {
      return (
        `You can add only ${maximumAdditionalQuantity} more ` +

        (
          maximumAdditionalQuantity === 1
            ? 'bottle.'
            : 'bottles.'
        )
      );
    }

    return '';
  }

  const availabilityIssue =
    purchaseReady

      ? ''

      : purchaseIssue();

  /* ===================================================
     NOTIFICATION HELPERS
  =================================================== */

  function clearFeedback() {
    setMessage('');
    setAdded(false);
  }

  function reportError(text: string) {
    setAdded(false);

    setMessage(text);

    showMobileToast({
      kind: 'error',

      title: 'Unable to add fragrance',

      message: text,
    });
  }

  function reportSuccess(text: string) {
    setAdded(true);

    setMessage(text);

    showMobileToast({
      kind: 'success',

      title: 'Added to your bag',

      message: text,
    });
  }

  /* ===================================================
     WISHLIST ACTION WITH CONFIRMED STATE
  =================================================== */

  function changeWishlist() {
    if (!customerReady) {
      showMobileToast({
        kind: 'info',

        title: 'Please wait',

        message:
          'Your saved fragrances are still loading.',
      });

      return;
    }

    const previouslySaved =
      useShop.getState().wishlist.some(
        item =>
          item.productId === product.id,
      );

    toggleWishlist(product);

    const currentlySaved =
      useShop.getState().wishlist.some(
        item =>
          item.productId === product.id,
      );

    if (
      currentlySaved === previouslySaved
    ) {
      showMobileToast({
        kind: 'error',

        title: 'Wishlist not updated',

        message:
          'Your saved fragrances could not be updated. Try again.',
      });

      return;
    }

    showMobileToast({
      kind: 'success',

      title:
        currentlySaved

          ? 'Saved to wishlist'

          : 'Removed from wishlist',

      message:
        currentlySaved

          ? `${product.name} has been saved.`

          : `${product.name} has been removed from your wishlist.`,
    });
  }

  /* ===================================================
     SELECT PRODUCT SIZE
  =================================================== */

  function selectVariant(id: string) {
    setVariantId(id);

    setQuantity(1);

    clearFeedback();
  }

  /* ===================================================
     IMMEDIATE QUANTITY CHANGES

     Quantity changes do not trigger network
     requests.

     The selector uses the most recent verified
     catalogue stock and existing bag quantity.
  =================================================== */

  function decreaseQuantity() {
    setQuantity(value =>
      Math.max(1, value - 1),
    );

    clearFeedback();
  }

  function increaseQuantity() {
    if (
      !customerReady ||
      checkingStock ||
      quantity >= maximumAdditionalQuantity
    ) {
      return;
    }

    setQuantity(value =>
      Math.min(
        maximumAdditionalQuantity,
        value + 1,
      ),
    );

    clearFeedback();
  }

  /* ===================================================
     ADD PRODUCT TO THE SHOPPING BAG

     Re-read the actual shopping state before
     changing it.

     This prevents repeated rapid presses from
     using an outdated rendered bag quantity.
  =================================================== */

  function add(
    continueToCheckout = false,
  ): boolean {
    clearFeedback();

    if (
      !selected ||
      !validTotal ||
      !customerReady ||
      checkingStock
    ) {
      reportError(
        purchaseIssue() ||
          'Select an available product option.',
      );

      return false;
    }

    const currentBag =
      useShop.getState().bag;

    const currentQuantity =
      currentBag.reduce(
        (total, line) =>
          line.variantId === selected.id

            ? total + line.quantity

            : total,

        0,
      );

    const currentMaximum =
      remainingOrderQuantity(
        selected,

        currentQuantity,

        MAX_QUANTITY,
      );

    if (
      currentQuantity === 0 &&
      currentBag.length >= MAX_BAG_LINES
    ) {
      reportError(
        'Your shopping bag has reached its product limit.',
      );

      return false;
    }

    if (
      quantity < 1 ||
      !Number.isSafeInteger(quantity) ||
      quantity > currentMaximum
    ) {
      reportError(
        currentMaximum === 0

          ? 'The maximum available quantity is already in your bag, or this product is unavailable.'

          : `You can add only ${currentMaximum} more bottle(s).`,
      );

      return false;
    }

    const success =
      addToBag(
        product,

        selected.id,

        quantity,
      );

    if (!success) {
      reportError(
        'Your shopping bag could not be updated. Check the available quantity and try again.',
      );

      return false;
    }

    const updatedQuantity =
      useShop.getState().bag.reduce(
        (total, line) =>
          line.variantId === selected.id

            ? total + line.quantity

            : total,

        0,
      );

    /*
     * Confirm that the shared shopping store
     * accepted the expected quantity.
     */

    if (
      updatedQuantity !==
      currentQuantity + quantity
    ) {
      reportError(
        'Your shopping bag changed unexpectedly. Open your bag to review the selected quantities.',
      );

      return false;
    }

    const addedQuantity =
      quantity;

    reportSuccess(
      `${addedQuantity} × ${product.name} added to your shopping bag.`,
    );

    /*
     * Keep subsequent quantity selection within
     * the remaining available allowance.
     */

    const nextRemaining =
      remainingOrderQuantity(
        selected,

        updatedQuantity,

        MAX_QUANTITY,
      );

    setQuantity(value =>
      Math.max(
        1,

        Math.min(
          value,
          nextRemaining,
        ),
      ),
    );

    /*
     * Every WhatsApp purchase now passes through
     * the shopping bag and saved enquiry workflow.
     *
     * Do not construct an independent WhatsApp
     * message from the product detail page.
     */

    if (continueToCheckout) {
      router.navigate('/bag');
    }

    return true;
  }

  /* ===================================================
     OPEN EXISTING SHOPPING BAG
  =================================================== */

  function openBag() {
    router.navigate('/bag');
  }

  /* ===================================================
     PRODUCT GALLERY
  =================================================== */

  const imageCount =
    product.images?.length ?? 0;

  const currentImageIndex =
    Math.min(
      imageIndex,

      Math.max(
        0,
        imageCount - 1,
      ),
    );

  return (
    <Screen
      refreshing={checkingStock}
      onRefresh={onRefresh}
    >

      {/* =============================================
          PRODUCT NAVIGATION
      ============================================= */}

      <View style={ui.between}>
        <Pressable
          accessibilityRole="button"

          accessibilityLabel="Return to collection"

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
            disabled: !customerReady,
          }}

          disabled={!customerReady}

          onPress={changeWishlist}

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

      {/* =============================================
          RESPONSIVE PRODUCT LAYOUT
      ============================================= */}

      <View
        style={[
          styles.detailLayout,

          tablet &&
            styles.tabletLayout,
        ]}
      >

        {/* PRODUCT IMAGE GALLERY */}

        <View
          style={[
            styles.gallery,

            tablet &&
              styles.tabletColumn,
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

              showsHorizontalScrollIndicator={
                false
              }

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

        {/* PRODUCT INFORMATION AND PURCHASE CONTROLS */}

        <View
          style={[
            styles.detailInfo,

            tablet &&
              styles.tabletColumn,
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

            {selected ? (
              <View style={styles.stockRow}>
                <View
                  style={[
                    styles.stockDot,
                    {
                      backgroundColor:
                        checkingStock

                          ? palette.goldDark

                          : stock === null ||
                            stock === 0

                            ? palette.danger

                            : palette.success,
                    },
                  ]}
                />

                <Text
                  style={[
                    styles.stockText,
                    {
                      color:
                        checkingStock

                          ? palette.secondary

                          : stock === null ||
                            stock === 0

                            ? palette.danger

                            : palette.success,
                    },
                  ]}
                >
                  {checkingStock

                    ? 'Checking current availability...'

                    : stockStatusLabel(
                        selected,
                      )}
                </Text>
              </View>
            ) : null}
          </View>

          {/* =========================================
              VARIANT AND QUANTITY SELECTION
          ========================================= */}

          <View style={ui.panel}>
            <Text style={styles.label}>
              Select size
            </Text>

            {product.variants.map(variant => {
              const active =
                selected?.id === variant.id;

              const variantStock =
                getStockQuantity(variant);

              return (
                <Pressable
                  key={variant.id}

                  accessibilityRole="button"

                  accessibilityLabel={
                    (
                      variant.sizeMl

                        ? `${variant.sizeMl} ml`

                        : 'Standard size'
                    ) +

                    ', ' +

                    stockStatusLabel(variant)
                  }

                  accessibilityState={{
                    selected: active,
                  }}

                  onPress={() =>
                    selectVariant(
                      variant.id,
                    )
                  }

                  style={[
                    styles.variant,

                    active &&
                      styles.selectedVariant,
                  ]}
                >
                  <View style={styles.variantInfo}>
                    <Text style={styles.variantName}>
                      {variant.sizeMl

                        ? `${variant.sizeMl} ml`

                        : 'Standard size'}
                    </Text>

                    <Text
                      style={[
                        styles.variantStock,
                        {
                          color:
                            variantStock === null ||
                            variantStock === 0

                              ? palette.danger

                              : palette.secondary,
                        },
                      ]}
                    >
                      {checkingStock

                        ? 'Checking stock...'

                        : stockStatusLabel(
                            variant,
                          )}
                    </Text>
                  </View>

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

            {/* QUANTITY SELECTOR */}

            <View style={styles.quantityRow}>
              <Text style={styles.label}>
                Quantity
              </Text>

              <View style={styles.quantity}>
                <Pressable
                  disabled={quantity <= 1}

                  accessibilityRole="button"

                  accessibilityLabel="Decrease quantity"

                  accessibilityState={{
                    disabled:
                      quantity <= 1,
                  }}

                  style={[
                    styles.iconButton,

                    quantity <= 1 &&
                      styles.disabledControl,
                  ]}

                  onPress={
                    decreaseQuantity
                  }
                >
                  <Minus
                    size={18}
                    color={palette.text}
                  />
                </Pressable>

                <Text
                  accessibilityLabel={
                    `Selected quantity ${quantity}`
                  }

                  style={
                    styles.quantityValue
                  }
                >
                  {quantity}
                </Text>

                <Pressable
                  disabled={
                    !customerReady ||
                    checkingStock ||
                    quantity >= maximumAdditionalQuantity
                  }

                  accessibilityRole="button"

                  accessibilityLabel="Increase quantity"

                  accessibilityState={{
                    disabled:
                      !customerReady ||
                      checkingStock ||
                      quantity >= maximumAdditionalQuantity,
                  }}

                  style={[
                    styles.iconButton,

                    (
                      !customerReady ||
                      checkingStock ||
                      quantity >= maximumAdditionalQuantity
                    ) &&
                      styles.disabledControl,
                  ]}

                  onPress={
                    increaseQuantity
                  }
                >
                  <Plus
                    size={18}
                    color={palette.text}
                  />
                </Pressable>
              </View>
            </View>

            {selected &&
              existingQuantity > 0 ? (
                <View style={styles.existingBagRow}>
                  <ShoppingBag
                    size={16}
                    color={palette.goldDark}
                  />

                  <Text style={ui.small}>
                    {existingQuantity} already in your bag
                  </Text>
                </View>
              ) : null}

            {selected &&
              stock !== null &&
              stock > 0 &&
              !checkingStock &&
              customerReady ? (
                <Text style={ui.small}>
                  {maximumAdditionalQuantity > 0

                    ? `You can add up to ${maximumAdditionalQuantity} more bottle(s).`

                    : 'No additional quantity can currently be added.'}
                </Text>
              ) : null}

            {validTotal &&
              totalMinor !== null ? (
                <View style={ui.between}>
                  <Text style={ui.muted}>
                    Product total
                  </Text>

                  <Text style={ui.price}>
                    {formatPrice(
                      totalMinor,
                    )}
                  </Text>
                </View>
              ) : null}
          </View>

          {/* =========================================
              PRIMARY SHOPPING ACTIONS

              Keep these above the description.

              Add to bag uses the shared store.

              Direct WhatsApp checkout goes through
              the same recorded order workflow.
          ========================================= */}

          <View style={styles.purchaseActions}>
            <Button
              disabled={
                !purchaseReady
              }

              onPress={() => {
                add(false);
              }}
            >
              {stock === 0

                ? 'Out of stock'

                : 'Add to bag'}
            </Button>

            <Pressable
              accessibilityRole="button"

              accessibilityLabel="Add to bag and continue to WhatsApp checkout"

              accessibilityState={{
                disabled:
                  !purchaseReady,
              }}

              disabled={
                !purchaseReady
              }

              onPress={() => {
                add(true);
              }}

              style={({ pressed }) => [
                styles.whatsappButton,

                (
                  !purchaseReady ||
                  pressed
                ) &&
                  styles.disabledControl,
              ]}
            >
              <WhatsAppIcon size={23} />

              <Text style={styles.whatsappText}>
                Add &amp; continue to WhatsApp checkout
              </Text>
            </Pressable>

            {bag.length > 0 ? (
              <Button
                secondary

                onPress={openBag}
              >
                {added ||
                  existingQuantity > 0

                  ? 'View shopping bag'

                  : 'Open existing shopping bag'}
              </Button>
            ) : null}
          </View>

          {/* =========================================
              STOCK AND ACTION FEEDBACK
          ========================================= */}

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

          {availabilityIssue ? (
            <View style={styles.availabilityNotice}>
              <Text
                style={
                  checkingStock ||
                  !selected ||
                  !customerReady

                    ? ui.small

                    : ui.error
                }
              >
                {availabilityIssue}
              </Text>

              {selected &&
                stock === null &&
                !checkingStock ? (
                  <Button
                    secondary

                    onPress={
                      onRefresh
                    }
                  >
                    Refresh availability
                  </Button>
                ) : null}
            </View>
          ) : null}

          {/* =========================================
              PRODUCT DESCRIPTION
          ========================================= */}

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

          {/* =========================================
              FRAGRANCE RECOMMENDATIONS
          ========================================= */}

          {recommendations.length ? (
            <View style={ui.panel}>
              <Text style={ui.sectionTitle}>
                Similar fragrances
              </Text>

              {recommendations
                .slice(0, 3)
                .map(({ product: related }) => (
                  <Button
                    key={related.id}

                    secondary

                    onPress={() =>
                      router.push({
                        pathname: '/shop/[product]',

                        params: {
                          product:
                            related.id,

                          name:
                            related.name,
                        },
                      })
                    }
                  >
                    {related.name}
                  </Button>
                ))}
            </View>
          ) : null}

          {selected?.sku ? (
            <Text style={ui.small}>
              SKU: {selected.sku}
            </Text>
          ) : null}

          {/* =========================================
              ORDER INFORMATION

              No payment is collected on this screen.
          ========================================= */}

          <Text style={ui.small}>
            Review your selections in the shopping bag.
            Your order request will be saved before
            WhatsApp opens. Golden Rose will confirm
            final availability, delivery and invoice
            details before requesting payment.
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

  const customer =
    useCustomerSession();

  const palette =
    usePalette();

  const ui =
    useUI();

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

  const [
    search,
    setSearch,
  ] = useState('');

  const [
    query,
    setQuery,
  ] = useState('');

  const category =
    typeof params.category === 'string'

      ? params.category

      : '';

  /* ===================================================
     DEBOUNCED CATALOGUE SEARCH
  =================================================== */

  useEffect(() => {
    const timeout = setTimeout(
      () =>
        setQuery(
          search.trim().slice(0, 120),
        ),

      300,
    );

    return () =>
      clearTimeout(timeout);
  }, [search]);

  const searchTerm =
    query || category;

  /* ===================================================
     PRODUCT CATEGORIES
  =================================================== */

  const allCategories = useQuery({
    queryKey: ['catalogue-home'],

    queryFn: ({ signal }) =>
      loadCatalogue({ signal }),
  });

  /* ===================================================
     PAGINATED SHOP CATALOGUE
  =================================================== */

  const catalogue = useInfiniteQuery({
    queryKey: [
      'customer-shop',
      searchTerm,
    ],

    initialPageParam: 0,

    queryFn: ({
      pageParam,
      signal,
    }) =>
      loadCatalogue({
        search: searchTerm,

        offset: pageParam,

        signal,
      }),

    getNextPageParam: page =>
      page.nextOffset,
  });

  /* ===================================================
     CURRENT PRODUCT AND INVENTORY

     The product refreshes when the customer
     returns to its screen.

     Quantity changes do not trigger this query.
  =================================================== */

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

    enabled:
      Boolean(productId),

    staleTime:
      30_000,
  });

  const refetchDetail =
    detail.refetch;

  useFocusEffect(
    useCallback(() => {
      if (!productId) {
        return;
      }

      void refetchDetail({
        cancelRefetch: false,
      });
    }, [
      productId,
      productName,
      refetchDetail,
    ]),
  );

  /* ===================================================
     CATALOGUE PRODUCT DEDUPLICATION
  =================================================== */

  const products = useMemo(() => {
    const unique =
      new Map<string, Product>();

    for (
      const page of
        catalogue.data?.pages ?? []
    ) {
      for (
        const product of page.items
      ) {
        unique.set(
          product.id,
          product,
        );
      }
    }

    const items =
      Array.from(
        unique.values(),
      );

    return category

      ? items.filter(
          product =>
            product.category === category,
        )

      : items;
  }, [
    catalogue.data,
    category,
  ]);

  const categories =
    allCategories.data?.categories ?? [];

  /* ===================================================
     SHOP NAVIGATION
  =================================================== */

  function closeDetail() {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace(
        SHOP_PATH,
      );
    }
  }

  function openProduct(
    product: Product,
  ) {
    router.push({
      pathname: '/shop/[product]',

      params: {
        product:
          product.id,

        name:
          product.name,
      },
    });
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

  /* ===================================================
     PRODUCT DETAIL ROUTE

     Product selection must open its own detail
     screen instead of redirecting to the bag.
  =================================================== */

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
              void refetchDetail();
            }}
          />

          <Button
            secondary

            onPress={
              closeDetail
            }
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

            onPress={
              closeDetail
            }
          />
        </Screen>
      );
    }

    return (
      <ProductDetail
        key={
          detail.data.id +

          ':' +

          (
            customer.user?.id ??
            'guest'
          )
        }

        product={
          detail.data
        }

        onBack={
          closeDetail
        }

        checkingStock={
          detail.isFetching
        }

        customerReady={
          customer.ready
        }

        onRefresh={() => {
          void refetchDetail();
        }}
      />
    );
  }

  /* ===================================================
     MAIN SHOP CATALOGUE
  =================================================== */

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

      {/* SEARCH */}

      <View style={styles.search}>
        <Search
          size={21}
          color={palette.secondary}
        />

        <TextInput
          value={search}

          onChangeText={
            setSearch
          }

          style={
            styles.searchInput
          }

          maxLength={120}

          placeholder="Search perfumes, brands..."

          placeholderTextColor={
            palette.muted
          }

          accessibilityLabel="Search fragrances"

          autoCorrect={false}

          returnKeyType="search"
        />

        {search ? (
          <Pressable
            accessibilityRole="button"

            accessibilityLabel="Clear search"

            onPress={() =>
              setSearch('')
            }

            style={
              styles.iconButton
            }
          >
            <X
              size={19}
              color={palette.secondary}
            />
          </Pressable>
        ) : null}
      </View>

      {/* CATEGORY NAVIGATION */}

      <ScrollView
        horizontal

        showsHorizontalScrollIndicator={
          false
        }

        contentContainerStyle={
          styles.categories
        }
      >
        {[
          '',
          ...categories,
        ].map(item => (
          <Pressable
            key={
              item || 'all'
            }

            accessibilityRole="button"

            accessibilityState={{
              selected:
                item === category,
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
                  color:
                    palette.white,
                },
              ]}
            >
              {item ||
                'All fragrances'}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

      {/* =============================================
          CATALOGUE CONTENT
      ============================================= */}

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
            products={
              products
            }

            onProduct={
              openProduct
            }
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

      {/* REFRESH ERROR */}

      {catalogue.isRefetchError &&
        !catalogue.isFetchNextPageError ? (
          <Text style={ui.error}>
            Unable to refresh the collection.
            Previously loaded products are shown.
          </Text>
        ) : null}

      {/* LOAD MORE PRODUCTS */}

      {catalogue.hasNextPage ? (
        <Button
          secondary

          disabled={
            catalogue.isFetchingNextPage
          }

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

/* =====================================================
   RESPONSIVE THEMED STYLES
===================================================== */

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

  disabledControl: {
    opacity: 0.45,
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

  stockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 24,
  },

  stockDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    flexShrink: 0,
  },

  stockText: {
    flex: 1,
    minWidth: 0,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 18,
  },

  label: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },

  variant: {
    minHeight: 58,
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

  variantInfo: {
    flex: 1,
    minWidth: 85,
    gap: 4,
  },

  variantName: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },

  variantStock: {
    fontSize: 11,
    lineHeight: 16,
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
    fontVariant: ['tabular-nums'],
  },

  existingBagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },

  purchaseActions: {
    gap: 10,
    minWidth: 0,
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
    lineHeight: 21,
  },

  availabilityNotice: {
    gap: 10,
  },

  success: {
    color: colors.success,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 21,
  },
});
