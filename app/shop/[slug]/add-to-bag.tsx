
'use client';

import Link from 'next/link';

import {
  ArrowRight,
  Check,
  Minus,
  Plus,
  ShoppingBag,
} from 'lucide-react';

import {
  useRef,
  useState,
  type FormEvent,
} from 'react';

import {
  formatPrice,
  UUID,
  type CatalogVariant,
} from '@/src/lib/golden-rose/contracts';

import {
  MAX_QUANTITY,
  setBagQuantity,
} from '@/src/lib/customer/bag';

import {
  useShoppingBag,
} from '@/src/components/use-shopping-bag';

/* =========================================================
   GOLDEN ROSE — STOCK-AWARE ADD TO BAG
========================================================= */

interface AddToBagProps {
  variants: CatalogVariant[];
  account?: boolean;
}

type StockVariant =
  CatalogVariant & {
    availableQuantity?: unknown;
  };

/* =========================================================
   VALIDATE STOCK FROM THE PUBLIC CATALOGUE
========================================================= */

function availableStock(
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
   PRODUCT PURCHASE CONTROLS
========================================================= */

export function AddToBag({

  variants,

  account = false,

}: AddToBagProps) {

  const [notice, setNotice] =
    useState('');

  const [success, setSuccess] =
    useState(false);

  const [selectedId, setSelectedId] =
    useState('');

  const [quantity, setQuantity] =
    useState(1);

  const submitting =
    useRef(false);

  const collectionHref =
    account

      ? '/account/shop'

      : '/shop';

  const bagHref =
    account

      ? '/account/shop?view=bag'

      : '/cart';

  const {

    ready,

    unavailable,

    deviceOnly,

    pending,

    error,

    retry,

    update,

    lines,

  } = useShoppingBag();

  /* =====================================================
     SELECT VALID PRODUCT OPTIONS
  ===================================================== */

  const options =
    variants.filter(

      variant =>

        variant.currency === 'NGN' &&

        UUID.test(variant.id) &&

        Number.isSafeInteger(
          variant.priceMinor,
        ) &&

        variant.priceMinor >= 0,

    );

  const selectedVariant =

    options.find(
      variant =>
        variant.id === selectedId,
    ) ??

    options.find(
      variant =>
        (availableStock(variant) ?? 0) > 0,
    ) ??

    options[0];

  const selectedQuantity =
    selectedVariant

      ? lines.find(

          line =>
            line.variantId ===
              selectedVariant.id,

        )?.quantity ?? 0

      : 0;

  const stock =
    selectedVariant

      ? availableStock(
          selectedVariant,
        )

      : null;

  const orderLimit =
    stock === null

      ? 0

      : Math.min(
          stock,
          MAX_QUANTITY,
        );

  const remaining =
    Math.max(

      0,

      orderLimit - selectedQuantity,

    );

  const effectiveQuantity =
    Math.min(

      Math.max(1, quantity),

      Math.max(1, remaining),

    );

  const canAdd =

    ready &&

    !unavailable &&

    !pending &&

    stock !== null &&

    remaining > 0;

  /* =====================================================
     SELECT VARIANT
  ===================================================== */

  function selectVariant(
    id: string,
  ) {

    setSelectedId(id);

    setQuantity(1);

    setNotice('');

    setSuccess(false);

  }

  /* =====================================================
     UPDATE REQUESTED QUANTITY

     Do not permit values greater than remaining stock.
  ===================================================== */

  function changeQuantity(
    next: number,
  ) {

    if (
      !Number.isFinite(next)
    ) {
      return;
    }

    setQuantity(

      Math.min(

        Math.max(1, Math.trunc(next)),

        Math.max(1, remaining),

      ),

    );

    setNotice('');

    setSuccess(false);

  }

  /* =====================================================
     ADD THE PRODUCT
  ===================================================== */

  async function submit(
    event: FormEvent<HTMLFormElement>,
  ) {

    event.preventDefault();

    if (

      submitting.current ||

      !canAdd

    ) {

      return;

    }

    const form =
      new FormData(
        event.currentTarget,
      );

    const id =
      String(
        form.get('variant') ?? '',
      );

    const requestedQuantity =
      Number(
        form.get('quantity'),
      );

    const variant =
      options.find(
        option => option.id === id,
      );

    if (

      !variant ||

      !Number.isInteger(
        requestedQuantity,
      ) ||

      requestedQuantity < 1

    ) {

      setSuccess(false);

      setNotice(
        'Choose a valid bottle size and quantity.',
      );

      return;

    }

    const currentStock =
      availableStock(variant);

    if (
      currentStock === null
    ) {

      setSuccess(false);

      setNotice(
        'Stock availability could not be confirmed. Please reload this product.',
      );

      return;

    }

    const maximum =
      Math.min(
        MAX_QUANTITY,
        currentStock,
      );

    const existingQuantity =
      lines.find(

        line =>
          line.variantId === id,

      )?.quantity ?? 0;

    if (

      existingQuantity +
      requestedQuantity >

      maximum

    ) {

      setSuccess(false);

      setNotice(

        `Only ${maximum} units can currently be requested. Your bag already contains ${existingQuantity}.`,

      );

      return;

    }

    submitting.current = true;

    setNotice('');

    setSuccess(false);

    try {

      const changed =
        await update(

          current => {

            const previous =

              current.find(

                line =>
                  line.variantId === id,

              )?.quantity ?? 0;

            const next =
              previous +
              requestedQuantity;

            if (
              next > maximum
            ) {

              return current;

            }

            return setBagQuantity(

              current,

              id,

              next,

            );

          },

          id,

        );

      setSuccess(changed);

      if (changed) {

        setQuantity(1);

        setNotice(

          deviceOnly

            ? 'Added to the shopping bag on this device.'

            : 'Added to your shopping bag.',

        );

      } else {

        setNotice(
          'Unable to add this selection. Check your bag and available quantity.',
        );

      }

    } catch {

      setSuccess(false);

      setNotice(
        'The fragrance could not be added. Please try again.',
      );

    } finally {

      submitting.current = false;

    }

  }

  /* =====================================================
     NO VALID PRODUCT OPTIONS
  ===================================================== */

  if (
    !selectedVariant
  ) {

    return (

      <div

        className="mt-6 rounded-xl border border-[var(--gr-theme-border)] bg-[var(--gr-theme-surface)] p-5"

        role="status"

      >

        <h2 className="font-serif text-xl text-[var(--gr-theme-text)]">

          Ordering temporarily unavailable

        </h2>

        <p className="mt-2 text-sm leading-7 text-[var(--gr-theme-muted)]">

          This fragrance does not currently have
          a selectable NGN variant.

        </p>

        <Link

          href={collectionHref}

          className="text-link mt-4"

        >

          Explore other perfumes

          <ArrowRight

            size={16}

            aria-hidden="true"

          />

        </Link>

      </div>

    );

  }

  /* =====================================================
     STOCK-AWARE PURCHASE INTERFACE
  ===================================================== */

  return (

    <section

      id="product-purchase"

      className="mt-5 min-w-0 rounded-2xl border border-[var(--gr-theme-border)] bg-[var(--gr-theme-surface)] p-4 shadow-sm sm:p-6"

      aria-labelledby="gr-order-heading"

    >

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">

        <div>

          <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--gr-theme-gold)]">

            YOUR SELECTION

          </p>

          <h2

            id="gr-order-heading"

            className="font-serif text-xl font-normal text-[var(--gr-theme-text)]"

          >

            Choose your fragrance

          </h2>

        </div>

        <span

          className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-xs font-semibold ${
            stock === null

              ? 'bg-[#f6eee0] text-[#89652d]'

              : stock > 0

                ? 'bg-[#e7f4eb] text-[#24643c]'

                : 'bg-[#f9e7e7] text-[#a13535]'
          }`}

        >

          <span

            className="size-2 rounded-full bg-current"

            aria-hidden="true"

          />

          {

            stock === null

              ? 'Checking availability'

              : stock > 0

                ? `${stock} available`

                : 'Out of stock'

          }

        </span>

      </div>

      <form

        className="gr-bag-form min-w-0"

        onSubmit={submit}

        aria-busy={pending}

      >

        {/* BOTTLE SIZE */}

        <label className="min-w-0">

          Bottle size / variant

          <select

            name="variant"

            aria-label="Choose fragrance variant"

            value={selectedVariant.id}

            onChange={event =>

              selectVariant(
                event.target.value,
              )

            }

            required

            className="w-full min-w-0"

          >

            {options.map(variant => {

              const quantity =
                availableStock(
                  variant,
                );

              return (

                <option

                  key={variant.id}

                  value={variant.id}

                >

                  {

                    variant.sizeMl

                      ? `${variant.sizeMl} ml`

                      : variant.sku ?? 'Standard'

                  }

                  {' · '}

                  {

                    formatPrice(
                      variant.priceMinor,
                    )

                  }

                  {

                    quantity === null

                      ? ' · Stock unconfirmed'

                      : quantity === 0

                        ? ' · Out of stock'

                        : ` · ${quantity} available`

                  }

                </option>

              );

            })}

          </select>

        </label>

        {/* PRICE AND QUANTITY */}

        <div className="grid items-end gap-4 sm:grid-cols-2">

          <div>

            <p className="mb-2 text-xs text-[var(--gr-theme-muted)]">

              Unit price

            </p>

            <strong className="font-serif text-3xl text-[var(--gr-theme-text)]">

              {

                formatPrice(

                  selectedVariant.priceMinor,

                  selectedVariant.currency,

                )

              }

            </strong>

          </div>

          <div>

            <label

              htmlFor="product-quantity"

              className="mb-2 block"

            >

              Quantity

            </label>

            <div className="grid grid-cols-[42px_minmax(0,1fr)_42px] items-stretch overflow-hidden rounded-lg border border-[var(--gr-theme-border)]">

              <button

                type="button"

                aria-label="Decrease quantity"

                className="grid min-h-11 place-items-center disabled:opacity-40"

                disabled={

                  effectiveQuantity <= 1 ||

                  remaining === 0

                }

                onClick={() =>

                  changeQuantity(
                    effectiveQuantity - 1,
                  )

                }

              >

                <Minus size={16} />

              </button>

              <input

                id="product-quantity"

                name="quantity"

                type="number"

                inputMode="numeric"

                value={effectiveQuantity}

                min={1}

                max={Math.max(1, remaining)}

                step={1}

                required

                className="min-h-11 w-full min-w-0 rounded-none! border-y-0! text-center"

                onChange={event =>

                  changeQuantity(
                    Number(event.target.value),
                  )

                }

              />

              <button

                type="button"

                aria-label="Increase quantity"

                className="grid min-h-11 place-items-center disabled:opacity-40"

                disabled={

                  effectiveQuantity >= remaining ||

                  remaining === 0

                }

                onClick={() =>

                  changeQuantity(
                    effectiveQuantity + 1,
                  )

                }

              >

                <Plus size={16} />

              </button>

            </div>

          </div>

        </div>

        {/* CURRENT SELECTION TOTAL */}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--gr-theme-bg)] px-4 py-3">

          <div>

            <p className="mb-1 text-xs text-[var(--gr-theme-muted)]">

              Selection total

            </p>

            <strong className="text-lg text-[var(--gr-theme-text)]">

              {

                formatPrice(

                  selectedVariant.priceMinor *

                  effectiveQuantity,

                )

              }

            </strong>

          </div>

          <div className="text-right text-xs text-[var(--gr-theme-muted)]">

            {selectedQuantity > 0 && (

              <p className="mb-1">

                {selectedQuantity} already in your bag

              </p>

            )}

            <p className="mb-0">

              {

                stock === null

                  ? 'Stock not confirmed'

                  : remaining > 0

                    ? `${remaining} more can be added`

                    : 'No additional units available'

              }

            </p>

          </div>

        </div>

        {/* PRIMARY ADD TO BAG ACTION */}

        <button

          type="submit"

          className="gr-bag-primary min-h-12! w-full rounded-lg! px-6!"

          disabled={!canAdd}

        >

          {

            success

              ? <Check size={18} />

              : <ShoppingBag size={18} />

          }

          {

            pending

              ? 'Adding to bag…'

              : stock === null

                ? 'Availability unavailable'

                : stock === 0

                  ? 'Out of stock'

                  : remaining === 0

                    ? 'Maximum available quantity added'

                    : 'Add to bag'

          }

        </button>

        {/* SHOPPING BAG ACCESS */}

        <Link

          href={bagHref}

          className="text-link min-h-11 justify-center"

        >

          View shopping bag

          <ArrowRight

            size={16}

            aria-hidden="true"

          />

        </Link>

        {/* ACCOUNT AND BAG FEEDBACK */}

        {unavailable ? (

          <div

            className="grid gap-2 text-sm"

            role="alert"

          >

            <p>

              Your shopping bag could not be synced.
              Your existing selections have not
              been cleared.

            </p>

            <button

              type="button"

              className="text-link"

              onClick={retry}

            >

              Try again

            </button>

          </div>

        ) : (

          (error || notice) && (

            <p

              role={error ? 'alert' : 'status'}

              aria-live="polite"

              className={`rounded-lg p-3 text-sm leading-6 ${
                success && !error

                  ? 'bg-[#e7f4eb] text-[#24643c]'

                  : 'bg-[var(--gr-theme-bg)] text-[var(--gr-theme-text)]'
              }`}

            >

              {error || notice}

            </p>

          )

        )}

      </form>

      <p className="mb-0 mt-4 border-t border-[var(--gr-theme-border)] pt-4 text-xs leading-6 text-[var(--gr-theme-muted)]">

        Checkout continues through WhatsApp.
        Golden Rose will confirm availability,
        delivery and the final invoice before
        you make a bank transfer.

      </p>

    </section>

  );

}
