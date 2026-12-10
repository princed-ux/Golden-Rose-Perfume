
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

import { useFocusEffect, useRouter } from 'expo-router';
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
  MAX_BAG_LINES,
  useUI,
} from '../components/commerce';

import {
  showMobileToast,
  dismissMobileToast,
} from '../components/mobile-toast';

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

import {
  getStockQuantity,
  maximumOrderQuantity,
  stockStatusLabel,
  type Product,
  type ProductVariant,
} from '../lib/catalogue';

import { SHOP_PATH } from '../lib/shopping-routes';

import {
  buildOrderRequestMessage,
  resolveOrderSiteOrigin,
} from '../lib/order-link';

import { WhatsAppIcon } from '../components/whatsapp-icon';

import {
  colors,
  formatPrice,
  usePalette,
  useThemedStyles,
} from '../theme/brand';

/* =====================================================
   GOLDEN ROSE — CUSTOMER SHOPPING BAG
===================================================== */

function clean(value: string) {
  return value.replace(/\s+/g, ' ').trim();
}

type CustomerSession = ReturnType<typeof useCustomerSession>;

type RequestAttempt = {
  fingerprint: string;
  key: string;
};

type VerifiedLine = {
  variantId: string;
  priceMinor: number;
  quantity: number;
};

const MAX_TOTAL_MINOR = 9_000_000_000_000_000;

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

  const viewer = customer.user?.id ?? null;

  const deliveryProfile = useCustomerDelivery(
    viewer,
    customer.ready,
  );

  const refreshDelivery = deliveryProfile.refetch;

  const bag = useShop(state => state.bag);
  const setQuantity = useShop(state => state.setQuantity);
  const remove = useShop(state => state.removeFromBag);

  const saved = useSavedProducts(bag);

  const refreshSavedRef = useRef(saved.refresh);

  useEffect(() => {
    refreshSavedRef.current = saved.refresh;
  }, [saved.refresh]);

  /* CUSTOMER DETAILS */

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [delivery, setDelivery] = useState('');

  const [selectedAddress, setSelectedAddress] =
    useState<string | null>(null);

  /* CHECKOUT STATE */

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [lastEnquiry, setLastEnquiry] =
    useState<OrderEnquiry | null>(null);

  const [canResend, setCanResend] = useState(false);

  const request = useRef<AbortController | null>(null);
  const attempt = useRef<RequestAttempt | null>(null);
  const focused = useRef(false);

  const checkoutToastId = useRef<number | null>(null);

  /*
   * Manually edited fields must not be overwritten
   * when profile information arrives asynchronously.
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

    if (!touched.current.delivery && deliveryProfile.data) {
      const preferred = preferredDeliveryAddress(
        deliveryProfile.data,
      );

      setDelivery(preferred?.details ?? '');
      setSelectedAddress(preferred?.id ?? null);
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

     Refresh saved product availability when entering
     the bag, not every time a quantity changes.
  =================================================== */

  useFocusEffect(
    useCallback(() => {
      focused.current = true;

      void refreshSavedRef.current();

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
     TOAST AND INLINE FEEDBACK
  =================================================== */

  function clearError() {
    setError('');

    if (checkoutToastId.current !== null) {
      dismissMobileToast(checkoutToastId.current);
      checkoutToastId.current = null;
    }
  }

  function reportError(
    message: string,
    title = 'Order could not be prepared',
  ) {
    setError(message);

    checkoutToastId.current = showMobileToast({
      kind: 'error',
      title,
      message,
    });
  }

  function reportSuccess(
    message: string,
    title: string,
  ) {
    setError('');
    setNotice(message);

    checkoutToastId.current = showMobileToast({
      kind: 'success',
      title,
      message,
    });
  }

  /* ===================================================
     SAVED DELIVERY INFORMATION
  =================================================== */

  function selectAddress(address: DeliveryAddress) {
    if (busy || request.current) return;

    touched.current.delivery = true;
    setDelivery(address.details);
    setSelectedAddress(address.id);
    clearError();
  }

  function editDelivery(value: string) {
    touched.current.delivery = true;
    setSelectedAddress(null);
    setDelivery(value);
    clearError();
  }

  function useSavedPhone() {
    if (
      busy ||
      request.current ||
      !deliveryProfile.data?.phone
    ) {
      return;
    }

    touched.current.phone = true;
    setPhone(deliveryProfile.data.phone);
    clearError();
  }

  /* ===================================================
     CART CALCULATIONS

     A product can remain in the bag even when stock
     changes, allowing the customer to correct it.

     Checkout is disabled until all selected
     quantities can be confirmed.
  =================================================== */

  const rows = bag.map(line => {
    const product = saved.products.get(line.productId);

    const variant = product?.variants.find(
      item => item.id === line.variantId,
    );

    const stock = getStockQuantity(variant);

    const maximum = maximumOrderQuantity(
      variant,
      MAX_QUANTITY,
    );

    const calculatedAmount = variant
      ? variant.priceMinor * line.quantity
      : null;

    const amount =
      calculatedAmount !== null &&
      Number.isSafeInteger(calculatedAmount) &&
      calculatedAmount >= 0 &&
      variant?.currency === 'NGN'
        ? calculatedAmount
        : null;

    let issue = '';

    if (!product || !variant || amount === null) {
      issue = 'Product information is unavailable.';
    } else if (stock === null) {
      issue = 'Current inventory could not be confirmed.';
    } else if (stock === 0) {
      issue = 'This fragrance is currently out of stock.';
    } else if (
      !Number.isSafeInteger(line.quantity) ||
      line.quantity < 1 ||
      line.quantity > maximum
    ) {
      issue = `Reduce the quantity to ${maximum} or fewer.`;
    }

    return {
      line,
      product,
      variant,
      stock,
      maximum,
      amount,
      issue,
    };
  });

  const subtotal = rows.reduce(
    (sum, row) => sum + (row.amount ?? 0),
    0,
  );

  const totalValid =
    Number.isSafeInteger(subtotal) &&
    subtotal >= 0 &&
    subtotal <= MAX_TOTAL_MINOR;

  const unavailable = rows.some(row => Boolean(row.issue));

  const checkingStock =
    saved.loading || saved.refreshing;

  const checkoutReady =
    customer.ready &&
    bag.length > 0 &&
    bag.length <= MAX_BAG_LINES &&
    !checkingStock &&
    !saved.error &&
    !unavailable &&
    totalValid;

  /* ===================================================
     SHARED SHOPPING BAG UPDATES

     Read the current store quantity at the moment
     of pressing, not a stale rendered quantity.
  =================================================== */

  function updateQuantity(
    variantId: string,
    variant: ProductVariant | undefined,
    adjustment: -1 | 1,
  ) {
    if (
      busy ||
      request.current ||
      !customer.ready
    ) {
      return;
    }

    const current = useShop.getState().bag.find(
      item => item.variantId === variantId,
    );

    if (!current) return;

    clearError();

    if (adjustment === 1) {
      if (checkingStock || saved.error) {
        reportError(
          'Refresh availability before increasing this quantity.',
          'Stock not confirmed',
        );

        return;
      }

      const maximum = maximumOrderQuantity(
        variant,
        MAX_QUANTITY,
      );

      if (current.quantity >= maximum) {
        reportError(
          maximum === 0
            ? 'This fragrance is unavailable.'
            : `Only ${maximum} bottle(s) can currently be ordered.`,
          'Stock limit reached',
        );

        return;
      }
    }

    const next = current.quantity + adjustment;

    const success = setQuantity(
      variantId,
      next,
      variant,
    );

    if (!success) {
      reportError(
        'This quantity could not be saved. Review the current availability.',
        'Bag not updated',
      );

      return;
    }

    if (next === 0) {
      showMobileToast({
        kind: 'success',
        title: 'Removed from bag',
        message: `${current.name} has been removed.`,
      });
    }

    /*
     * Normal + and - actions update quantities and
     * totals immediately without showing a toast
     * for every individual button press.
     */
  }

  function removeProduct(variantId: string) {
    if (
      busy ||
      request.current ||
      !customer.ready
    ) {
      return;
    }

    const current = useShop.getState().bag.find(
      item => item.variantId === variantId,
    );

    if (!current) return;

    remove(variantId);
    clearError();

    if (
      useShop.getState().bag.some(
        item => item.variantId === variantId,
      )
    ) {
      reportError(
        'The fragrance could not be removed.',
        'Bag not updated',
      );

      return;
    }

    showMobileToast({
      kind: 'success',
      title: 'Removed from bag',
      message: `${current.name} has been removed.`,
    });
  }

  function reduceToAvailable(
    variantId: string,
    variant: ProductVariant | undefined,
  ) {
    if (
      busy ||
      request.current ||
      !customer.ready ||
      checkingStock ||
      saved.error
    ) {
      return;
    }

    const maximum = maximumOrderQuantity(
      variant,
      MAX_QUANTITY,
    );

    const current = useShop.getState().bag.find(
      item => item.variantId === variantId,
    );

    if (
      !current ||
      maximum < 1 ||
      maximum >= current.quantity
    ) {
      return;
    }

    if (setQuantity(variantId, maximum, variant)) {
      clearError();

      showMobileToast({
        kind: 'success',
        title: 'Quantity updated',
        message: `${current.name}: ${maximum} bottle(s) selected.`,
      });
    } else {
      reportError(
        'Unable to adjust this quantity.',
        'Bag not updated',
      );
    }
  }

  async function refreshAvailability() {
    if (busy || request.current) return;

    clearError();

    try {
      const results = await saved.refresh();

      if (
        results.some(
          result => result.isError || !result.data,
        )
      ) {
        reportError(
          'Some product information is unavailable. Review your shopping bag.',
          'Availability not confirmed',
        );

        return;
      }

      if (focused.current) {
        showMobileToast({
          kind: 'success',
          title: 'Availability refreshed',
          message: 'Current product prices and stock have been loaded.',
        });
      }
    } catch {
      if (focused.current) {
        reportError(
          'Unable to refresh product information. Try again.',
          'Refresh unsuccessful',
        );
      }
    }
  }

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

     Editing the bag does not silently create a second
     enquiry after an order reference has been saved.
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
    setCanResend(false);
    setNotice('');
    clearError();

    showMobileToast({
      kind: 'info',
      title: 'New order request',
      message:
        'Review your selections before creating a separate request.',
    });
  }

  /* ===================================================
     REOPEN AN EXISTING SAVED ORDER

     Do not create a new enquiry or allocate another
     request key when WhatsApp is opened again.

     This sends the previously recorded order link,
     not a newly priced or approved order.
  =================================================== */

  async function reopenSavedRequest() {
    if (
      request.current ||
      busy ||
      !lastEnquiry ||
      !canResend ||
      lastEnquiry.status === 'cancelled' ||
      lastEnquiry.status === 'confirmed'
    ) {
      return;
    }

    clearError();

    const controller = new AbortController();

    request.current = controller;
    setBusy(true);

    const timer = setTimeout(
      () => controller.abort(),
      30_000,
    );

    try {
      await assertOrderIdentity(viewer);

      const number = await getOrderingNumber(
        controller.signal,
      );

      await assertOrderIdentity(viewer);

      if (
        controller.signal.aborted ||
        !focused.current
      ) {
        return;
      }

      const message = buildOrderRequestMessage(
        lastEnquiry.reference,
        resolveOrderSiteOrigin(),
      );

      await openWhatsApp(number, message);

      if (focused.current && !controller.signal.aborted) {
        reportSuccess(
          `Request ${lastEnquiry.reference} is already saved. Send its prepared link on WhatsApp.`,
          'Existing order ready',
        );
      }
    } catch {
      if (focused.current) {
        reportError(
          'Your order is still saved. Try opening its WhatsApp link again.',
          'WhatsApp could not open',
        );
      }
    } finally {
      clearTimeout(timer);

      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  /* ===================================================
     VERIFIED WHATSAPP CHECKOUT
  =================================================== */

  async function orderOnWhatsApp() {
    if (request.current || busy) {
      return;
    }

    clearError();
    setNotice('');

    if (lastEnquiry) {
      reportError(
        'Use the saved order link or explicitly start a separate request.',
        'Order already recorded',
      );

      return;
    }

    if (!checkoutReady) {
      reportError(
        'Review product availability and quantities before continuing.',
        'Review your shopping bag',
      );

      return;
    }

    const customerName = normalizeDisplayName(name);
    const customerPhone = clean(phone);
    const customerEmail = clean(email);
    const deliveryNote = clean(delivery);

    /* CONTACT VALIDATION */

    if (
      customerName.length < 2 ||
      customerName.length > 80
    ) {
      reportError(
        'Enter your full name.',
        'Contact details required',
      );

      return;
    }

    if (!customerPhone || !validDeliveryPhone(customerPhone)) {
      reportError(
        'Enter a valid phone number.',
        'Invalid phone number',
      );

      return;
    }

    if (
      customerEmail &&
      (
        customerEmail.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)
      )
    ) {
      reportError(
        'Enter a valid email address.',
        'Invalid email address',
      );

      return;
    }

    if (deliveryNote.length > MAX_DELIVERY_LENGTH) {
      reportError(
        `Delivery information must not exceed ${MAX_DELIVERY_LENGTH} characters.`,
        'Delivery details too long',
      );

      return;
    }

    const controller = new AbortController();

    request.current = controller;

    const timeout = setTimeout(
      () => controller.abort(),
      90_000,
    );

    const originalBag = JSON.stringify(bag);

    function canContinue() {
      return (
        !controller.signal.aborted &&
        focused.current
      );
    }

    function ensureUnchangedBag() {
      if (
        JSON.stringify(useShop.getState().bag) !== originalBag
      ) {
        throw new Error(
          'Your shopping bag has changed. Review your order again.',
        );
      }
    }

    setBusy(true);

    try {
      const orderSiteOrigin = resolveOrderSiteOrigin();

      /* VERIFY ACTIVE CUSTOMER SESSION */

      await assertOrderIdentity(viewer);

      if (!canContinue()) return;

      ensureUnchangedBag();

      /* REFRESH LIVE CATALOGUE PRODUCTS */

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

      const latest = new Map<string, Product | null>();

      for (
        let offset = 0;
        offset < unique.length;
        offset += 5
      ) {
        if (!canContinue()) {
          return;
        }

        const results = await Promise.all(
          unique
            .slice(offset, offset + 5)
            .map(async reference => ({
              reference,

              product: await findPublicProduct(
                reference,
                controller.signal,
              ),
            })),
        );

        if (!canContinue()) return;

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

      /* VERIFY STOCK, VARIANTS, QUANTITIES AND PRICES */

      let verifiedTotal = 0;
      let priceChanged = false;

      const verifiedLines: VerifiedLine[] = [];
      const selectedVariants = new Set<string>();

      for (const row of rows) {
        const product = latest.get(row.line.productId);

        const variant = product?.variants.find(
          item => item.id === row.line.variantId,
        );

        if (
          !product ||
          !variant ||
          variant.currency !== 'NGN' ||
          !Number.isSafeInteger(variant.priceMinor) ||
          variant.priceMinor < 0 ||
          !Number.isSafeInteger(row.line.quantity) ||
          row.line.quantity < 1 ||
          row.line.quantity > MAX_QUANTITY
        ) {
          throw new Error(
            `${row.line.name} is no longer available in your selected option.`,
          );
        }

        const stock = getStockQuantity(variant);

        const maximum = maximumOrderQuantity(
          variant,
          MAX_QUANTITY,
        );

        if (stock === null) {
          throw new Error(
            `Unable to confirm stock for ${row.line.name}. Refresh your bag.`,
          );
        }

        if (stock === 0) {
          throw new Error(
            `${row.line.name} is now out of stock. Remove it before continuing.`,
          );
        }

        if (row.line.quantity > maximum) {
          throw new Error(
            `Only ${maximum} bottle(s) of ${row.line.name} can currently be ordered. Reduce the selected quantity.`,
          );
        }

        if (selectedVariants.has(variant.id)) {
          throw new Error(
            'Your bag contains a repeated product variant.',
          );
        }

        selectedVariants.add(variant.id);

        if (variant.priceMinor !== row.variant?.priceMinor) {
          priceChanged = true;
        }

        const amount = variant.priceMinor * row.line.quantity;

        if (!Number.isSafeInteger(amount) || amount < 0) {
          throw new Error(
            'Unable to calculate the order total.',
          );
        }

        verifiedTotal += amount;

        if (
          !Number.isSafeInteger(verifiedTotal) ||
          verifiedTotal > MAX_TOTAL_MINOR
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

      if (priceChanged || verifiedTotal !== subtotal) {
        throw new Error(
          'One or more prices have changed. Review the updated amount and try again.',
        );
      }

      ensureUnchangedBag();

      /* RETRIEVE OWNER-CONFIGURED WHATSAPP CONTACT */

      const number = await getOrderingNumber(
        controller.signal,
      );

      if (!canContinue()) return;

      await assertOrderIdentity(viewer);

      ensureUnchangedBag();

      /* RETAIN THE SAME REQUEST KEY DURING RETRIES */

      const selectedItems = verifiedLines
        .map(line => ({
          variantId: line.variantId,
          quantity: line.quantity,
        }))
        .sort((a, b) =>
          a.variantId.localeCompare(b.variantId),
        );

      const fingerprint = JSON.stringify({
        viewer: viewer ?? 'guest',
        name: customerName,
        phone: customerPhone,
        email: customerEmail,
        delivery: deliveryNote,
        items: selectedItems,
      });

      if (attempt.current?.fingerprint !== fingerprint) {
        attempt.current = {
          fingerprint,
          key: randomUUID(),
        };
      }

      if (!canContinue()) return;

      /*
       * The database independently validates stock
       * and calculates the accepted order prices.
       */

      const enquiry = await createOrderEnquiry(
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

      /*
       * Keep a successful response even if the user
       * navigated away while the request was finishing.
       */

      setLastEnquiry(enquiry);
      setCanResend(false);

      setNotice(
        `Request ${enquiry.reference} has been recorded.`,
      );

      if (viewer) {
        void queryClient.invalidateQueries({
          queryKey: orderHistoryKey(viewer),
        });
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

      /* VERIFY DATABASE-RETURNED ITEMS AND PRICES */

      const verifiedByVariant = new Map(
        verifiedLines.map(line => [
          line.variantId,
          line,
        ]),
      );

      const returnedVariants = new Set<string>();

      const pricesMatch =
        enquiry.items.length === verifiedLines.length &&
        enquiry.items.every(item => {
          if (returnedVariants.has(item.variantId)) {
            return false;
          }

          returnedVariants.add(item.variantId);

          const expected = verifiedByVariant.get(
            item.variantId,
          );

          return (
            expected !== undefined &&
            expected.priceMinor === item.priceMinor &&
            expected.quantity === item.quantity
          );
        });

      if (!pricesMatch || enquiry.totalMinor !== verifiedTotal) {
        throw new Error(
          `Request ${enquiry.reference} was recorded, but its prices differ from your bag. WhatsApp has not been opened. Contact the store about this reference before submitting another request.`,
        );
      }

      setCanResend(true);

      if (!canContinue()) return;

      ensureUnchangedBag();

      await assertOrderIdentity(viewer);

      if (!canContinue()) return;

      /* PREPARE THE SAVED ORDER LINK */

      const orderMessage = buildOrderRequestMessage(
        enquiry.reference,
        orderSiteOrigin,
      );

      ensureUnchangedBag();

      await openWhatsApp(number, orderMessage);

      if (!controller.signal.aborted && focused.current) {
        reportSuccess(
          `Order ${enquiry.reference} is saved. Send the prepared link on WhatsApp and wait for Golden Rose to confirm availability and the amount payable.`,
          'Order request recorded',
        );
      }

      /*
       * Preserve the bag and reference.
       *
       * Opening WhatsApp is not proof of message
       * transmission, payment or fulfilment.
       */

    } catch (issue) {
      if (focused.current) {
        const message =
          controller.signal.aborted
            ? 'The request was cancelled or timed out. Retry the same request before creating another one.'
            : issue instanceof Error
              ? issue.message
              : 'Unable to prepare your order.';

        reportError(message);

        /*
         * Stock may have changed between the
         * catalogue check and database submission.
         * Refresh displayed prices and quantities.
         */

        if (!controller.signal.aborted) {
          void refreshSavedRef.current();
        }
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

  const addresses = deliveryProfile.data?.addresses ?? [];

  const totalQuantity = bag.reduce(
    (sum, line) => sum + line.quantity,
    0,
  );

  return (
    <Screen
      title="Shopping bag"
      subtitle={`${totalQuantity} ${
        totalQuantity === 1 ? 'item' : 'items'
      } selected`}
      refreshing={
        saved.refreshing ||
        (!!viewer && deliveryProfile.isRefetching)
      }
      onRefresh={() => {
        if (!busy) {
          void refreshAvailability();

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
            {lastEnquiry.status === 'confirmed'
              ? 'Reviewed product subtotal:'
              : 'Estimated product total:'}
            {' '}
            {formatPrice(lastEnquiry.totalMinor)}
          </Text>

          {canResend &&
            lastEnquiry.status !== 'confirmed' &&
            lastEnquiry.status !== 'cancelled' ? (
              <Button
                whatsapp
                disabled={busy}
                onPress={() => {
                  void reopenSavedRequest();
                }}
              >
                {busy
                  ? 'Opening WhatsApp...'
                  : 'Open saved order on WhatsApp'}
              </Button>
            ) : null}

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
              Keep your reference number. Guest enquiries
              are not automatically linked to an account.
            </Text>
          )}

          <Button
            secondary
            disabled={busy}
            onPress={startNewRequest}
          >
            Start a separate request
          </Button>

          <Text style={ui.small}>
            A separate request creates a new order.
            The existing request remains recorded.
          </Text>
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

      {/* SHOPPING BAG CONTENT */}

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
                  void refreshAvailability();
                }}
              >
                Refresh prices and availability
              </Button>
            </View>
          ) : null}

          {/* PRODUCT LINES */}

          {rows.map(({
            line,
            product,
            variant,
            stock,
            maximum,
            amount,
            issue,
          }) => {
            const increaseDisabled =
              busy ||
              !customer.ready ||
              checkingStock ||
              saved.error ||
              !variant ||
              line.quantity >= maximum;

            return (
              <View
                key={line.variantId}
                style={ui.panel}
              >
                <View style={ui.row}>
                  {product ? (
                    <Pressable
                      disabled={busy}
                      accessibilityRole="button"
                      accessibilityLabel={`View ${product.name}`}
                      onPress={() => openProduct(product)}
                      style={styles.thumbnail}
                    >
                      <ProductPhoto product={product} />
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

                        <Text
                          style={[
                            styles.stockText,
                            {
                              color:
                                stock === null || stock === 0
                                  ? palette.danger
                                  : palette.success,
                            },
                          ]}
                        >
                          {checkingStock
                            ? 'Checking availability...'
                            : stockStatusLabel(variant)}
                        </Text>
                      </>
                    ) : (
                      <Text style={ui.error}>
                        Availability not confirmed
                      </Text>
                    )}
                  </View>

                  <Pressable
                    disabled={busy || !customer.ready}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${line.name}`}
                    onPress={() => {
                      removeProduct(line.variantId);
                    }}
                    style={styles.iconButton}
                  >
                    <Trash2
                      size={20}
                      color={palette.danger}
                    />
                  </Pressable>
                </View>

                {/* INSTANT QUANTITY CONTROLS */}

                <View style={styles.lineFooter}>
                  <View style={styles.quantity}>
                    <Pressable
                      disabled={busy || !customer.ready}
                      accessibilityRole="button"
                      accessibilityLabel={`Decrease quantity of ${line.name}`}
                      style={styles.iconButton}
                      onPress={() => {
                        updateQuantity(
                          line.variantId,
                          variant,
                          -1,
                        );
                      }}
                    >
                      <Minus
                        size={18}
                        color={palette.text}
                      />
                    </Pressable>

                    <Text
                      style={styles.count}
                      accessibilityLabel={
                        `Selected quantity ${line.quantity}`
                      }
                    >
                      {line.quantity}
                    </Text>

                    <Pressable
                      disabled={increaseDisabled}
                      accessibilityRole="button"
                      accessibilityLabel={`Increase quantity of ${line.name}`}
                      accessibilityState={{
                        disabled: increaseDisabled,
                      }}
                      style={[
                        styles.iconButton,
                        increaseDisabled &&
                          styles.disabledControl,
                      ]}
                      onPress={() => {
                        updateQuantity(
                          line.variantId,
                          variant,
                          1,
                        );
                      }}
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

                {/* STOCK VALIDATION AND CORRECTION */}

                {issue ? (
                  <View style={styles.stockWarning}>
                    <Text
                      style={ui.error}
                      accessibilityLiveRegion="polite"
                    >
                      {issue}
                    </Text>

                    {maximum > 0 &&
                      line.quantity > maximum ? (
                        <Button
                          secondary
                          disabled={
                            busy ||
                            checkingStock ||
                            saved.error
                          }
                          onPress={() => {
                            reduceToAvailable(
                              line.variantId,
                              variant,
                            );
                          }}
                        >
                          {`Reduce to ${maximum}`}
                        </Button>
                      ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}

          {/* ORDER SUMMARY */}

          <View style={ui.panel}>
            <Text style={ui.sectionTitle}>
              Order summary
            </Text>

            <View style={styles.lineFooter}>
              <Text style={ui.muted}>
                Selected products
              </Text>

              <Text style={ui.price}>
                {totalQuantity}
              </Text>
            </View>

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

            {unavailable ? (
              <Text style={ui.error}>
                Correct unavailable product quantities
                before submitting your order.
              </Text>
            ) : null}

            <Text style={ui.muted}>
              Delivery charges and final availability
              will be confirmed by the store.
            </Text>

            <Button
              secondary
              disabled={busy || checkingStock}
              onPress={() => {
                void refreshAvailability();
              }}
            >
              {checkingStock
                ? 'Checking availability...'
                : 'Refresh stock and prices'}
            </Button>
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
                Your available account information is
                filled in automatically. Confirm your
                contact details before ordering.
              </Text>
            ) : (
              <>
                <Text style={ui.muted}>
                  Order as a guest or sign in to use
                  saved information and keep your order history.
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

            {viewer && deliveryProfile.isError ? (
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
                clearError();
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
                clearError();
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
                clearError();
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
                          onPress={() => selectAddress(address)}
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
              Use a saved address or enter different
              instructions for this request. Editing this
              field does not change your saved address.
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
                Your request is saved before WhatsApp
                opens. Send the order link and wait for
                Golden Rose to confirm the available
                products and final invoice before making
                a bank transfer.
              </Text>
            </View>
          </View>

          {error ? (
            <Text
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              style={ui.error}
            >
              {error}
            </Text>
          ) : null}

          {/* WHATSAPP CHECKOUT */}

          {!lastEnquiry ? (
            <Pressable
              disabled={busy || !checkoutReady}
              accessibilityRole="button"
              accessibilityState={{
                disabled: busy || !checkoutReady,
                busy,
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
                  : checkingStock
                    ? 'Checking availability...'
                    : 'Order on WhatsApp'}
              </Text>
            </Pressable>
          ) : (
            <Text style={ui.muted}>
              Your previous request is already saved.
              Use its WhatsApp link above or start a
              separate request.
            </Text>
          )}

          <Text style={ui.small}>
            Your full order is saved securely. WhatsApp
            contains the order reference and management
            link. No online payment is collected. Wait
            for the final invoice and bank-transfer
            instructions.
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
   ACCOUNT ISOLATION

   Remount checkout when the authenticated identity
   changes. This clears previous contact information,
   delivery selections and in-memory request state.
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

  disabledControl: {
    opacity: 0.4,
  },

  count: {
    minWidth: 28,
    textAlign: 'center',
    color: colors.text,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },

  stockText: {
    fontSize: 11,
    fontWeight: '600',
    lineHeight: 17,
  },

  stockWarning: {
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 12,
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
