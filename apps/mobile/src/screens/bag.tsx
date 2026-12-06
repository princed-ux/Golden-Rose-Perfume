import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  useFocusEffect,
  useRouter,
} from 'expo-router';

import { useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';

import {
  Minus,
  Plus,
  Trash2,
  UserRound,
  ClipboardList,
  CheckCircle2,
  MapPin,
} from 'lucide-react-native';

import {
  Screen,
  Button,
  Loading,
  EmptyState,
  ProductPhoto,
  useShop,
  useSavedProducts,
  findPublicProduct,
  getOrderingNumber,
  openWhatsApp,
  MAX_QUANTITY,
  useUI,
} from '../components/commerce';

import {
  useCustomerSession,
  normalizeDisplayName,
} from '../lib/customer-auth';

import {
  createOrderEnquiry,
  assertOrderIdentity,
  orderHistoryKey,
  orderStatusLabel,
  MAX_DELIVERY_LENGTH,
  type OrderEnquiry,
} from '../lib/customer-orders';

import {
  useCustomerDelivery,
  preferredDeliveryAddress,
  validDeliveryPhone,
  type DeliveryAddress,
} from '../lib/customer-delivery';

import { SHOP_PATH } from '../lib/shopping-routes';
import { WhatsAppIcon } from '../components/whatsapp-icon';

import {
  colors,
  formatPrice,
  usePalette,
  useThemedStyles,
} from '../theme/brand';

import type { Product } from '../lib/catalogue';

/* =====================================================
   GOLDEN ROSE — CUSTOMER SHOPPING BAG
===================================================== */

function clean(value: string) {
  return value.replace(/\s+/g, ' ').trim();
}

type CustomerSession =
  ReturnType<typeof useCustomerSession>;

type RequestAttempt = {
  fingerprint: string;
  key: string;
};

type VerifiedLine = {
  variantId: string;
  priceMinor: number;
  quantity: number;
};

/* =====================================================
   ACCOUNT-SCOPED CHECKOUT
===================================================== */

function ShoppingBagContent({
  customer,
}: {
  customer: CustomerSession;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const palette = usePalette();
  const ui = useUI();
  const styles = useThemedStyles(baseStyles);

  const viewer =
    customer.user?.id ?? null;

  const deliveryProfile =
    useCustomerDelivery(
      viewer,
      customer.ready,
    );

  const refreshDelivery =
    deliveryProfile.refetch;

  const bag =
    useShop(state => state.bag);

  const setQuantity =
    useShop(state => state.setQuantity);

  const remove =
    useShop(state => state.removeFromBag);

  const saved =
    useSavedProducts(bag);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [delivery, setDelivery] = useState('');

  const [
    selectedAddress,
    setSelectedAddress,
  ] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [lastEnquiry, setLastEnquiry] =
    useState<OrderEnquiry | null>(null);

  const request =
    useRef<AbortController | null>(null);

  const attempt =
    useRef<RequestAttempt | null>(null);

  const focused =
    useRef(false);

  /*
   * Manually edited fields must not be overwritten
   * when account information arrives asynchronously.
   */
  const touched = useRef({
    name: false,
    phone: false,
    email: false,
    delivery: false,
  });

  /* ===================================================
     CUSTOMER CONTACT AND ADDRESS AUTOFILL
  =================================================== */

  useEffect(() => {
    if (!customer.ready || request.current) {
      return;
    }

    if (!touched.current.name) {
      setName(customer.displayName);
    }

    if (!touched.current.email) {
      setEmail(customer.user?.email ?? '');
    }

    if (!touched.current.phone) {
      setPhone(
        deliveryProfile.data?.phone ||
        customer.user?.phone ||
        '',
      );
    }

    if (
      !touched.current.delivery &&
      deliveryProfile.data
    ) {
      const preferred =
        preferredDeliveryAddress(
          deliveryProfile.data,
        );

      setDelivery(
        preferred?.details ?? '',
      );

      setSelectedAddress(
        preferred?.id ?? null,
      );
    }
  }, [
    customer.ready,
    customer.displayName,
    customer.user?.email,
    customer.user?.phone,
    deliveryProfile.data,
  ]);

  /* ===================================================
     SCREEN FOCUS AND REQUEST CANCELLATION
  =================================================== */

  useFocusEffect(
    useCallback(() => {
      focused.current = true;

      if (viewer && customer.ready) {
        void refreshDelivery();
      }

      return () => {
        focused.current = false;

        request.current?.abort();
      };
    }, [
      viewer,
      customer.ready,
      refreshDelivery,
    ]),
  );

  /* ===================================================
     SAVED ADDRESS SELECTION
  =================================================== */

  function selectAddress(address: DeliveryAddress) {
    if (busy) return;

    touched.current.delivery = true;

    setDelivery(address.details);

    setSelectedAddress(address.id);

    setError('');
  }

  function editDelivery(value: string) {
    touched.current.delivery = true;

    setSelectedAddress(null);

    setDelivery(value);
  }

  function useSavedPhone() {
    if (
      busy ||
      !deliveryProfile.data?.phone
    ) {
      return;
    }

    touched.current.phone = true;

    setPhone(
      deliveryProfile.data.phone,
    );
  }

  /* ===================================================
     CART CALCULATIONS
  =================================================== */

  const rows = bag.map(line => {
    const product =
      saved.products.get(line.productId);

    const variant =
      product?.variants.find(
        item => item.id === line.variantId,
      );

    const amount =
      variant
        ? variant.priceMinor * line.quantity
        : null;

    return {
      line,
      product,
      variant,

      amount:
        amount !== null &&
        Number.isSafeInteger(amount) &&
        amount >= 0 &&
        variant?.currency === 'NGN'
          ? amount
          : null,
    };
  });

  const subtotal = rows.reduce(
    (sum, row) =>
      sum + (row.amount ?? 0),
    0,
  );

  const totalValid =
    Number.isSafeInteger(subtotal) &&
    subtotal >= 0 &&
    subtotal <= 9_000_000_000_000_000;

  const unavailable = rows.some(
    row =>
      !row.product ||
      !row.variant ||
      row.amount === null,
  );

  const checkoutReady =
    customer.ready &&
    bag.length > 0 &&
    bag.length <= 50 &&
    !saved.loading &&
    !saved.error &&
    !unavailable &&
    totalValid;

  /* ===================================================
     PRODUCT AND ACCOUNT NAVIGATION
  =================================================== */

  function openShop() {
    router.navigate({
      pathname: SHOP_PATH,

      params: {
        category: '',
        product: '',
        name: '',
      },
    });
  }

  function openProduct(product: Product) {
    router.push({
      pathname: '/shop/[product]',

      params: {
        product: product.id,
        name: product.name,
      },
    });
  }

  function openOrderHistory() {
    router.push('/order-history');
  }

  function openDeliveryDetails() {
    router.push('/delivery-details');
  }

  /* ===================================================
     EXPLICIT SEPARATE ORDER REQUEST
  =================================================== */

  function startNewRequest() {
    if (
      busy ||
      request.current ||
      !lastEnquiry
    ) {
      return;
    }

    attempt.current = null;

    setLastEnquiry(null);
    setNotice('');
    setError('');
  }

  /* ===================================================
     VERIFIED WHATSAPP CHECKOUT
  =================================================== */

  async function orderOnWhatsApp() {
    if (
      request.current ||
      !checkoutReady
    ) {
      return;
    }

    setError('');
    setNotice('');

    const customerName =
      normalizeDisplayName(name);

    const customerPhone = clean(phone);
    const customerEmail = clean(email);
    const deliveryNote = clean(delivery);

    /* CONTACT VALIDATION */

    if (
      customerName.length < 2 ||
      customerName.length > 80
    ) {
      setError('Enter your full name.');
      return;
    }

    if (
      !customerPhone ||
      !validDeliveryPhone(customerPhone)
    ) {
      setError('Enter a valid phone number.');
      return;
    }

    if (
      customerEmail &&
      (
        customerEmail.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/
          .test(customerEmail)
      )
    ) {
      setError('Enter a valid email address.');
      return;
    }

    if (
      deliveryNote.length > MAX_DELIVERY_LENGTH
    ) {
      setError(
        `Delivery information must not exceed ${MAX_DELIVERY_LENGTH} characters.`,
      );

      return;
    }

    const controller =
      new AbortController();

    request.current = controller;

    const timeout = setTimeout(
      () => controller.abort(),
      90_000,
    );

    const originalBag =
      JSON.stringify(bag);

    function canContinue() {
      return (
        !controller.signal.aborted &&
        focused.current
      );
    }

    function ensureUnchangedBag() {
      if (
        JSON.stringify(
          useShop.getState().bag,
        ) !== originalBag
      ) {
        throw new Error(
          'Your shopping bag has changed. Review your order again.',
        );
      }
    }

    setBusy(true);

    try {
      /* ===============================================
         VERIFY ACTIVE CUSTOMER SESSION
      =============================================== */

      await assertOrderIdentity(viewer);

      if (!canContinue()) return;

      /* ===============================================
         REFRESH LIVE CATALOGUE PRODUCTS
      =============================================== */

      const unique = Array.from(
        new Map(
          bag.map(line => [
            line.productId,

            {
              productId: line.productId,
              name: line.name,
            },
          ]),
        ).values(),
      );

      const latest =
        new Map<string, Product | null>();

      for (
        let offset = 0;
        offset < unique.length;
        offset += 5
      ) {
        if (!canContinue()) {
          throw new Error('Request cancelled.');
        }

        const results = await Promise.all(
          unique
            .slice(offset, offset + 5)
            .map(async reference => ({
              reference,

              product:
                await findPublicProduct(
                  reference,
                  controller.signal,
                ),
            })),
        );

        for (const result of results) {
          latest.set(
            result.reference.productId,
            result.product,
          );

          queryClient.setQueryData(
            [
              'public-product',
              result.reference.productId,
              result.reference.name,
            ],

            result.product,
          );
        }
      }

      /* ===============================================
         VERIFY VARIANTS, QUANTITIES AND PRICES
      =============================================== */

      let verifiedTotal = 0;
      let priceChanged = false;

      const verifiedLines:
        VerifiedLine[] = [];

      const selectedVariants =
        new Set<string>();

      for (const row of rows) {
        const product =
          latest.get(row.line.productId);

        const variant =
          product?.variants.find(
            item =>
              item.id === row.line.variantId,
          );

        if (
          !product ||
          !variant ||
          variant.currency !== 'NGN' ||
          !Number.isSafeInteger(variant.priceMinor) ||
          variant.priceMinor < 0 ||
          !Number.isInteger(row.line.quantity) ||
          row.line.quantity < 1 ||
          row.line.quantity > MAX_QUANTITY
        ) {
          throw new Error(
            `${row.line.name} is no longer available in your selected option.`,
          );
        }

        if (
          selectedVariants.has(variant.id)
        ) {
          throw new Error(
            'Your bag contains a repeated product variant.',
          );
        }

        selectedVariants.add(variant.id);

        if (
          variant.priceMinor !==
            row.variant?.priceMinor
        ) {
          priceChanged = true;
        }

        const amount =
          variant.priceMinor *
          row.line.quantity;

        if (
          !Number.isSafeInteger(amount) ||
          amount < 0
        ) {
          throw new Error(
            'Unable to calculate the order total.',
          );
        }

        verifiedTotal += amount;

        if (
          !Number.isSafeInteger(verifiedTotal) ||
          verifiedTotal > 9_000_000_000_000_000
        ) {
          throw new Error(
            'Unable to verify your order total.',
          );
        }

        verifiedLines.push({
          variantId: variant.id,
          priceMinor: variant.priceMinor,
          quantity: row.line.quantity,
        });
      }

      if (
        priceChanged ||
        verifiedTotal !== subtotal
      ) {
        throw new Error(
          'One or more prices have changed. Review the updated amount and try again.',
        );
      }

      ensureUnchangedBag();

      /* ===============================================
         RETRIEVE OWNER-CONFIGURED WHATSAPP CONTACT
      =============================================== */

      const number =
        await getOrderingNumber(
          controller.signal,
        );

      if (!canContinue()) return;

      await assertOrderIdentity(viewer);

      ensureUnchangedBag();

      /* ===============================================
         PREVENT DUPLICATE REQUESTS DURING RETRIES
      =============================================== */

      const selectedItems = verifiedLines
        .map(line => ({
          variantId: line.variantId,
          quantity: line.quantity,
        }))
        .sort((a, b) =>
          a.variantId.localeCompare(b.variantId),
        );

      const fingerprint =
        JSON.stringify({
          viewer: viewer ?? 'guest',
          name: customerName,
          phone: customerPhone,
          email: customerEmail,
          delivery: deliveryNote,
          items: selectedItems,
        });

      if (
        lastEnquiry &&
        attempt.current?.fingerprint !== fingerprint
      ) {
        throw new Error(
          'Your selection or delivery details have changed. Start a separate request before submitting the updated information.',
        );
      }

      if (
        attempt.current?.fingerprint !== fingerprint
      ) {
        attempt.current = {
          fingerprint,
          key: randomUUID(),
        };
      }

      if (!canContinue()) return;

      /* ===============================================
         SAVE SERVER-VERIFIED ORDER ENQUIRY
      =============================================== */

      const enquiry =
        await createOrderEnquiry(
          viewer,

          {
            requestKey: attempt.current.key,
            name: customerName,
            phone: customerPhone,
            email: customerEmail,
            delivery: deliveryNote,
            items: selectedItems,
          },

          controller.signal,
        );

      if (!canContinue()) return;

      setLastEnquiry(enquiry);

      setNotice(
        `Request ${enquiry.reference} has been recorded.`,
      );

      if (viewer) {
        void queryClient.invalidateQueries({
          queryKey: orderHistoryKey(viewer),
        });
      }

      /* ===============================================
         CHECK DATABASE-RETURNED PRICES
      =============================================== */

      const verifiedByVariant = new Map(
        verifiedLines.map(line => [
          line.variantId,
          line,
        ]),
      );

      const pricesMatch =
        enquiry.items.length === verifiedLines.length &&

        enquiry.items.every(item => {
          const expected =
            verifiedByVariant.get(item.variantId);

          return (
            expected !== undefined &&
            expected.priceMinor === item.priceMinor &&
            expected.quantity === item.quantity
          );
        });

      if (
        !pricesMatch ||
        enquiry.totalMinor !== verifiedTotal
      ) {
        throw new Error(
          `Request ${enquiry.reference} was recorded, but its prices differ from your bag. WhatsApp has not been opened. Refresh your bag and contact the store about this reference before submitting another request.`,
        );
      }

      if (
        enquiry.status === 'cancelled' ||
        enquiry.status === 'confirmed'
      ) {
        setNotice(
          `Request ${enquiry.reference}: ${orderStatusLabel(enquiry.status)}. Contact the store or start a separate request if necessary.`,
        );

        return;
      }

      ensureUnchangedBag();

      await assertOrderIdentity(viewer);

      if (!canContinue()) return;

      /* ===============================================
         PREPARE WHATSAPP ORDER MESSAGE
      =============================================== */

      const descriptions =
        enquiry.items.map((item, index) => {
          const size =
            item.sizeMl
              ? ` (${item.sizeMl} ml)`
              : '';

          const sku =
            item.sku
              ? ` — SKU: ${clean(item.sku)}`
              : '';

          const lineTotal =
            item.priceMinor * item.quantity;

          return (
            `${index + 1}. ${clean(item.name)}${size}${sku}\n` +

            `${item.quantity} × ${formatPrice(item.priceMinor)} = ${formatPrice(lineTotal)}`
          );
        });

      const orderMessage = [
        'Hello Golden Rose Perfume.',

        'I would like to order the following fragrances:',

        `Order request reference: ${enquiry.reference}`,

        `Customer: ${customerName}`,

        `Phone: ${customerPhone}`,

        customerEmail
          ? `Email: ${customerEmail}`
          : '',

        ...descriptions,

        `Estimated product total: ${formatPrice(enquiry.totalMinor)}`,

        deliveryNote
          ? `Delivery: ${deliveryNote}`
          : '',

        'Please confirm availability, delivery and payment details.',
      ]
        .filter(Boolean)
        .join('\n\n');

      ensureUnchangedBag();

      await openWhatsApp(
        number,
        orderMessage,
      );

      if (!controller.signal.aborted) {
        setNotice(
          `Request ${enquiry.reference} is saved. Complete the conversation in WhatsApp. This is not a payment confirmation.`,
        );
      }

      /*
       * Keep the customer's bag and request reference.
       * Opening WhatsApp is not proof of message
       * transmission, payment or order completion.
       */
    } catch (issue) {
      if (focused.current) {
        setError(
          controller.signal.aborted
            ? 'The request was cancelled or timed out. Retry the same request before creating another one.'
            : issue instanceof Error
              ? issue.message
              : 'Unable to prepare your order.',
        );
      }
    } finally {
      clearTimeout(timeout);

      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  /* ===================================================
     SHOPPING BAG INTERFACE
  =================================================== */

  const addresses =
    deliveryProfile.data?.addresses ?? [];

  return (
    <Screen
      title="Shopping bag"

      subtitle={
        `${bag.reduce(
          (sum, line) =>
            sum + line.quantity,
          0,
        )} items selected`
      }

      refreshing={
        saved.refreshing ||
        (
          !!viewer &&
          deliveryProfile.isRefetching
        )
      }

      onRefresh={() => {
        if (!busy) {
          void saved.refresh();

          if (viewer) {
            void refreshDelivery();
          }
        }
      }}
    >
      {/* SAVED ORDER REQUEST */}

      {lastEnquiry ? (
        <View style={styles.requestNotice}>
          <View style={ui.row}>
            <CheckCircle2
              size={23}
              color={palette.success}
            />

            <View style={styles.lineIdentity}>
              <Text style={styles.requestTitle}>
                Order request recorded
              </Text>

              <Text style={styles.reference}>
                {lastEnquiry.reference}
              </Text>
            </View>
          </View>

          <Text style={ui.muted}>
            {orderStatusLabel(lastEnquiry.status)}
          </Text>

          <Text style={ui.small}>
            Estimated product total:
            {' '}
            {formatPrice(lastEnquiry.totalMinor)}
          </Text>

          {viewer ? (
            <Button
              secondary
              disabled={busy}
              onPress={openOrderHistory}
            >
              View my order requests
            </Button>
          ) : (
            <Text style={ui.small}>
              Keep your reference number.
              Guest enquiries are not automatically
              linked to an account.
            </Text>
          )}

          <Button
            secondary
            disabled={busy}
            onPress={startNewRequest}
          >
            Start a separate request
          </Button>
        </View>
      ) : null}

      {notice ? (
        <Text
          accessibilityLiveRegion="polite"
          style={styles.noticeText}
        >
          {notice}
        </Text>
      ) : null}

      {/* BAG CONTENT */}

      {!bag.length ? (
        <EmptyState
          title="Your bag is empty"
          description="Explore the collection and add your favourite fragrances."
          action="Start shopping"
          onPress={openShop}
        />
      ) : saved.loading ? (
        <Loading />
      ) : (
        <>
          {saved.error ? (
            <View style={ui.panel}>
              <Text style={ui.error}>
                Some products could not be verified.
                Refresh your bag before placing an order.
              </Text>

              <Button
                secondary
                disabled={busy}
                onPress={() => {
                  void saved.refresh();
                }}
              >
                Refresh prices
              </Button>
            </View>
          ) : null}

          {/* PRODUCT LINES */}

          {rows.map(
            ({
              line,
              product,
              variant,
              amount,
            }) => (
              <View
                key={line.variantId}
                style={ui.panel}
              >
                <View style={ui.row}>
                  {product ? (
                    <Pressable
                      disabled={busy}
                      accessibilityRole="button"
                      accessibilityLabel={
                        `View ${product.name}`
                      }
                      onPress={() =>
                        openProduct(product)
                      }
                      style={styles.thumbnail}
                    >
                      <ProductPhoto
                        product={product}
                      />
                    </Pressable>
                  ) : null}

                  <View style={styles.lineIdentity}>
                    <Text style={ui.productName}>
                      {product?.name ?? line.name}
                    </Text>

                    {variant ? (
                      <>
                        <Text style={ui.small}>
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
                      </>
                    ) : (
                      <Text style={ui.error}>
                        Availability not confirmed
                      </Text>
                    )}
                  </View>

                  <Pressable
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel={
                      `Remove ${line.name}`
                    }
                    onPress={() =>
                      remove(line.variantId)
                    }
                    style={styles.iconButton}
                  >
                    <Trash2
                      size={20}
                      color={palette.danger}
                    />
                  </Pressable>
                </View>

                <View style={styles.lineFooter}>
                  <View style={styles.quantity}>
                    <Pressable
                      disabled={busy}
                      accessibilityRole="button"
                      accessibilityLabel="Decrease quantity"
                      style={styles.iconButton}
                      onPress={() =>
                        setQuantity(
                          line.variantId,
                          line.quantity - 1,
                        )
                      }
                    >
                      <Minus
                        size={18}
                        color={palette.text}
                      />
                    </Pressable>

                    <Text style={styles.count}>
                      {line.quantity}
                    </Text>

                    <Pressable
                      disabled={
                        busy ||
                        line.quantity >= MAX_QUANTITY
                      }
                      accessibilityRole="button"
                      accessibilityLabel="Increase quantity"
                      style={styles.iconButton}
                      onPress={() =>
                        setQuantity(
                          line.variantId,
                          line.quantity + 1,
                        )
                      }
                    >
                      <Plus
                        size={18}
                        color={palette.text}
                      />
                    </Pressable>
                  </View>

                  <Text style={ui.price}>
                    {amount === null
                      ? 'Unavailable'
                      : formatPrice(amount)}
                  </Text>
                </View>
              </View>
            ),
          )}

          {/* ORDER SUMMARY */}

          <View style={ui.panel}>
            <Text style={ui.sectionTitle}>
              Order summary
            </Text>

            <View style={styles.lineFooter}>
              <Text style={ui.muted}>
                Product subtotal
              </Text>

              <Text style={styles.total}>
                {unavailable || !totalValid
                  ? 'Not confirmed'
                  : formatPrice(subtotal)}
              </Text>
            </View>

            <Text style={ui.muted}>
              Delivery charges and final availability
              will be confirmed by the store.
            </Text>
          </View>

          {/* CUSTOMER CONTACT DETAILS */}

          <View style={ui.panel}>
            <View style={ui.row}>
              <UserRound
                size={23}
                color={palette.goldDark}
              />

              <Text style={ui.sectionTitle}>
                Your details
              </Text>
            </View>

            {viewer ? (
              <Text style={ui.muted}>
                Your available account information
                is filled in automatically.
                Confirm your contact details before ordering.
              </Text>
            ) : (
              <>
                <Text style={ui.muted}>
                  Order as a guest or sign in
                  to use your saved information
                  and keep your order history.
                </Text>

                <Button
                  secondary
                  disabled={busy}
                  onPress={() =>
                    router.navigate({
                      pathname: '/auth',

                      params: {
                        returnTo: '/bag',
                      },
                    })
                  }
                >
                  Sign in
                </Button>
              </>
            )}

            {viewer &&
            deliveryProfile.isError ? (
              <Text style={ui.small}>
                Saved delivery details are unavailable.
                You can still enter your information manually.
              </Text>
            ) : null}

            <Text style={styles.label}>
              Full name
            </Text>

            <TextInput
              style={ui.input}
              value={name}
              onChangeText={value => {
                touched.current.name = true;
                setName(value);
              }}
              editable={!busy}
              autoComplete="name"
              autoCapitalize="words"
              accessibilityLabel="Full name"
              maxLength={80}
              placeholder="Your full name"
              placeholderTextColor={palette.muted}
            />

            <Text style={styles.label}>
              Phone number
            </Text>

            <TextInput
              style={ui.input}
              value={phone}
              onChangeText={value => {
                touched.current.phone = true;
                setPhone(value);
              }}
              editable={!busy}
              keyboardType="phone-pad"
              autoComplete="tel"
              accessibilityLabel="Phone number"
              maxLength={30}
              placeholder="Your phone number"
              placeholderTextColor={palette.muted}
            />

            {deliveryProfile.data?.phone &&
            phone !== deliveryProfile.data.phone ? (
              <Button
                secondary
                disabled={busy}
                onPress={useSavedPhone}
              >
                Use saved phone number
              </Button>
            ) : null}

            <Text style={styles.label}>
              Email (optional)
            </Text>

            <TextInput
              style={ui.input}
              value={email}
              onChangeText={value => {
                touched.current.email = true;
                setEmail(value);
              }}
              editable={!busy}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              autoComplete="email"
              accessibilityLabel="Email address"
              maxLength={254}
              placeholder="Your email address"
              placeholderTextColor={palette.muted}
            />
          </View>

          {/* SAVED DELIVERY ADDRESSES */}

          <View style={ui.panel}>
            <View style={ui.row}>
              <MapPin
                size={23}
                color={palette.goldDark}
              />

              <Text style={ui.sectionTitle}>
                Delivery details
              </Text>
            </View>

            {viewer ? (
              <>
                {deliveryProfile.isPending ? (
                  <Text style={ui.small}>
                    Loading saved addresses...
                  </Text>
                ) : addresses.length ? (
                  <View
                    accessibilityRole="radiogroup"
                    accessibilityLabel="Saved delivery addresses"
                    style={styles.addressList}
                  >
                    {addresses.map(address => {
                      const selected =
                        selectedAddress === address.id;

                      const preferred =
                        deliveryProfile.data?.defaultAddressId ===
                          address.id;

                      return (
                        <Pressable
                          key={address.id}
                          accessibilityRole="radio"
                          accessibilityState={{
                            checked: selected,
                            selected,
                            disabled: busy,
                          }}
                          disabled={busy}
                          onPress={() =>
                            selectAddress(address)
                          }
                          style={[
                            styles.addressCard,

                            selected && {
                              borderColor: palette.goldDark,
                              backgroundColor: palette.cream,
                            },
                          ]}
                        >
                          <View style={styles.addressIdentity}>
                            <Text style={styles.addressLabel}>
                              {address.label}
                            </Text>

                            {preferred ? (
                              <Text style={ui.small}>
                                Preferred address
                              </Text>
                            ) : null}

                            <Text style={ui.muted}>
                              {address.details}
                            </Text>
                          </View>

                          {selected ? (
                            <CheckCircle2
                              size={21}
                              color={palette.success}
                            />
                          ) : (
                            <MapPin
                              size={20}
                              color={palette.goldDark}
                            />
                          )}
                        </Pressable>
                      );
                    })}
                  </View>
                ) : !deliveryProfile.isError ? (
                  <Text style={ui.muted}>
                    You have no saved delivery addresses.
                  </Text>
                ) : null}

                <Button
                  secondary
                  disabled={busy}
                  onPress={openDeliveryDetails}
                >
                  Manage saved addresses
                </Button>
              </>
            ) : null}

            <Text style={styles.label}>
              Delivery information (optional)
            </Text>

            <TextInput
              style={[
                ui.input,

                { minHeight: 100 },
              ]}
              value={delivery}
              onChangeText={editDelivery}
              editable={!busy}
              multiline
              textAlignVertical="top"
              accessibilityLabel="Delivery information"
              maxLength={MAX_DELIVERY_LENGTH}
              placeholder="Delivery address or collection instructions"
              placeholderTextColor={palette.muted}
            />

            <Text style={styles.characterCount}>
              {delivery.length}
              {' / '}
              {MAX_DELIVERY_LENGTH}
            </Text>

            <Text style={ui.small}>
              You can use a saved address or enter
              different instructions for this request.
              Editing the checkout field does not
              change your saved address.
            </Text>
          </View>

          {/* VERIFIED CHECKOUT INFORMATION */}

          <View style={styles.checkoutInformation}>
            <ClipboardList
              size={21}
              color={palette.goldDark}
            />

            <View style={styles.lineIdentity}>
              <Text style={styles.requestTitle}>
                Order request and reference
              </Text>

              <Text style={ui.small}>
                Your request will be saved with
                Golden Rose before WhatsApp opens.
                The store uses your reference to review
                your selected products and delivery details.
              </Text>
            </View>
          </View>

          {error ? (
            <Text
              accessibilityLiveRegion="polite"
              style={ui.error}
            >
              {error}
            </Text>
          ) : null}

          {/* WHATSAPP CHECKOUT */}

          <Pressable
            disabled={busy || !checkoutReady}
            accessibilityRole="button"
            accessibilityState={{
              disabled: busy || !checkoutReady,
            }}
            onPress={() => {
              void orderOnWhatsApp();
            }}
            style={({ pressed }) => [
              styles.whatsappButton,

              (
                busy ||
                !checkoutReady ||
                pressed
              ) && { opacity: 0.55 },
            ]}
          >
            <WhatsAppIcon size={23} />

            <Text style={styles.whatsappText}>
              {busy
                ? 'Verifying your order...'
                : lastEnquiry
                  ? 'Continue on WhatsApp'
                  : 'Order on WhatsApp'}
            </Text>
          </Pressable>

          <Text style={ui.small}>
            Your contact information, delivery
            instructions and selected products will
            be recorded by Golden Rose and included
            in your WhatsApp message.

            An enquiry is not proof of payment
            or an official receipt.
          </Text>

          <Button
            secondary
            disabled={busy}
            onPress={openShop}
          >
            Continue shopping
          </Button>
        </>
      )}
    </Screen>
  );
}

/* =====================================================
   BAG ENTRY — ACCOUNT ISOLATION

   Remount checkout when the customer identity changes.
   This clears previous contact information, unsaved
   addresses and pending request state.
===================================================== */

export default function BagScreen() {
  const customer = useCustomerSession();

  return (
    <ShoppingBagContent
      key={customer.user?.id ?? 'guest'}
      customer={customer}
    />
  );
}

/* =====================================================
   RESPONSIVE THEMED STYLES
===================================================== */

const baseStyles = StyleSheet.create({
  thumbnail: {
    width: 76,
    borderRadius: 10,
    overflow: 'hidden',
  },

  lineIdentity: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },

  lineFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },

  quantity: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
  },

  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },

  count: {
    minWidth: 28,
    textAlign: 'center',
    color: colors.text,
    fontWeight: '600',
  },

  total: {
    color: colors.goldDark,
    fontSize: 22,
    fontWeight: '700',
  },

  label: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },

  addressList: {
    gap: 9,
  },

  addressCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: 13,
  },

  addressIdentity: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },

  addressLabel: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },

  characterCount: {
    color: colors.muted,
    fontSize: 11,
    textAlign: 'right',
  },

  requestNotice: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 16,
    gap: 13,
  },

  requestTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 22,
  },

  reference: {
    color: colors.goldDark,
    fontSize: 17,
    fontWeight: '700',
  },

  noticeText: {
    backgroundColor: colors.cream,
    color: colors.success,
    padding: 14,
    borderRadius: 12,
    fontSize: 13,
    lineHeight: 21,
  },

  checkoutInformation: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.cream,
    borderRadius: 13,
    padding: 14,
    gap: 12,
  },

  whatsappButton: {
    minHeight: 54,
    backgroundColor: '#176747',
    borderRadius: 12,
    paddingHorizontal: 16,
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
    textAlign: 'center',
    flexShrink: 1,
  },
});