
'use client';

import {
  ActionButton,
} from '@/src/components/action-feedback';

import Link from 'next/link';

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';

import {
  AlertCircle,
  MessageCircle,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
} from 'lucide-react';

import {
  formatPrice,
  UUID,
  type CatalogProduct,
  type CatalogVariant,
} from '@/src/lib/golden-rose/contracts';

import {
  MAX_BAG_LINES,
  MAX_QUANTITY,
  resolveBag,
  setBagQuantity,
  type BagLine,
} from '@/src/lib/customer/bag';

import {
  useShoppingBag,
} from './use-shopping-bag';

import {
  prepareCheckout,
} from '@/app/checkout/actions';

import {
  loadBagProducts,
} from '@/app/account/shopping-actions';

/* =========================================================
   GOLDEN ROSE PERFUME
   SHOPPING BAG AND WHATSAPP CHECKOUT

   Features:
   - Stock-aware quantities
   - Stable catalogue lookup
   - Immediate price calculations
   - Account-aware shopping bag
   - Existing customer bag synchronization
   - Secure request identifiers
   - Duplicate submission protection
   - Existing WhatsApp enquiry creation
========================================================= */

interface CustomerProfile {

  name: string;

  email: string | null;

}

interface CheckoutFormProps {

  lines: BagLine[];

  profile: CustomerProfile | null;

  configured: boolean;

  contactUnavailable: boolean;

  disabled: boolean;

}

type StockVariant =

  CatalogVariant & {

    availableQuantity?: unknown;

  };

type PreparedOrder = {

  href: string;

  totalMinor: number;

  reference: string;

  snapshot: string;

};

/* =========================================================
   VALIDATE AUTHORITATIVE CATALOGUE STOCK
========================================================= */

function readAvailableStock(
  variant: CatalogVariant,
): number | null {

  const quantity =

    (variant as StockVariant)
      .availableQuantity;

  if (

    typeof quantity !== 'number' ||

    !Number.isSafeInteger(quantity) ||

    quantity < 0

  ) {

    return null;

  }

  return quantity;

}

/* =========================================================
   SECURE CLIENT REQUEST IDENTIFIER

   Generate a standard UUID.

   Reuse the same identifier when retrying an
   unchanged order request.

   Never replace an existing request identifier
   merely because a network request failed.
========================================================= */

function createRequestKey(): string {

  const provider =
    globalThis.crypto;

  if (!provider) {

    throw new Error(
      'Secure order initialization is unavailable.',
    );

  }

  if (

    typeof provider.randomUUID ===
      'function'

  ) {

    const id =
      provider.randomUUID();

    if (
      UUID.test(id)
    ) {

      return id;

    }

  }

  if (

    typeof provider.getRandomValues !==
      'function'

  ) {

    throw new Error(
      'Secure order initialization is unavailable.',
    );

  }

  const bytes =

    provider.getRandomValues(
      new Uint8Array(16),
    );

  bytes[6] =
    (bytes[6] & 0x0f) | 0x40;

  bytes[8] =
    (bytes[8] & 0x3f) | 0x80;

  const hex =

    Array.from(

      bytes,

      value =>

        value.toString(16)
          .padStart(2, '0'),

    ).join('');

  const id = [

    hex.slice(0, 8),

    hex.slice(8, 12),

    hex.slice(12, 16),

    hex.slice(16, 20),

    hex.slice(20, 32),

  ].join('-');

  if (
    !UUID.test(id)
  ) {

    throw new Error(
      'Unable to initialize an order reference.',
    );

  }

  return id;

}

/* =========================================================
   WHATSAPP CHECKOUT FORM
========================================================= */

function CheckoutForm({

  lines,

  profile,

  configured,

  contactUnavailable,

  disabled,

}: CheckoutFormProps) {

  const [pending, setPending] =
    useState(false);

  const [error, setError] =
    useState('');

  const submitting =
    useRef(false);

  const requestRef =

    useRef<{

      fingerprint: string;

      key: string;

    } | null>(null);

  const [prepared, setPrepared] =

    useState<PreparedOrder | null>(
      null,
    );

  const snapshot =

    JSON.stringify(lines);

  /* =====================================================
     PREPARE ORDER

     Keep the existing two-step flow:

     1. Save and verify the order request.
     2. Open WhatsApp with the prepared management link.
  ===================================================== */

  async function submit(

    event: FormEvent<HTMLFormElement>,

  ) {

    event.preventDefault();

    if (

      submitting.current ||

      pending ||

      disabled ||

      !configured

    ) {

      return;

    }

    submitting.current = true;

    setPending(true);

    setPrepared(null);

    setError('');

    try {

      const data =
        new FormData(
          event.currentTarget,
        );

      data.set(
        'bag',
        snapshot,
      );

      /*
       * Normalize customer fields so equivalent
       * attempts reuse the same request key.
       */

      for (
        const key of [
          'name',
          'phone',
          'email',
          'delivery',
        ]
      ) {

        const value =
          data.get(key);

        if (
          typeof value === 'string'
        ) {

          data.set(
            key,
            value.trim(),
          );

        }

      }

      const fingerprint =

        JSON.stringify(

          [...data.entries()]

            .filter(
              ([key]) =>
                key !== 'requestKey',
            )

            .sort(

              ([left], [right]) =>

                left.localeCompare(right),

            ),

        );

      if (

        !requestRef.current ||

        requestRef.current.fingerprint !==
          fingerprint

      ) {

        requestRef.current = {

          fingerprint,

          key:
            createRequestKey(),

        };

      }

      /*
       * The same valid request key must be used
       * for retries of an unchanged submission.
       */

      data.set(

        'requestKey',

        requestRef.current.key,

      );

      const result =

        await prepareCheckout(data);

      if (

        typeof result.href === 'string' &&

        typeof result.reference === 'string' &&

        typeof result.totalMinor === 'number' &&

        Number.isSafeInteger(
          result.totalMinor,
        )

      ) {

        setPrepared({

          href:
            result.href,

          totalMinor:
            result.totalMinor,

          reference:
            result.reference,

          snapshot,

        });

      } else {

        setError(

          result.error ??

          'The message could not be prepared.',

        );

      }

    } catch (issue) {

      setError(

        issue instanceof Error &&

        issue.message ===
          'Secure order initialization is unavailable.'

          ? 'Open Golden Rose using its secure HTTPS website and try again.'

          : 'The order request could not be prepared. Your bag is saved. Please try again.',

      );

    } finally {

      submitting.current = false;

      setPending(false);

    }

  }

  /* =====================================================
     CHECKOUT FORM PRESENTATION
  ===================================================== */

  return (

    <section

      className="gr-bag-panel min-w-0"

      aria-labelledby="whatsapp-heading"

    >

      <h2 id="whatsapp-heading">

        Checkout on WhatsApp

      </h2>

      <p>

        Prepare your order request and send its link
        through WhatsApp. Golden Rose will confirm
        available products, delivery and the final invoice.

      </p>

      {contactUnavailable ? (

        <p role="alert">

          WhatsApp checkout is temporarily unavailable.
          Your shopping bag is safe. Please try again.

        </p>

      ) : (

        !configured && (

          <p role="status">

            The store has not configured an active
            WhatsApp checkout contact yet.

          </p>

        )

      )}

      {disabled && (

        <div

          className="mb-4 flex items-start gap-2 rounded-lg border border-[var(--gr-theme-border)] p-3 text-sm"

          role="status"

        >

          <AlertCircle

            size={18}

            className="mt-0.5 shrink-0"

          />

          <span>

            Check the availability and quantities
            in your shopping bag before continuing.

          </span>

        </div>

      )}

      <form

        className="gr-bag-form min-w-0"

        onSubmit={submit}

        onChange={() => {

          setPrepared(null);

          setError('');

        }}

        aria-busy={pending}

      >

        <fieldset

          disabled={

            pending ||

            disabled ||

            !configured

          }

          className="gr-bag-form min-w-0"

        >

          {/* CUSTOMER NAME */}

          <label>

            Name

            <input

              name="name"

              autoComplete="name"

              defaultValue={profile?.name}

              required

              maxLength={120}

            />

          </label>

          {/* CUSTOMER PHONE */}

          <label>

            Phone number

            <input

              name="phone"

              type="tel"

              autoComplete="tel"

              required

              maxLength={30}

            />

          </label>

          {/* OPTIONAL EMAIL */}

          <label>

            Email (optional)

            <input

              name="email"

              type="email"

              autoComplete="email"

              defaultValue={profile?.email ?? ''}

              maxLength={254}

            />

          </label>

          {/* OPTIONAL DELIVERY DETAILS */}

          <label>

            Delivery details (optional)

            <textarea

              name="delivery"

              rows={3}

              maxLength={240}

            />

          </label>

          {/* SAVE ORDER REQUEST */}

          <ActionButton

            pending={pending}

            pendingLabel="Preparing order…"

            type="submit"

            className="gr-bag-primary w-full"

          >

            {pending

              ? 'Preparing your order…'

              : 'Prepare WhatsApp order'

            }

          </ActionButton>

        </fieldset>

      </form>

      {/* CHECKOUT ERROR */}

      {error && (

        <div

          role="alert"

          className="mt-4 rounded-lg border border-[#e5b6b6] bg-[#fff1f1] p-4 text-sm text-[#922c2c]"

        >

          {error}

        </div>

      )}

      {/* SUCCESSFUL SAVED ORDER */}

      {!disabled &&

        prepared?.snapshot === snapshot && (

          <div className="gr-bag-prepared min-w-0">

            <p role="status">

              Order request{' '}

              <strong>

                {prepared.reference}

              </strong>

              {' '}saved successfully.

            </p>

            <div className="flex flex-wrap items-center justify-between gap-3">

              <span>

                Current estimated item total

              </span>

              <strong>

                {

                  formatPrice(
                    prepared.totalMinor,
                  )

                }

              </strong>

            </div>

            <a

              className="gr-bag-primary w-full"

              href={prepared.href}

              target="_blank"

              rel="noopener noreferrer"

            >

              <MessageCircle

                size={18}

                aria-hidden="true"

              />

              Open WhatsApp

            </a>

            <p>

              Send the prepared message to Golden Rose.
              The store will review your selected products
              and send the final invoice before requesting
              a bank transfer.

            </p>

            <p className="text-xs">

              Your order request is not a paid order.
              Opening WhatsApp alone does not send the
              message or reserve inventory.

            </p>

            {profile && (

              <Link

                href="/account/orders"

                className="text-link"

              >

                View my order enquiries

              </Link>

            )}

          </div>

        )}

    </section>

  );

}

/* =========================================================
   SHARED SHOPPING BAG PROPS
========================================================= */

export interface ShoppingBagScreenProps {

  checkout?: boolean;

  configured?: boolean;

  contactUnavailable?: boolean;

  profile?: CustomerProfile | null;

  /*
   * Preserve shopping navigation inside the
   * signed-in customer account.
   */

  account?: boolean;

}

/* =========================================================
   SHOPPING BAG SCREEN
========================================================= */

export function ShoppingBagScreen({

  checkout = false,

  configured = false,

  contactUnavailable = false,

  profile = null,

  account = false,

}: ShoppingBagScreenProps) {

  /* =====================================================
     ACCOUNT-AWARE NAVIGATION
  ===================================================== */

  const collectionHref =

    account

      ? '/account/shop'

      : '/shop';

  const bagHref =

    account

      ? '/account/shop?view=bag'

      : '/cart';

  const checkoutHref =

    account

      ? '/account/shop?view=checkout'

      : '/checkout';

  const productHref = (

    slug: string,

  ) =>

    account

      ? `/account/shop?product=${encodeURIComponent(slug)}`

      : `/shop/${encodeURIComponent(slug)}`;

  /* =====================================================
     EXISTING CUSTOMER SHOPPING BAG
  ===================================================== */

  const {

    ready,

    lines,

    unavailable: syncUnavailable,

    deviceOnly,

    pending,

    update,

    error,

    retry,

  } = useShoppingBag();

  /* =====================================================
     STABLE PRODUCT LOOKUP KEY

     IMPORTANT FIX:

     Do not use the complete bag, including quantity,
     as the catalogue lookup dependency.

     Product information is fetched by unique variant
     identifiers. Increasing a quantity does not require
     another product lookup.

     Example:

       1 bottle -> 2 bottles

     The selected variant identifier remains identical.
     Only the local total changes.
  ===================================================== */

  const productRequest =

    ready &&

    !syncUnavailable &&

    lines.length

      ? JSON.stringify(

          Array.from(

            new Set(

              lines.map(

                line =>
                  line.variantId,

              ),

            ),

          )

            .sort()

            .map(

              variantId => ({

                variantId,

                quantity: 1,

              }),

            ),

        )

      : '';

  const [request, setRequest] =
    useState(0);

  const catalogueKey =

    productRequest +

    ':' +

    request;

  const [catalogue, setCatalogue] =

    useState<{

      key: string;

      products: CatalogProduct[] | null;

    }>();

  /* =====================================================
     RETRIEVE CURRENT PRODUCT DATA

     This effect no longer runs after every
     quantity increase or decrease.
  ===================================================== */

  useEffect(() => {

    if (!productRequest) {

      return;

    }

    let current = true;

    const finish = (

      products: CatalogProduct[] | null,

    ) => {

      if (current) {

        setCatalogue({

          key:
            catalogueKey,

          products,

        });

      }

    };

    loadBagProducts(

      productRequest,

    ).then(

      finish,

      () => finish(null),

    );

    return () => {

      current = false;

    };

  }, [

    catalogueKey,

    productRequest,

  ]);

  const products =

    catalogue?.key === catalogueKey

      ? catalogue.products

      : undefined;

  /*
   * Calculate totals from the latest bag quantities
   * and the existing verified product information.
   */

  const resolved =

    products

      ? resolveBag(

          lines,

          products,

        )

      : null;

  /* =====================================================
     CURRENT STOCK BY VARIANT
  ===================================================== */

  const stockByVariant =

    new Map<string, number | null>();

  if (products) {

    for (
      const product of products
    ) {

      for (
        const variant of product.variants
      ) {

        stockByVariant.set(

          variant.id,

          readAvailableStock(
            variant,
          ),

        );

      }

    }

  }

  function stockFor(

    variantId: string,

  ): number | null {

    return (

      stockByVariant.get(
        variantId,
      ) ?? null

    );

  }

  /* =====================================================
     CHANGE A QUANTITY

     Recalculate using the existing product price.

     Increasing is limited by the current available
     stock and the existing per-variant order limit.

     Decreasing remains possible even if stock has
     changed since the product was added.
  ===================================================== */

  function adjustQuantity(

    variantId: string,

    adjustment: number,

  ) {

    const stock =
      stockFor(variantId);

    if (

      adjustment > 0 &&

      stock === null

    ) {

      return;

    }

    const maximum =

      stock === null

        ? 0

        : Math.min(

            MAX_QUANTITY,

            stock,

          );

    void update(

      current => {

        const selected =

          current.find(

            line =>

              line.variantId === variantId,

          );

        if (!selected) {

          return current;

        }

        const next =

          selected.quantity +

          adjustment;

        if (next < 1) {

          return current;

        }

        if (

          adjustment > 0 &&

          next > maximum

        ) {

          return current;

        }

        return setBagQuantity(

          current,

          variantId,

          next,

        );

      },

      variantId,

    );

  }

  /* =====================================================
     REMOVE PRODUCT
  ===================================================== */

  function removeProduct(

    variantId: string,

  ) {

    void update(

      current =>

        setBagQuantity(

          current,

          variantId,

          0,

        ),

      variantId,

    );

  }

  /* =====================================================
     INITIAL BAG LOADING
  ===================================================== */

  if (!ready) {

    return (

      <p

        className="gr-bag-panel"

        role="status"

      >

        Loading your shopping bag…

      </p>

    );

  }

  /* =====================================================
     ACCOUNT SYNCHRONIZATION FAILURE
  ===================================================== */

  if (syncUnavailable) {

    return (

      <section

        className="gr-bag-panel"

        role="status"

      >

        <p>

          Your shopping bag could not be synced.
          Items saved on this device will be kept.

        </p>

        <ActionButton

          type="button"

          className="gr-bag-primary"

          onClick={retry}

        >

          Try again

        </ActionButton>

      </section>

    );

  }

  /* =====================================================
     EMPTY SHOPPING BAG
  ===================================================== */

  if (!lines.length) {

    return (

      <section className="gr-bag-panel gr-bag-empty">

        <ShoppingBag

          size={28}

          aria-hidden="true"

        />

        <h2>

          Your bag is empty.

        </h2>

        {deviceOnly && (

          <p role="status">

            Your bag is saved on this device.
            Account sync is temporarily unavailable.

          </p>

        )}

        <Link

          href={collectionHref}

          className="gr-bag-primary"

        >

          Explore fragrances

        </Link>

      </section>

    );

  }

  /* =====================================================
     INITIAL PRODUCT LOOKUP

     This is shown for an initial or changed product
     selection, not ordinary quantity changes.
  ===================================================== */

  if (products === undefined) {

    return (

      <p

        className="gr-bag-panel"

        role="status"

      >

        Checking product prices and availability…

      </p>

    );

  }

  /* =====================================================
     PRODUCT LOOKUP FAILURE
  ===================================================== */

  if (!resolved) {

    return (

      <section

        className="gr-bag-panel"

        role="alert"

      >

        <p>

          Product information is temporarily
          unavailable. Your shopping bag is saved.

        </p>

        <ActionButton

          type="button"

          className="gr-bag-primary"

          onClick={() =>

            setRequest(
              value => value + 1,
            )

          }

        >

          Try again

        </ActionButton>

      </section>

    );

  }

  /* =====================================================
     RESOLVED PRODUCTS AND TOTALS
  ===================================================== */

  const {

    items,

    unavailable,

    totalMinor,

  } = resolved;

  const unknownStock =

    items.some(

      item =>

        stockFor(item.variantId) === null,

    );

  const excessiveQuantity =

    items.some(

      item => {

        const stock =
          stockFor(item.variantId);

        return (

          stock !== null &&

          item.quantity >

            Math.min(
              stock,
              MAX_QUANTITY,
            )

        );

      },

    );

  const canCheckout =

    items.length > 0 &&

    lines.length <= MAX_BAG_LINES &&

    unavailable.length === 0 &&

    !unknownStock &&

    !excessiveQuantity &&

    !pending &&

    totalMinor !== null;

  const totalQuantity =

    lines.reduce(

      (sum, line) =>

        sum + line.quantity,

      0,

    );

  /* =====================================================
     SHOPPING BAG PRESENTATION
  ===================================================== */

  return (

    <div className="gr-bag-grid min-w-0">

      <section

        className="gr-bag-panel min-w-0"

        aria-labelledby="bag-items"

        aria-busy={pending}

      >

        {/* BAG HEADER */}

        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">

          <h2 id="bag-items">

            Selected fragrances

          </h2>

          <span className="text-sm text-[var(--gr-theme-muted)]">

            {totalQuantity}

            {' '}

            {

              totalQuantity === 1

                ? 'item'

                : 'items'

            }

          </span>

        </div>

        {/* EXISTING DEVICE STORAGE FEEDBACK */}

        {deviceOnly && (

          <p role="status">

            Your bag is saved on this device.
            Account sync is temporarily unavailable.

          </p>

        )}

        {error && (

          <p

            role="alert"

            className="text-sm"

          >

            {error}

          </p>

        )}

        {/* SELECTED PRODUCT LINES */}

        {items.map(item => {

          const stock =

            stockFor(
              item.variantId,
            );

          const maximum =

            stock === null

              ? 0

              : Math.min(

                  stock,

                  MAX_QUANTITY,

                );

          const exceedsStock =

            stock !== null &&

            item.quantity > maximum;

          return (

            <article

              className="gr-bag-item min-w-0"

              key={item.variantId}

            >

              <div className="min-w-0">

                {/* PRODUCT DETAILS */}

                <Link

                  href={productHref(item.slug)}

                  className="gr-bag-item-name break-words"

                >

                  {item.name}

                </Link>

                <p className="break-words">

                  {

                    [

                      item.sizeMl

                        ? item.sizeMl + ' ml'

                        : '',

                      item.sku,

                    ]

                      .filter(Boolean)

                      .join(' · ')

                  }

                </p>

                <p>

                  {

                    formatPrice(
                      item.priceMinor,
                    )

                  }

                  {' '}each

                </p>

                {/* LIVE CATALOGUE STOCK STATUS */}

                <p

                  className={`mt-2 text-xs font-medium ${
                    stock === null

                      ? 'text-[var(--gr-theme-muted)]'

                      : exceedsStock

                        ? 'text-[#b43a3a]'

                        : 'text-[#32714a]'
                  }`}

                >

                  {

                    stock === null

                      ? 'Stock availability unconfirmed'

                      : stock === 0

                        ? 'Out of stock'

                        : exceedsStock

                          ? `Only ${stock} available — reduce quantity`

                          : `${stock} available`

                  }

                </p>

              </div>

              {/* LINE TOTAL AND QUANTITY */}

              <div className="min-w-0">

                <p className="font-semibold">

                  {

                    formatPrice(

                      item.priceMinor *

                      item.quantity,

                    )

                  }

                </p>

                {checkout ? (

                  <p>

                    Quantity {item.quantity}

                  </p>

                ) : (

                  <div className="grid gap-3">

                    <div className="gr-bag-quantity flex-wrap!">

                      <ActionButton

                        type="button"

                        disabled={

                          pending ||

                          item.quantity <= 1

                        }

                        onClick={() =>

                          adjustQuantity(

                            item.variantId,

                            -1,

                          )

                        }

                        aria-label={

                          'Decrease quantity of ' +

                          item.name

                        }

                      >

                        <Minus size={16} />

                      </ActionButton>

                      <span

                        aria-label="Quantity"

                        aria-live="polite"

                        className="min-w-7 text-center font-semibold tabular-nums"

                      >

                        {item.quantity}

                      </span>

                      <ActionButton

                        type="button"

                        disabled={

                          pending ||

                          stock === null ||

                          item.quantity >= maximum

                        }

                        onClick={() =>

                          adjustQuantity(

                            item.variantId,

                            1,

                          )

                        }

                        aria-label={

                          'Increase quantity of ' +

                          item.name

                        }

                      >

                        <Plus size={16} />

                      </ActionButton>

                    </div>

                    <button

                      type="button"

                      disabled={pending}

                      onClick={() =>

                        removeProduct(

                          item.variantId,

                        )

                      }

                      className="inline-flex min-h-9 items-center gap-2 text-xs text-[var(--gr-theme-muted)]"

                      aria-label={

                        'Remove ' +

                        item.name

                      }

                    >

                      <Trash2 size={14} />

                      Remove

                    </button>

                  </div>

                )}

              </div>

            </article>

          );

        })}

        {/* UNAVAILABLE PRODUCT SELECTIONS */}

        {unavailable.map(

          (item, index) => (

            <div

              className="gr-bag-item min-w-0"

              key={item.variantId}

            >

              <p>

                Unavailable selection {index + 1}

                {' · '}

                Quantity {item.quantity}

              </p>

              {!checkout && (

                <ActionButton

                  type="button"

                  disabled={pending}

                  onClick={() =>

                    removeProduct(

                      item.variantId,

                    )

                  }

                  aria-label={

                    'Remove unavailable selection ' +

                    (index + 1)

                  }

                >

                  Remove

                </ActionButton>

              )}

            </div>

          ),

        )}

        {/* CURRENT ESTIMATED BAG TOTAL */}

        <p

          className="gr-bag-total flex-wrap!"

          aria-live="polite"

        >

          <span>

            Estimated item total

          </span>

          <strong className="tabular-nums">

            {

              totalMinor !== null

                ? formatPrice(totalMinor)

                : 'Unavailable'

            }

          </strong>

        </p>

        {/* STOCK AND QUANTITY WARNINGS */}

        {unavailable.length > 0 && (

          <p role="status">

            Remove unavailable items from your
            bag before continuing.

          </p>

        )}

        {excessiveQuantity && (

          <div

            className="rounded-lg border border-[#e5b6b6] bg-[#fff1f1] p-3 text-sm text-[#922c2c]"

            role="alert"

          >

            Some requested quantities exceed the
            available stock. Reduce those quantities
            before proceeding to checkout.

          </div>

        )}

        {unknownStock && (

          <div

            className="grid gap-2 rounded-lg border border-[var(--gr-theme-border)] p-3 text-sm"

            role="status"

          >

            <p>

              Current stock availability could not
              be confirmed for every selected product.

            </p>

            <ActionButton

              type="button"

              className="text-link"

              disabled={pending}

              onClick={() =>

                setRequest(

                  value => value + 1,

                )

              }

            >

              Check availability again

            </ActionButton>

          </div>

        )}

        {lines.length > MAX_BAG_LINES && (

          <p role="status">

            Reduce your bag to {MAX_BAG_LINES}

            {' '}

            fragrances to continue.

          </p>

        )}

        {/* CHECKOUT NAVIGATION */}

        {checkout ? (

          <Link

            href={bagHref}

            className="text-link"

          >

            Edit shopping bag

          </Link>

        ) : (

          <div className="mt-4 grid gap-3">

            {canCheckout ? (

              <Link

                href={checkoutHref}

                className="gr-bag-primary w-full"

              >

                Continue to WhatsApp checkout

              </Link>

            ) : (

              <ActionButton

                type="button"

                className="gr-bag-primary w-full"

                disabled

              >

                {

                  pending

                    ? 'Updating shopping bag…'

                    : 'Review your bag before checkout'

                }

              </ActionButton>

            )}

            <Link

              href={collectionHref}

              className="text-link"

            >

              Continue shopping

            </Link>

          </div>

        )}

      </section>

      {/* CUSTOMER CONTACT AND CHECKOUT */}

      {checkout && (

        <CheckoutForm

          lines={lines}

          profile={profile}

          configured={configured}

          contactUnavailable={contactUnavailable}

          disabled={!canCheckout}

        />

      )}

    </div>

  );

}
