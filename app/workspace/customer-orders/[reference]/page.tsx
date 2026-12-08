
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { Suspense } from 'react';

import Link from 'next/link';

import { notFound } from 'next/navigation';

import {
  ArrowLeft,
  ArrowRight,
  ClipboardList,
  FileText,
  MapPin,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Truck,
  UserRound,
  WalletCards,
} from 'lucide-react';

import {
  ActionForm,
  ActionButton,
} from '@/src/components/action-feedback';

import {
  requireStaff,
} from '@/src/lib/golden-rose/staff';

import {
  createClient,
} from '@/src/lib/supabase/server';

import {
  buildOrderReviewUrl,
  buildCustomerOrderReviewUrl,
  resolveOrderSiteOrigin,
} from '@/src/lib/customer/order-link';

import {
  normalizeWhatsAppNumber,
} from '@/src/lib/customer/bag';

import {
  submitOrderReview,
} from './actions';

import ShareLinks from './share-links';

/* =========================================================
   GOLDEN ROSE — OWNER ORDER REVIEW
========================================================= */

export const metadata: Metadata = {
  title: 'Review customer order',

  description:
    'Private customer order management, product availability, invoicing and fulfilment.',

  robots: {
    index: false,
    follow: false,
  },

  referrer: 'no-referrer',
};

const ROUTE =
  '/workspace/customer-orders';

const REFERENCE =
  /^GR-WA-[0-9]{7,18}$/;

const TOKEN =
  /^[a-f0-9]{64}$/;

const UUID =
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

const card =
  'grid min-w-0 gap-4 rounded-2xl border border-gr-border bg-gr-surface p-4 sm:p-6';

const field =
  'min-h-11 w-full rounded-lg border border-gr-border bg-gr-surface-alt px-3 py-2 text-sm text-gr-text';

const button =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-gr-border bg-gr-button px-4 py-2 text-sm font-semibold text-gr-text disabled:opacity-50';

const secondary =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-gr-border px-4 py-2 text-sm font-medium text-gr-text';

const formatter =
  new Intl.NumberFormat(
    'en-NG',
    {
      style: 'currency',
      currency: 'NGN',
    },
  );

const dateFormatter =
  new Intl.DateTimeFormat(
    'en-NG',
    {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Africa/Lagos',
    },
  );

/* =========================================================
   ORDER CONTRACTS
========================================================= */

type OrderItem = {
  variantId: string;
  name: string;
  slug: string;
  sku: string | null;
  sizeMl: number | null;
  quantity: number;
  priceMinor: number;
};

type OrderStore = {
  id: string;
  name: string;
  billingConfigured: boolean;
};

type OrderInvoice = {
  number: string;
  state: string;
  totalMinor: number;
  paidMinor: number;
  balanceMinor: number | null;

  receipts?: {
    number: string;
    amountMinor: number;
    recordedAt: string;
  }[];
};

type OrderTracking = {
  stage: string;

  invoice: OrderInvoice | null;

  events?: {
    stage: string;
    at: string;
  }[];
};

type ReviewedOrder = {
  reference: string;
  customerName: string;
  phone: string;
  email: string | null;
  delivery: string;

  status:
    | 'prepared'
    | 'contacted'
    | 'confirmed'
    | 'cancelled';

  updatedAt: string;

  items: OrderItem[];
  originalItems: OrderItem[];

  totalMinor: number;
  originalTotalMinor: number;

  revision: number;

  storeId: string | null;

  shareToken: string | null;
  expiresAt: string | null;

  invoiceId: string | null;

  tracking: OrderTracking;

  stores: OrderStore[];
};

type PageParams = Promise<{
  reference: string;
}>;

const STAGES: Record<string, string> = {
  prepared:
    'Awaiting availability review',

  contacted:
    'Customer contacted',

  confirmed:
    'Products reviewed',

  cancelled:
    'Cancelled',

  awaiting_payment:
    'Awaiting bank transfer',

  partially_paid:
    'Partial payment verified',

  paid:
    'Payment verified',

  preparing:
    'Preparing order',

  dispatched:
    'Dispatched',

  delivered:
    'Delivered',

  invoice_voided:
    'Invoice voided',
};

/* =========================================================
   VALUE VALIDATION AND FORMATTING
========================================================= */

function record(
  value: unknown,
): value is Record<string, unknown> {
  return Boolean(
    value &&
    typeof value === 'object' &&
    !Array.isArray(value),
  );
}

function validAmount(
  value: unknown,
): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function money(
  value: number,
): string {
  return validAmount(value)
    ? formatter.format(value / 100)
    : 'Unavailable';
}

function when(value: string) {
  const date = new Date(value);

  return Number.isFinite(date.getTime())
    ? dateFormatter.format(date)
    : 'Date unavailable';
}

function stageLabel(stage: string) {
  return STAGES[stage] ??
    'Status unavailable';
}

function validItem(
  value: unknown,
): value is OrderItem {
  return (
    record(value) &&

    typeof value.variantId === 'string' &&
    UUID.test(value.variantId) &&

    typeof value.name === 'string' &&
    Boolean(value.name.trim()) &&

    typeof value.quantity === 'number' &&
    Number.isSafeInteger(value.quantity) &&
    value.quantity >= 1 &&
    value.quantity <= 20 &&

    validAmount(value.priceMinor)
  );
}

function validStore(
  value: unknown,
): value is OrderStore {
  return (
    record(value) &&

    typeof value.id === 'string' &&
    UUID.test(value.id) &&

    typeof value.name === 'string' &&

    typeof value.billingConfigured ===
      'boolean'
  );
}

function validInvoice(
  value: unknown,
): value is OrderInvoice {
  return (
    record(value) &&

    typeof value.number === 'string' &&

    typeof value.state === 'string' &&

    validAmount(value.totalMinor) &&

    validAmount(value.paidMinor) &&

    (
      value.balanceMinor === null ||
      validAmount(value.balanceMinor)
    )
  );
}

function validOrder(
  value: unknown,
): value is ReviewedOrder {
  if (
    !record(value) ||

    typeof value.reference !== 'string' ||
    !REFERENCE.test(value.reference) ||

    typeof value.customerName !== 'string' ||

    typeof value.phone !== 'string' ||

    typeof value.delivery !== 'string' ||

    typeof value.status !== 'string' ||
    ![
      'prepared',
      'contacted',
      'confirmed',
      'cancelled',
    ].includes(value.status) ||

    typeof value.updatedAt !== 'string' ||
    !Number.isFinite(
      Date.parse(value.updatedAt),
    ) ||

    !Array.isArray(value.items) ||
    !value.items.every(validItem) ||

    !Array.isArray(value.originalItems) ||
    !value.originalItems.every(validItem) ||

    !validAmount(value.totalMinor) ||
    !validAmount(value.originalTotalMinor) ||

    typeof value.revision !== 'number' ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 0 ||

    !Array.isArray(value.stores) ||
    !value.stores.every(validStore) ||

    !record(value.tracking) ||

    typeof value.tracking.stage !== 'string'
  ) {
    return false;
  }

  if (
    value.tracking.invoice !== null &&
    !validInvoice(value.tracking.invoice)
  ) {
    return false;
  }

  if (
    value.invoiceId !== null &&
    (
      typeof value.invoiceId !== 'string' ||
      !UUID.test(value.invoiceId)
    )
  ) {
    return false;
  }

  return true;
}

/* =========================================================
   CUSTOMER WHATSAPP DESTINATION
========================================================= */

function customerWhatsAppNumber(
  phone: string,
) {
  const raw = phone.trim();

  if (!/^\+?[\d\s()-]+$/.test(raw)) {
    return null;
  }

  const digits =
    raw.replace(/\D/g, '');

  if (/^0\d{10}$/.test(digits)) {
    return normalizeWhatsAppNumber(
      '234' + digits.slice(1),
    );
  }

  if (/^234\d{10}$/.test(digits)) {
    return normalizeWhatsAppNumber(
      digits,
    );
  }

  if (raw.startsWith('+')) {
    return normalizeWhatsAppNumber(
      digits,
    );
  }

  return null;
}

/* =========================================================
   SHARED ACTION FIELDS

   Every modification carries the current server revision
   timestamp to prevent stale or competing updates.
========================================================= */

function OrderFields({
  order,
  command,
}: {
  order: ReviewedOrder;

  command:
    | 'review'
    | 'issue'
    | 'advance'
    | 'cancel';
}) {
  return (
    <>
      <input
        type="hidden"
        name="reference"
        value={order.reference}
      />

      <input
        type="hidden"
        name="expectedUpdatedAt"
        value={order.updatedAt}
      />

      <input
        type="hidden"
        name="command"
        value={command}
      />
    </>
  );
}

function Confirm({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <label className="flex items-start gap-3 rounded-lg border border-gr-border p-3 text-sm leading-6">
      <input
        type="checkbox"
        name="confirm"
        required
        className="mt-1 size-4 shrink-0"
      />

      <span>{children}</span>
    </label>
  );
}

function SectionHeading({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold">
      {children}
    </h2>
  );
}

/* =========================================================
   ORDER NOT AVAILABLE
========================================================= */

function OrderUnavailable() {
  return (
    <main className="mx-auto max-w-3xl">
      <section className={card}>
        <ClipboardList size={36} />

        <h1 className="text-2xl font-semibold">
          Unable to open this order
        </h1>

        <p className="text-sm leading-6 text-gr-muted">
          The order may be unavailable, or your
          owner session could not be verified.
          Return to customer orders and check
          the saved reference.
        </p>

        <Link
          href={ROUTE}
          className={secondary}
        >
          <ArrowLeft size={17} />

          Return to customer orders
        </Link>
      </section>
    </main>
  );
}

/* =========================================================
   CUSTOMER AND DELIVERY INFORMATION
========================================================= */

function CustomerDetails({
  order,
}: {
  order: ReviewedOrder;
}) {
  return (
    <section className={card}>
      <SectionHeading>
        <UserRound size={21} />

        Customer information
      </SectionHeading>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid min-w-0 gap-1">
          <span className="text-xs text-gr-muted">
            Customer name
          </span>

          <strong className="break-words">
            {order.customerName}
          </strong>
        </div>

        <div className="grid min-w-0 gap-1">
          <span className="text-xs text-gr-muted">
            Phone number
          </span>

          <strong className="break-all">
            {order.phone || 'Not provided'}
          </strong>
        </div>

        <div className="grid min-w-0 gap-1 sm:col-span-2">
          <span className="text-xs text-gr-muted">
            Email address
          </span>

          <span className="break-all text-sm">
            {order.email || 'Not provided'}
          </span>
        </div>
      </div>

      <div className="grid gap-2 rounded-xl border border-gr-border p-4">
        <div className="flex items-center gap-2">
          <MapPin size={18} />

          <h3 className="font-medium">
            Delivery information
          </h3>
        </div>

        <p className="whitespace-pre-wrap break-words text-sm leading-6 text-gr-muted">
          {order.delivery ||
            'Delivery or collection to be arranged with the customer.'}
        </p>
      </div>
    </section>
  );
}

/* =========================================================
   PRODUCT AVAILABILITY REVIEW

   Quantity zero removes the item from the approved list.

   Original quantities and prices remain available in
   the historical record.

   The backend verifies current product prices and
   available stock at the selected business location.
========================================================= */

function AvailabilityReview({
  order,
}: {
  order: ReviewedOrder;
}) {
  const quantities =
    new Map(
      order.items.map(item => [
        item.variantId,
        item.quantity,
      ]),
    );

  const selectedStore =
    order.storeId ||
    order.stores[0]?.id ||
    '';

  return (
    <section className={card}>
      <SectionHeading>
        <ShoppingBag size={21} />

        Review product availability
      </SectionHeading>

      <p className="text-sm leading-6 text-gr-muted">
        Check the customer's requested products.
        Reduce the approved quantity or enter zero
        for anything unavailable. Golden Rose
        recalculates the reviewed total using
        verified catalogue prices.
      </p>

      <ActionForm
        key={order.updatedAt}
        action={submitOrderReview}
        className="grid min-w-0 gap-4"
      >
        <OrderFields
          order={order}
          command="review"
        />

        <label className="grid gap-2 text-sm font-medium">
          Fulfilment store

          <select
            name="storeId"
            required
            defaultValue={selectedStore}
            className={field}
          >
            {!order.stores.length && (
              <option value="">
                No active stores
              </option>
            )}

            {order.stores.map(store => (
              <option
                key={store.id}
                value={store.id}
              >
                {store.name}
              </option>
            ))}
          </select>
        </label>

        <div className="grid min-w-0 gap-3">
          {order.originalItems.map(item => {
            const approvedQuantity =
              quantities.get(
                item.variantId,
              ) ?? 0;

            return (
              <article
                key={item.variantId}
                className="grid min-w-0 gap-3 rounded-xl border border-gr-border p-4 sm:grid-cols-[minmax(0,1fr)_140px]"
              >
                <div className="grid min-w-0 gap-2">
                  <h3 className="break-words font-semibold">
                    {item.name}
                  </h3>

                  <div className="flex flex-wrap gap-2 text-xs text-gr-muted">
                    {item.sizeMl ? (
                      <span>
                        {item.sizeMl} ml
                      </span>
                    ) : null}

                    {item.sku && (
                      <span className="break-all">
                        SKU: {item.sku}
                      </span>
                    )}
                  </div>

                  <p className="text-sm">
                    Original requested quantity:
                    {' '}
                    <strong>
                      {item.quantity}
                    </strong>
                  </p>

                  <p className="text-sm text-gr-muted">
                    Original unit price:
                    {' '}
                    {money(item.priceMinor)}
                  </p>

                  <p className="text-sm text-gr-muted">
                    Original line total:
                    {' '}
                    {money(
                      item.priceMinor *
                      item.quantity,
                    )}
                  </p>

                  {order.revision > 0 && (
                    <p className="text-xs font-medium">
                      {approvedQuantity === 0
                        ? 'Removed from reviewed order'
                        : `Currently approved: ${approvedQuantity}`}
                    </p>
                  )}
                </div>

                <div className="grid content-start gap-2">
                  <label className="grid gap-2 text-xs font-medium">
                    Approved quantity

                    <input
                      name={
                        `quantity:${item.variantId}`
                      }
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={item.quantity}
                      step={1}
                      required
                      defaultValue={
                        approvedQuantity
                      }
                      className={field}
                    />
                  </label>

                  <span className="text-xs leading-5 text-gr-muted">
                    Enter 0 to remove
                    an unavailable product.
                  </span>
                </div>
              </article>
            );
          })}
        </div>

        <p className="text-xs leading-5 text-gr-muted">
          Keep at least one available product.
          The current invoice service supports
          up to 30 approved product lines.
          If none of the requested products are
          available, cancel the request below.
        </p>

        <label className="grid gap-2 text-sm font-medium">
          Internal review note

          <textarea
            name="note"
            rows={3}
            maxLength={500}
            placeholder="Availability decisions or internal order notes"
            className={`${field} resize-y`}
          />
        </label>

        <Confirm>
          I have reviewed product availability and
          approved these quantities. Saving this
          review does not confirm that payment has
          been received.
        </Confirm>

        <ActionButton
          type="submit"
          disabled={!order.stores.length}
          pendingLabel="Saving reviewed order…"
          className={button}
        >
          <PackageCheck size={18} />

          Save reviewed order
        </ActionButton>
      </ActionForm>
    </section>
  );
}

/* =========================================================
   CURRENT AND ORIGINAL PRODUCT LISTS
========================================================= */

function ProductList({
  items,
}: {
  items: OrderItem[];
}) {
  return (
    <div className="grid gap-3">
      {items.map(item => (
        <div
          key={item.variantId}
          className="flex min-w-0 flex-wrap items-start justify-between gap-3 border-b border-gr-border pb-3 last:border-b-0"
        >
          <div className="grid min-w-0 gap-1">
            <strong className="break-words text-sm">
              {item.name}
            </strong>

            {item.sizeMl ? (
              <span className="text-xs text-gr-muted">
                {item.sizeMl} ml
              </span>
            ) : null}

            <span className="text-sm text-gr-muted">
              {item.quantity}
              {' × '}
              {money(item.priceMinor)}
            </span>
          </div>

          <strong className="text-sm">
            {money(
              item.priceMinor *
              item.quantity,
            )}
          </strong>
        </div>
      ))}
    </div>
  );
}

function ReviewedProducts({
  order,
}: {
  order: ReviewedOrder;
}) {
  const approved =
    new Map(
      order.items.map(item => [
        item.variantId,
        item.quantity,
      ]),
    );

  const removedItems =
    order.originalItems.filter(
      item =>
        !approved.has(item.variantId),
    );

  const reducedItems =
    order.originalItems.filter(item => {
      const quantity =
        approved.get(item.variantId);

      return (
        quantity !== undefined &&
        quantity < item.quantity
      );
    });

  return (
    <section className={card}>
      <SectionHeading>
        <ClipboardList size={21} />

        {order.revision
          ? 'Reviewed products'
          : 'Requested products'}
      </SectionHeading>

      <ProductList
        items={order.items}
      />

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gr-border pt-4">
        <span className="text-sm text-gr-muted">
          Current product subtotal
        </span>

        <strong className="text-xl">
          {money(order.totalMinor)}
        </strong>
      </div>

      {order.revision > 0 && (
        <>
          {removedItems.length > 0 && (
            <section className="grid gap-3 rounded-xl border border-gr-border p-4">
              <h3 className="font-semibold">
                Removed products
              </h3>

              {removedItems.map(item => (
                <div
                  key={item.variantId}
                  className="flex flex-wrap justify-between gap-2 text-sm"
                >
                  <span className="break-words">
                    {item.name}
                  </span>

                  <span className="text-gr-muted">
                    {item.quantity} removed
                  </span>
                </div>
              ))}
            </section>
          )}

          {reducedItems.length > 0 && (
            <section className="grid gap-3 rounded-xl border border-gr-border p-4">
              <h3 className="font-semibold">
                Reduced quantities
              </h3>

              {reducedItems.map(item => (
                <div
                  key={item.variantId}
                  className="flex flex-wrap justify-between gap-2 text-sm"
                >
                  <span>
                    {item.name}
                  </span>

                  <span className="text-gr-muted">
                    {item.quantity}
                    {' → '}
                    {approved.get(
                      item.variantId,
                    )}
                  </span>
                </div>
              ))}
            </section>
          )}

          <details className="rounded-xl border border-gr-border">
            <summary className="cursor-pointer p-4 text-sm font-medium">
              View the original customer request
            </summary>

            <div className="grid gap-4 border-t border-gr-border p-4">
              <ProductList
                items={order.originalItems}
              />

              <div className="flex flex-wrap justify-between gap-2">
                <span className="text-sm text-gr-muted">
                  Original subtotal
                </span>

                <strong>
                  {money(
                    order.originalTotalMinor,
                  )}
                </strong>
              </div>
            </div>
          </details>
        </>
      )}
    </section>
  );
}

/* =========================================================
   FINANCIAL SUMMARY
========================================================= */

function FinancialSummary({
  order,
}: {
  order: ReviewedOrder;
}) {
  const invoice =
    order.tracking.invoice;

  const difference =
    order.originalTotalMinor -
    order.totalMinor;

  return (
    <section className={card}>
      <SectionHeading>
        <WalletCards size={21} />

        Order summary
      </SectionHeading>

      <dl className="grid gap-4 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-gr-muted">
            Original subtotal
          </dt>

          <dd className="font-medium">
            {money(order.originalTotalMinor)}
          </dd>
        </div>

        <div className="flex justify-between gap-3">
          <dt className="text-gr-muted">
            Reviewed subtotal
          </dt>

          <dd className="font-medium">
            {money(order.totalMinor)}
          </dd>
        </div>

        {order.revision > 0 &&
          difference !== 0 && (
            <div className="flex justify-between gap-3">
              <dt className="text-gr-muted">
                {difference > 0
                  ? 'Subtotal reduction'
                  : 'Subtotal increase'}
              </dt>

              <dd className="font-medium">
                {money(Math.abs(difference))}
              </dd>
            </div>
          )}

        {invoice && (
          <>
            <div className="flex justify-between gap-3 border-t border-gr-border pt-4">
              <dt>
                Invoice #{invoice.number}
              </dt>

              <dd className="font-medium">
                {money(invoice.totalMinor)}
              </dd>
            </div>

            <div className="flex justify-between gap-3">
              <dt className="text-gr-muted">
                Verified payment
              </dt>

              <dd className="font-medium">
                {money(invoice.paidMinor)}
              </dd>
            </div>

            <div className="flex flex-wrap justify-between gap-3 border-t border-gr-border pt-4">
              <dt className="font-semibold">
                Outstanding balance
              </dt>

              <dd className="text-xl font-semibold">
                {invoice.balanceMinor === null
                  ? 'Voided'
                  : money(
                      invoice.balanceMinor,
                    )}
              </dd>
            </div>
          </>
        )}
      </dl>

      {!invoice && (
        <p className="rounded-xl border border-gr-border p-3 text-xs leading-6 text-gr-muted">
          The reviewed product subtotal is not
          yet an official invoice. Confirm the
          applicable tax and delivery arrangements
          before requesting payment.
        </p>
      )}

      {invoice?.state === 'voided' && (
        <p
          role="alert"
          className="rounded-xl border border-gr-border p-3 text-sm"
        >
          This invoice is voided. Do not request
          payment against it.
        </p>
      )}
    </section>
  );
}

/* =========================================================
   INVOICE ISSUANCE AND STOCK RESERVATION
========================================================= */

function IssueInvoice({
  order,
}: {
  order: ReviewedOrder;
}) {
  const store =
    order.stores.find(
      item => item.id === order.storeId,
    );

  return (
    <section className={card}>
      <SectionHeading>
        <FileText size={21} />

        Issue invoice
      </SectionHeading>

      <p className="text-sm leading-6 text-gr-muted">
        Issue an official invoice for the
        reviewed products. The database verifies
        availability again and reserves the
        approved inventory.
      </p>

      {store ? (
        <div className="grid gap-1 rounded-lg bg-gr-surface-alt p-3">
          <span className="text-xs text-gr-muted">
            Selected store
          </span>

          <strong className="text-sm">
            {store.name}
          </strong>
        </div>
      ) : null}

      {!store?.billingConfigured && (
        <p
          role="alert"
          className="text-sm leading-6"
        >
          Configure the store's official invoice
          issuer and tax settings in Invoice
          Studio before issuing an invoice.
        </p>
      )}

      <ActionForm
        key={`issue:${order.updatedAt}`}
        action={submitOrderReview}
        className="grid gap-3"
      >
        <OrderFields
          order={order}
          command="issue"
        />

        <Confirm>
          I authorize this invoice and the
          reservation of approved inventory.
        </Confirm>

        <ActionButton
          type="submit"
          disabled={!store?.billingConfigured}
          pendingLabel="Issuing invoice…"
          className={button}
        >
          Issue official invoice
        </ActionButton>
      </ActionForm>

      <Link
        href="/workspace/invoices"
        className={secondary}
      >
        Open Invoice Studio

        <ArrowRight size={16} />
      </Link>
    </section>
  );
}

/* =========================================================
   BANK TRANSFER AND FULFILMENT
========================================================= */

function PaymentAndFulfilment({
  order,
}: {
  order: ReviewedOrder;
}) {
  const invoice =
    order.tracking.invoice;

  const stage =
    order.tracking.stage;

  const next =
    stage === 'paid'
      ? 'preparing'

      : stage === 'preparing'
        ? 'dispatched'

        : stage === 'dispatched'
          ? 'delivered'

          : null;

  const confirmation =
    next === 'preparing'
      ? 'I confirm that payment has been verified and preparation is beginning. Reserved stock will be deducted once.'

      : next === 'dispatched'
        ? 'I confirm that the order has actually been handed over for dispatch.'

        : 'I confirm that the customer has received the order.';

  if (!order.invoiceId || !invoice) {
    return null;
  }

  return (
    <section className={card}>
      <SectionHeading>
        <Truck size={21} />

        Payment and fulfilment
      </SectionHeading>

      <div className="grid gap-1 rounded-lg bg-gr-surface-alt p-4">
        <span className="text-xs text-gr-muted">
          Current status
        </span>

        <strong>
          {stageLabel(stage)}
        </strong>
      </div>

      <p className="text-sm leading-6 text-gr-muted">
        Golden Rose accepts payment by bank
        transfer for reviewed WhatsApp orders.
        Record the actual transfer evidence
        and complete the required independent
        verification in Invoice Studio.
      </p>

      <Link
        href={
          '/workspace/invoices?documentId=' +
          encodeURIComponent(order.invoiceId)
        }
        className={button}
      >
        <WalletCards size={18} />

        Open payment record
      </Link>

      {invoice.state === 'issued' &&
        next &&
        invoice.balanceMinor === 0 && (
          <ActionForm
            key={`advance:${order.updatedAt}`}
            action={submitOrderReview}
            className="grid gap-3"
          >
            <OrderFields
              order={order}
              command="advance"
            />

            <input
              type="hidden"
              name="status"
              value={next}
            />

            <Confirm>
              {confirmation}
            </Confirm>

            <ActionButton
              type="submit"
              pendingLabel="Updating fulfilment…"
              className={`${button} capitalize`}
            >
              Mark as {next}
            </ActionButton>
          </ActionForm>
        )}

      {stage === 'delivered' && (
        <div className="flex items-center gap-3 rounded-xl border border-gr-border p-4">
          <PackageCheck size={25} />

          <div>
            <strong>
              Order delivered
            </strong>

            <p className="text-xs text-gr-muted">
              Fulfilment completed.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}

/* =========================================================
   CANCELLATION

   Cancellation preserves the historical request.
   Existing invoices must be resolved in Invoice Studio.
========================================================= */

function CancelRequest({
  order,
}: {
  order: ReviewedOrder;
}) {
  return (
    <section className={card}>
      <h2 className="font-semibold">
        Cancel request
      </h2>

      <p className="text-sm leading-6 text-gr-muted">
        If none of the requested products are
        available, cancel the order. Its original
        request remains in the order history.
      </p>

      <ActionForm
        key={`cancel:${order.updatedAt}`}
        action={submitOrderReview}
        className="grid gap-3"
      >
        <OrderFields
          order={order}
          command="cancel"
        />

        <Confirm>
          I confirm that this order should
          be cancelled without requesting payment.
        </Confirm>

        <ActionButton
          type="submit"
          pendingLabel="Cancelling request…"
          className={secondary}
        >
          Cancel customer request
        </ActionButton>
      </ActionForm>
    </section>
  );
}

/* =========================================================
   HISTORICAL ORDER ACTIVITY
========================================================= */

function OrderActivity({
  order,
}: {
  order: ReviewedOrder;
}) {
  const events =
    Array.isArray(order.tracking.events)
      ? order.tracking.events.filter(
          event =>
            event &&
            typeof event.stage === 'string' &&
            typeof event.at === 'string',
        )
      : [];

  return (
    <section className={card}>
      <SectionHeading>
        <ClipboardList size={20} />

        Order activity
      </SectionHeading>

      {events.length > 0 ? (
        <div className="grid gap-3">
          {events.map((event, index) => (
            <div
              key={
                `${event.stage}:${event.at}:${index}`
              }
              className="flex flex-wrap items-center justify-between gap-3 border-b border-gr-border pb-3 last:border-b-0"
            >
              <strong className="text-sm">
                {stageLabel(event.stage)}
              </strong>

              <span className="text-xs text-gr-muted">
                {when(event.at)} WAT
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-gr-muted">
          No additional order activity recorded.
        </p>
      )}

      <p className="text-xs text-gr-muted">
        Last updated: {when(order.updatedAt)} WAT
      </p>
    </section>
  );
}

/* =========================================================
   BUILD OWNER AND CUSTOMER SHARING LINKS
========================================================= */

function orderSharing(
  order: ReviewedOrder,
) {
  let ownerUrl: string | null = null;
  let customerUrl: string | null = null;

  let customerMessage:
    string | null = null;

  let whatsappUrl:
    string | null = null;

  try {
    const origin =
      resolveOrderSiteOrigin(
        process.env.NEXT_PUBLIC_SITE_URL ||
        process.env.VERCEL_PROJECT_PRODUCTION_URL,
      );

    ownerUrl =
      buildOrderReviewUrl(
        order.reference,
        origin,
      );

    const cancelled =
      order.status === 'cancelled' ||
      order.tracking.stage === 'invoice_voided';

    if (
      !cancelled &&
      order.shareToken &&
      TOKEN.test(order.shareToken) &&
      order.expiresAt &&
      Date.parse(order.expiresAt) > Date.now()
    ) {
      customerUrl =
        buildCustomerOrderReviewUrl(
          order.shareToken,
          origin,
        );
    }

  } catch {
    return {
      ownerUrl,
      customerUrl,
      customerMessage,
      whatsappUrl,
    };
  }

  if (!customerUrl) {
    return {
      ownerUrl,
      customerUrl,
      customerMessage,
      whatsappUrl,
    };
  }

  const invoice =
    order.tracking.invoice;

  const awaitingPayment =
    invoice?.state === 'issued' &&
    invoice.balanceMinor !== null &&
    invoice.balanceMinor > 0;

  const settled =
    invoice?.state === 'issued' &&
    invoice.balanceMinor === 0;

  customerMessage = [
    `Hello ${order.customerName},`,

    'Thank you for shopping with Golden Rose Perfume.',

    'We have reviewed your requested products and confirmed the approved selection.',

    `Order reference: ${order.reference}`,

    'View your reviewed order:',

    customerUrl,

    awaitingPayment && invoice
      ? `Outstanding invoice balance: ${money(invoice.balanceMinor!)}`

      : settled
        ? 'Your invoice has been fully settled and verified.'

        : `Reviewed product subtotal: ${money(order.totalMinor)}`,

    awaitingPayment
      ? 'Please confirm the official bank account details with us before transferring payment.'

      : settled
        ? 'We will communicate the next preparation or delivery arrangements.'

        : 'Please wait for the final invoice and official bank-transfer instructions before making payment.',

    'Golden Rose Perfume.',
  ].join('\n\n');

  const phone =
    customerWhatsAppNumber(
      order.phone,
    );

  if (phone) {
    whatsappUrl =
      `https://wa.me/${phone}?text=` +
      encodeURIComponent(
        customerMessage,
      );
  }

  return {
    ownerUrl,
    customerUrl,
    customerMessage,
    whatsappUrl,
  };
}

/* =========================================================
   AUTHORIZED ORDER PAGE
========================================================= */

async function AuthorizedOrderReview({
  params,
}: {
  params: PageParams;
}) {
  const staff =
    await requireStaff();

  /*
   * The link itself never grants access.
   *
   * Supabase independently verifies the active
   * owner account inside the order-review RPC.
   */

  if (staff.role !== 'owner') {
    notFound();
  }

  const { reference } =
    await params;

  if (!REFERENCE.test(reference)) {
    notFound();
  }

  const client =
    await createClient();

  const {
    data,
    error,
  } = await client.rpc(
    'gr_whatsapp_order_review',
    {
      p_reference: reference,
      p_action: 'get',
      p_input: {},
    },
  );

  if (
    error ||
    !validOrder(data)
  ) {
    return <OrderUnavailable />;
  }

  const order = data;

  if (order.reference !== reference) {
    return <OrderUnavailable />;
  }

  const invoice =
    order.tracking.invoice;

  const cancelled =
    order.status === 'cancelled' ||
    order.tracking.stage === 'invoice_voided';

  const canReview =
    !order.invoiceId &&
    !invoice &&
    !cancelled;

  const canIssue =
    canReview &&
    order.revision > 0 &&
    order.status === 'confirmed';

  const sharing =
    orderSharing(order);

  return (
    <main className="grid min-w-0 gap-5">
      {/* ORDER NAVIGATION */}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={ROUTE}
          className={secondary}
        >
          <ArrowLeft size={17} />

          Customer orders
        </Link>

        <Link
          href={
            `${ROUTE}/` +
            encodeURIComponent(reference)
          }
          className={secondary}
        >
          <RefreshCw size={17} />

          Refresh order
        </Link>
      </div>

      {/* ORDER HEADER */}

      <header className={card}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="grid min-w-0 gap-2">
            <span className="text-xs font-semibold uppercase tracking-widest text-gr-muted">
              Golden Rose customer fulfilment
            </span>

            <h1 className="break-words text-2xl font-semibold sm:text-3xl">
              {order.reference}
            </h1>

            <p className="text-sm text-gr-muted">
              Review customer products, issue
              invoices and manage fulfilment.
            </p>
          </div>

          <div className="flex items-center gap-2 rounded-full border border-gr-border px-3 py-2 text-xs font-medium">
            <ShieldCheck size={16} />

            Owner access
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-lg bg-gr-surface-alt px-3 py-2 text-sm font-medium">
            {stageLabel(
              order.tracking.stage,
            )}
          </span>

          <span className="text-sm text-gr-muted">
            Review revision: {order.revision}
          </span>
        </div>

        {cancelled && (
          <p
            role="alert"
            className="rounded-xl border border-gr-border p-4 text-sm"
          >
            This request or its invoice has
            been cancelled. Do not request
            further payment using this order.
          </p>
        )}
      </header>

      {/* RESPONSIVE ORDER WORKSPACE */}

      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid min-w-0 gap-5">
          <CustomerDetails
            order={order}
          />

          {canReview && (
            <AvailabilityReview
              order={order}
            />
          )}

          <ReviewedProducts
            order={order}
          />

          <OrderActivity
            order={order}
          />

          {canReview && (
            <CancelRequest
              order={order}
            />
          )}
        </div>

        <aside className="grid min-w-0 gap-5">
          <FinancialSummary
            order={order}
          />

          {canIssue && (
            <IssueInvoice
              order={order}
            />
          )}

          <section className={card}>
            <ShareLinks
              reference={order.reference}
              ownerUrl={sharing.ownerUrl}
              customerUrl={sharing.customerUrl}
              customerMessage={
                sharing.customerMessage
              }
              whatsappUrl={
                sharing.whatsappUrl
              }
              expiresAt={order.expiresAt}
            />
          </section>

          {order.invoiceId && (
            <PaymentAndFulfilment
              order={order}
            />
          )}
        </aside>
      </div>
    </main>
  );
}

/* =========================================================
   PAGE ENTRY
========================================================= */

export default function OrderReviewPage({
  params,
}: {
  params: PageParams;
}) {
  return (
    <Suspense
      fallback={
        <div
          role="status"
          className="rounded-2xl border border-gr-border bg-gr-surface p-6 text-sm text-gr-muted"
        >
          Verifying owner access and loading
          customer order…
        </div>
      }
    >
      <AuthorizedOrderReview
        params={params}
      />
    </Suspense>
  );
}
