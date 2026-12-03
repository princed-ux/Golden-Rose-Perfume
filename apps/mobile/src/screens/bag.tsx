import { SHOP_PATH } from '../lib/shopping-routes';

import { WhatsAppIcon } from '../components/whatsapp-icon';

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

import {
  useQueryClient,
} from '@tanstack/react-query';

import {
  Minus,
  Plus,
  Trash2,
  UserRound,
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
  colors,
  formatPrice,
  usePalette,
  useThemedStyles,
} from '../theme/brand';

import type {
  Product,
} from '../lib/catalogue';

function clean(value: string) {
  return value.replace(/\s+/g, ' ').trim();
}

type PrefillIdentity = {
  id: string;
  name: string;
  phone: string;
  email: string;
};

export default function BagScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const palette = usePalette();
  const ui = useUI();

  const styles =
    useThemedStyles(baseStyles);

  const customer = useCustomerSession();

  const bag = useShop(
    state => state.bag,
  );

  const setQuantity = useShop(
    state => state.setQuantity,
  );

  const remove = useShop(
    state => state.removeFromBag,
  );

  const saved = useSavedProducts(bag);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [delivery, setDelivery] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const request =
    useRef<AbortController | null>(null);

  const focused = useRef(false);

  const previousIdentity =
    useRef<PrefillIdentity | null>(null);

  /* =====================================================
     AUTOMATIC CUSTOMER DETAILS
  ===================================================== */

  useEffect(() => {
    if (!customer.ready) return;

    const current: PrefillIdentity = {
      id: customer.user?.id ?? 'guest',
      name: customer.displayName,
      phone: customer.user?.phone ?? '',
      email: customer.user?.email ?? '',
    };

    const previous =
      previousIdentity.current;

    if (!previous) {
      setName(value => value || current.name);
      setPhone(value => value || current.phone);
      setEmail(value => value || current.email);
    } else if (previous.id !== current.id) {
      /*
       * Do not retain another customer's
       * contact or delivery information.
       */
      request.current?.abort();

      setName(current.name);
      setPhone(current.phone);
      setEmail(current.email);
      setDelivery('');
      setError('');
    } else {
      /*
       * Update account-derived values without
       * overwriting manually edited fields.
       */
      setName(value =>
        !value || value === previous.name
          ? current.name
          : value,
      );

      setPhone(value =>
        !value || value === previous.phone
          ? current.phone
          : value,
      );

      setEmail(value =>
        !value || value === previous.email
          ? current.email
          : value,
      );
    }

    previousIdentity.current = current;
  }, [
    customer.ready,
    customer.user?.id,
    customer.user?.phone,
    customer.user?.email,
    customer.displayName,
  ]);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;

      return () => {
        focused.current = false;
        request.current?.abort();
      };
    }, []),
  );

  /* =====================================================
     CART CALCULATIONS
  ===================================================== */

  const rows = bag.map(line => {
    const product =
      saved.products.get(line.productId);

    const variant =
      product?.variants.find(
        item => item.id === line.variantId,
      );

    const amount = variant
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
    (sum, row) => sum + (row.amount ?? 0),
    0,
  );

  const totalValid =
    Number.isSafeInteger(subtotal) &&
    subtotal >= 0;

  const unavailable = rows.some(
    row =>
      !row.product ||
      !row.variant ||
      row.amount === null,
  );

  const checkoutReady =
    customer.ready &&
    bag.length > 0 &&
    !saved.loading &&
    !saved.error &&
    !unavailable &&
    totalValid;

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

  /* =====================================================
     VERIFIED WHATSAPP CHECKOUT
  ===================================================== */

  async function orderOnWhatsApp() {
    if (
      request.current ||
      !checkoutReady
    ) {
      return;
    }

    setError('');

    const customerName =
      normalizeDisplayName(name);

    const customerPhone = clean(phone);
    const customerEmail = clean(email);
    const deliveryNote = clean(delivery);

    const phoneDigits =
      customerPhone.replace(/\D/g, '');

    if (customerName.length < 2) {
      setError('Enter your full name.');
      return;
    }

    if (
      !/^\+?[\d\s()-]+$/.test(customerPhone) ||
      phoneDigits.length < 7 ||
      phoneDigits.length > 15
    ) {
      setError('Enter a valid phone number.');
      return;
    }

    if (
      customerEmail &&
      (
        customerEmail.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
          customerEmail,
        )
      )
    ) {
      setError('Enter a valid email address.');
      return;
    }

    if (deliveryNote.length > 500) {
      setError('Delivery information is too long.');
      return;
    }

    const controller = new AbortController();

    request.current = controller;

    const timeout = setTimeout(
      () => controller.abort(),
      60_000,
    );

    const initialIdentity =
      customer.user?.id ?? 'guest';

    setBusy(true);

    try {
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
        if (controller.signal.aborted) {
          throw new Error('Request cancelled.');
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

      let verifiedTotal = 0;
      let priceChanged = false;

      const descriptions: string[] = [];

      for (const row of rows) {
        const product = latest.get(
          row.line.productId,
        );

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

        const option = variant.sizeMl
          ? ` (${variant.sizeMl} ml)`
          : '';

        const sku = variant.sku
          ? ` — SKU: ${clean(variant.sku)}`
          : '';

        descriptions.push(
          `${descriptions.length + 1}. ${clean(product.name)}${option}${sku}\n` +
          `${row.line.quantity} × ${formatPrice(variant.priceMinor)} = ${formatPrice(amount)}`,
        );
      }

      if (
        !Number.isSafeInteger(verifiedTotal) ||
        verifiedTotal < 0
      ) {
        throw new Error(
          'Unable to verify your order total.',
        );
      }

      if (
        priceChanged ||
        verifiedTotal !== subtotal
      ) {
        throw new Error(
          'One or more prices have changed. Review the updated amount and try again.',
        );
      }

      if (
        JSON.stringify(useShop.getState().bag) !==
        JSON.stringify(bag)
      ) {
        throw new Error(
          'Your shopping bag has changed. Review your order again.',
        );
      }

      const number =
        await getOrderingNumber(
          controller.signal,
        );

      if (
        controller.signal.aborted ||
        !focused.current ||
        previousIdentity.current?.id !==
          initialIdentity
      ) {
        return;
      }

      const orderMessage = [
        'Hello Golden Rose Perfume.',
        'I would like to order the following fragrances:',

        `Customer: ${customerName}`,
        `Phone: ${customerPhone}`,

        customerEmail
          ? `Email: ${customerEmail}`
          : '',

        ...descriptions,

        `Estimated product total: ${formatPrice(verifiedTotal)}`,

        deliveryNote
          ? `Delivery: ${deliveryNote}`
          : '',

        'Please confirm availability, delivery and payment details.',
      ]
        .filter(Boolean)
        .join('\n\n');

      await openWhatsApp(
        number,
        orderMessage,
      );
    } catch (issue) {
      if (focused.current) {
        setError(
          controller.signal.aborted
            ? 'The request was cancelled or timed out. Please try again.'
            : issue instanceof Error
              ? issue.message
              : 'Unable to prepare your order.',
        );
      }
    } finally {
      clearTimeout(timeout);
      request.current = null;
      setBusy(false);
    }
  }

  /* =====================================================
     BAG INTERFACE
  ===================================================== */

  return (
    <Screen
      title="Shopping bag"
      subtitle={
        `${bag.reduce(
          (sum, line) => sum + line.quantity,
          0,
        )} items selected`
      }
      refreshing={saved.refreshing}
      onRefresh={() => {
        if (!busy) {
          void saved.refresh();
        }
      }}
    >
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

            {customer.user ? (
              <Text style={ui.muted}>
                Your available account information
                has been filled in automatically.
                Confirm the details before ordering.
              </Text>
            ) : (
              <>
                <Text style={ui.muted}>
                  Enter your details to order as a guest,
                  or sign in to use your saved information.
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

            <Text style={styles.label}>
              Full name
            </Text>

            <TextInput
              style={ui.input}
              value={name}
              onChangeText={setName}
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
              onChangeText={setPhone}
              editable={!busy}
              keyboardType="phone-pad"
              autoComplete="tel"
              accessibilityLabel="Phone number"
              maxLength={32}
              placeholder="Your phone number"
              placeholderTextColor={palette.muted}
            />

            <Text style={styles.label}>
              Email (optional)
            </Text>

            <TextInput
              style={ui.input}
              value={email}
              onChangeText={setEmail}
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

            <Text style={styles.label}>
              Delivery details (optional)
            </Text>

            <TextInput
              style={[
                ui.input,
                { minHeight: 100 },
              ]}
              value={delivery}
              onChangeText={setDelivery}
              editable={!busy}
              multiline
              textAlignVertical="top"
              accessibilityLabel="Delivery information"
              maxLength={500}
              placeholder="Delivery address or collection instructions"
              placeholderTextColor={palette.muted}
            />
          </View>

          {error ? (
            <Text
              accessibilityLiveRegion="polite"
              style={ui.error}
            >
              {error}
            </Text>
          ) : null}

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
                : 'Order on WhatsApp'}
            </Text>
          </Pressable>

          <Text style={ui.small}>
            Your contact information and selected
            products will be included in the WhatsApp
            message. An order request is not a payment
            confirmation or an official receipt.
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
