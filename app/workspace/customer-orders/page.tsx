import type { Metadata } from 'next';

import { Suspense } from 'react';

import Link from 'next/link';

import { notFound } from 'next/navigation';

import {
  ArrowRight,
  ClipboardList,
  FileText,
  BellRing,
  PackageCheck,
  Truck,
  Receipt,
  RefreshCw,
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
  manageCustomerOrder,
} from './actions';

/* =====================================================
   GOLDEN ROSE — CUSTOMER ORDER MANAGEMENT
===================================================== */

export const metadata: Metadata = {
  title: 'Customer Orders | Golden Rose Perfume',

  description:
    'Manage customer order requests, link invoices and record verified order fulfillment.',
};

const ROUTE = '/workspace/customer-orders';

const card =
  'grid min-w-0 gap-4 rounded-2xl border border-gr-border bg-gr-surface p-4 sm:p-6';

const field =
  'min-h-11 w-full rounded-lg border border-gr-border bg-gr-surface-alt px-3 py-2 text-gr-text';

const button =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-gr-border bg-gr-button px-4 py-2 text-sm font-semibold text-gr-text disabled:opacity-60';

const secondary =
  'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-gr-border px-4 py-2 text-sm font-medium text-gr-text';

const moneyFormatter = new Intl.NumberFormat(
  'en-NG',
  {
    style: 'currency',
    currency: 'NGN',
  },
);

const dateFormatter = new Intl.DateTimeFormat(
  'en-NG',
  {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Lagos',
  },
);

const stageLabels: Record<string, string> = {
  prepared: 'Request recorded',
  contacted: 'Store contacted',
  confirmed: 'Request confirmed',
  cancelled: 'Cancelled',
  awaiting_payment: 'Awaiting payment',
  partially_paid: 'Partial payment verified',
  paid: 'Payment verified',
  preparing: 'Preparing order',
  dispatched: 'Dispatched',
  delivered: 'Delivered',
  invoice_voided: 'Invoice voided',
};

type ReceiptReference = {
  number: string;
  amountMinor: number;
  recordedAt: string;
};

type Invoice = {
  number: string;
  state: 'issued' | 'voided';
  issuedAt: string;
  totalMinor: number;
  paidMinor: number;
  balanceMinor: number | null;
  receipts: ReceiptReference[];
};

type Tracking = {
  stage: string;
  invoice: Invoice | null;

  events: {
    stage: string;
    at: string;
  }[];
};

type OrderItem = {
  variantId: string;
  name: string;
  sku?: string | null;
  sizeMl?: number | null;
  quantity: number;
  priceMinor: number;
};

type CustomerOrder = {
  id: string;
  reference: string;
  createdAt: string;
  updatedAt: string;
  status: string;
  customerName: string;
  phone: string;
  email: string | null;
  delivery: string;
  items: OrderItem[];
  totalMinor: number;
  currency: 'NGN';
  tracking: Tracking;
};

type PageParams = Promise<{
  page?: string | string[];
}>;

/* =====================================================
   FORMATTING
===================================================== */

function amount(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) {
    return 'Unavailable';
  }

  return moneyFormatter.format(value / 100);
}

function when(value: string) {
  const date = new Date(value);

  return Number.isFinite(date.getTime())
    ? dateFormatter.format(date)
    : 'Date unavailable';
}

function stageLabel(stage: string) {
  return stageLabels[stage] ?? 'Status unavailable';
}

/* =====================================================
   ORDER STATUS CHANGE
===================================================== */

function OrderAction({
  id,
  command,
  status,
  label,
  confirmation,
}: {
  id: string;
  command: 'enquiry' | 'advance';
  status: string;
  label: string;
  confirmation: string;
}) {
  return (
    <ActionForm
      action={manageCustomerOrder}
      className="grid gap-3 rounded-xl border border-gr-border p-3"
    >
      <input
        type="hidden"
        name="id"
        value={id}
      />

      <input
        type="hidden"
        name="command"
        value={command}
      />

      <input
        type="hidden"
        name="status"
        value={status}
      />

      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="confirm"
          required
          className="mt-1"
        />

        <span>{confirmation}</span>
      </label>

      <ActionButton
        type="submit"
        className={button}
        pendingLabel="Updating order…"
      >
        {label}
      </ActionButton>
    </ActionForm>
  );
}

/* =====================================================
   LINK EXISTING ISSUED INVOICE
===================================================== */

function InvoiceLinkForm({
  order,
}: {
  order: CustomerOrder;
}) {
  return (
    <ActionForm
      action={manageCustomerOrder}
      className="grid gap-4 rounded-xl border border-gr-border bg-gr-surface-alt p-4"
    >
      <input
        type="hidden"
        name="id"
        value={order.id}
      />

      <input
        type="hidden"
        name="command"
        value="link"
      />

      <div className="grid gap-2">
        <h3 className="font-semibold text-gr-text">
          Link an issued invoice
        </h3>

        <p className="text-sm leading-6 text-gr-muted">
          Create or issue the invoice using Invoice Studio.
          Its recipient email must match the customer's
          verified account email. The product variants
          and quantities must match this enquiry.
        </p>

        <Link
          href="/workspace/invoices"
          className={secondary}
        >
          <FileText size={17} />
          Open Invoice Studio
        </Link>
      </div>

      <label className="grid gap-2 text-sm font-medium">
        Invoice number

        <input
          name="invoiceNumber"
          type="text"
          inputMode="numeric"
          pattern="[0-9]{1,15}"
          maxLength={15}
          required
          placeholder="Enter numeric invoice number"
          className={field}
        />
      </label>

      <p className="text-xs leading-5 text-gr-muted">
        Linking is available only for enquiries
        associated with a registered customer.
        The invoice must not already belong
        to another order.
      </p>

      <label className="flex items-start gap-2 text-sm">
        <input
          name="confirm"
          type="checkbox"
          required
          className="mt-1"
        />

        <span>
          I have checked this invoice belongs
          to this customer and order.
        </span>
      </label>

      <ActionButton
        type="submit"
        className={button}
        pendingLabel="Checking invoice…"
      >
        Link invoice
      </ActionButton>
    </ActionForm>
  );
}

/* =====================================================
   VERIFIED FINANCIAL SUMMARY
===================================================== */

function InvoiceSummary({
  invoice,
}: {
  invoice: Invoice;
}) {
  return (
    <section className="grid gap-4 rounded-xl border border-gr-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid gap-1">
          <h3 className="font-semibold text-gr-text">
            Invoice #{invoice.number}
          </h3>

          <p className="text-xs text-gr-muted">
            Issued {when(invoice.issuedAt)}
          </p>
        </div>

        <Link
          href="/workspace/invoices"
          className={secondary}
        >
          <FileText size={16} />
          Invoice Studio
        </Link>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="grid gap-1 rounded-lg bg-gr-surface-alt p-3">
          <span className="text-xs text-gr-muted">
            Invoice total
          </span>

          <strong className="text-lg text-gr-text">
            {amount(invoice.totalMinor)}
          </strong>
        </div>

        <div className="grid gap-1 rounded-lg bg-gr-surface-alt p-3">
          <span className="text-xs text-gr-muted">
            Verified paid
          </span>

          <strong className="text-lg text-gr-text">
            {amount(invoice.paidMinor)}
          </strong>
        </div>

        <div className="grid gap-1 rounded-lg bg-gr-surface-alt p-3">
          <span className="text-xs text-gr-muted">
            Outstanding balance
          </span>

          <strong className="text-lg text-gr-text">
            {invoice.balanceMinor === null
              ? 'Voided'
              : amount(invoice.balanceMinor)}
          </strong>
        </div>
      </div>

      {invoice.state === 'voided' ? (
        <p role="alert" className="text-sm text-gr-muted">
          The linked invoice has been voided.
          Fulfillment cannot proceed.
          Review the financial record in Invoice Studio.
        </p>
      ) : (
        <p className="text-sm leading-6 text-gr-muted">
          Payment totals are read from verified billing
          records. Pending or rejected payment evidence
          does not count toward the verified balance.
        </p>
      )}

      {invoice.receipts.length > 0 ? (
        <div className="grid gap-3 border-t border-gr-border pt-4">
          <h4 className="flex items-center gap-2 font-medium">
            <Receipt size={18} />
            Allocated POS receipts
          </h4>

          {invoice.receipts.map(receipt => (
            <div
              key={receipt.number}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-gr-surface-alt p-3"
            >
              <div className="grid gap-1">
                <strong className="text-sm">
                  POS receipt #{receipt.number}
                </strong>

                <span className="text-xs text-gr-muted">
                  {when(receipt.recordedAt)}
                </span>
              </div>

              <strong className="text-sm">
                {amount(receipt.amountMinor)}
              </strong>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

/* =====================================================
   ORDER FULFILLMENT CONTROLS
===================================================== */

function FulfillmentControls({
  order,
}: {
  order: CustomerOrder;
}) {
  const stage = order.tracking.stage;

  if (stage === 'paid') {
    return (
      <OrderAction
        id={order.id}
        command="advance"
        status="preparing"
        label="Mark as preparing"
        confirmation="The order has entered the store’s preparation process."
      />
    );
  }

  if (stage === 'preparing') {
    return (
      <OrderAction
        id={order.id}
        command="advance"
        status="dispatched"
        label="Record dispatch"
        confirmation="The actual customer order has been handed over for delivery or dispatch."
      />
    );
  }

  if (stage === 'dispatched') {
    return (
      <OrderAction
        id={order.id}
        command="advance"
        status="delivered"
        label="Confirm delivery"
        confirmation="I have confirmed that the customer received the order."
      />
    );
  }

  if (stage === 'delivered') {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-gr-border p-4">
        <PackageCheck size={24} />

        <div className="grid gap-1">
          <strong>Order delivered</strong>

          <span className="text-sm text-gr-muted">
            Fulfillment is complete.
          </span>
        </div>
      </div>
    );
  }

  if (
    stage === 'awaiting_payment' ||
    stage === 'partially_paid'
  ) {
    return (
      <div className="grid gap-3 rounded-xl border border-gr-border p-4">
        <strong>Awaiting verified payment</strong>

        <p className="text-sm leading-6 text-gr-muted">
          Complete payment reconciliation in
          Invoice Studio before starting
          the fulfillment process.
        </p>

        <Link
          href="/workspace/invoices"
          className={secondary}
        >
          Manage invoice payments
          <ArrowRight size={16} />
        </Link>
      </div>
    );
  }

  return null;
}

/* =====================================================
   CUSTOMER ORDER CARD
===================================================== */

function OrderCard({
  order,
}: {
  order: CustomerOrder;
}) {
  const invoice = order.tracking.invoice;

  return (
    <article className={card}>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-gr-surface-alt">
            <ClipboardList size={25} />
          </div>

          <div className="min-w-0">
            <h2 className="break-words text-lg font-semibold text-gr-text">
              {order.reference}
            </h2>

            <p className="text-xs text-gr-muted">
              {when(order.createdAt)}
            </p>
          </div>
        </div>

        <span className="rounded-full border border-gr-border px-3 py-2 text-xs font-semibold">
          {stageLabel(order.tracking.stage)}
        </span>
      </header>

      <Link href={`${ROUTE}/${encodeURIComponent(order.reference)}`} className={button}>
        Open order and review products <ArrowRight size={17} />
      </Link>

      {/* CUSTOMER CONTACT INFORMATION */}

      <section className="grid gap-3 rounded-xl bg-gr-surface-alt p-4 sm:grid-cols-2">
        <div className="grid min-w-0 gap-1">
          <span className="text-xs text-gr-muted">
            Customer
          </span>

          <strong className="break-words text-sm">
            {order.customerName}
          </strong>

          <span className="break-words text-sm">
            {order.phone}
          </span>

          {order.email ? (
            <span className="break-all text-sm text-gr-muted">
              {order.email}
            </span>
          ) : null}
        </div>

        <div className="grid min-w-0 gap-1">
          <span className="text-xs text-gr-muted">
            Delivery information
          </span>

          <p className="whitespace-pre-wrap break-words text-sm">
            {order.delivery || 'Not supplied'}
          </p>
        </div>
      </section>

      {/* ORIGINAL REQUESTED PRODUCTS */}

      <details className="rounded-xl border border-gr-border">
        <summary className="cursor-pointer p-4 font-medium">
          Requested products
          {' · '}
          {order.items.reduce(
            (sum, item) => sum + item.quantity,
            0,
          )}
          {' items'}
        </summary>

        <div className="grid gap-3 border-t border-gr-border p-4">
          {order.items.map((item, index) => (
            <div
              key={`${item.variantId}-${index}`}
              className="flex flex-wrap items-start justify-between gap-3 border-b border-gr-border pb-3 last:border-b-0"
            >
              <div className="min-w-0">
                <strong className="break-words text-sm">
                  {item.name}
                </strong>

                <p className="text-xs text-gr-muted">
                  {[
                    item.sizeMl
                      ? `${item.sizeMl} ml`
                      : '',

                    item.sku
                      ? `SKU: ${item.sku}`
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>

                <p className="text-sm text-gr-muted">
                  {item.quantity}
                  {' × '}
                  {amount(item.priceMinor)}
                </p>
              </div>

              <strong className="text-sm">
                {amount(
                  item.priceMinor * item.quantity,
                )}
              </strong>
            </div>
          ))}

          <div className="flex flex-wrap justify-between gap-2">
            <span className="text-sm text-gr-muted">
              Current product subtotal
            </span>

            <strong>
              {amount(order.totalMinor)}
            </strong>
          </div>
        </div>
      </details>

      {/* ENQUIRY STATUS MANAGEMENT */}

      {order.status === 'prepared' ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <OrderAction
            id={order.id}
            command="enquiry"
            status="contacted"
            label="Record customer contact"
            confirmation="Contact has been made regarding this enquiry."
          />

          <OrderAction
            id={order.id}
            command="enquiry"
            status="cancelled"
            label="Cancel request"
            confirmation="I confirm this enquiry should be cancelled."
          />
        </div>
      ) : null}

      {order.status === 'contacted' ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Link href={`${ROUTE}/${encodeURIComponent(order.reference)}`} className={button}>Review availability and confirm</Link>

          <OrderAction
            id={order.id}
            command="enquiry"
            status="cancelled"
            label="Cancel request"
            confirmation="I confirm this enquiry should be cancelled."
          />
        </div>
      ) : null}

      {/* ACTUAL INVOICE ASSOCIATION */}

      {order.status === 'confirmed' &&
      !invoice ? (
        <InvoiceLinkForm order={order} />
      ) : null}

      {invoice ? (
        <InvoiceSummary invoice={invoice} />
      ) : null}

      {/* ACTUAL FULFILLMENT */}

      <FulfillmentControls order={order} />

      {/* AUDITABLE LIFECYCLE HISTORY */}

      <details className="rounded-xl border border-gr-border">
        <summary className="cursor-pointer p-4 font-medium">
          Order activity
        </summary>

        <div className="grid gap-3 border-t border-gr-border p-4">
          {order.tracking.events.length === 0 ? (
            <p className="text-sm text-gr-muted">
              No additional order activity recorded.
            </p>
          ) : (
            order.tracking.events.map(event => (
              <div
                key={`${event.stage}-${event.at}`}
                className="flex flex-wrap items-center justify-between gap-2 border-b border-gr-border pb-3 last:border-b-0"
              >
                <span className="text-sm font-medium">
                  {stageLabel(event.stage)}
                </span>

                <span className="text-xs text-gr-muted">
                  {when(event.at)}
                </span>
              </div>
            ))
          )}
        </div>
      </details>
    </article>
  );
}

/* =====================================================
   AUTHORIZED OWNER WORKSPACE
===================================================== */

async function AuthorizedCustomerOrders({
  searchParams,
}: {
  searchParams: PageParams;
}) {
  const staff = await requireStaff();

  if (staff.role !== 'owner') {
    notFound();
  }

  const params = await searchParams;

  const rawPage =
    typeof params.page === 'string'
      ? Number(params.page)
      : 1;

  const page =
    Number.isSafeInteger(rawPage) &&
    rawPage >= 1 &&
    rawPage <= 5001
      ? rawPage
      : 1;

  const client = await createClient();

  const { data, error } =
    await client.rpc(
      'gr_customer_order_manage',

      {
        p_action: 'list',

        p_input: {
          offset: (page - 1) * 20,
        },
      },
    );

  const valid =
    !error &&
    data &&
    typeof data === 'object' &&
    Array.isArray(data.items);

  const orders: CustomerOrder[] =
    valid
      ? data.items as CustomerOrder[]
      : [];

  const hasMore =
    valid && data.hasMore === true;

  return (
    <main className="grid min-w-0 gap-6">
      <header className={card}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="grid max-w-3xl gap-2">
            <span className="text-xs font-semibold uppercase tracking-widest text-gr-muted">
              Customer fulfillment
            </span>

            <h1 className="text-2xl font-semibold text-gr-text sm:text-3xl">
              Customer orders
            </h1>

            <p className="text-sm leading-6 text-gr-muted">
              Review customer order requests, link issued
              invoices and manage delivery progress.
              Payment and receipt information is read
              directly from verified billing records.
            </p>
          </div>

          <Link
            href={`${ROUTE}?page=${page}`}
            className={secondary}
          >
            <RefreshCw size={17} />
            Refresh orders
          </Link>
        </div>

        <div className="flex flex-wrap gap-3">
          <Link
            href="/workspace/invoices"
            className={secondary}
          >
            <FileText size={18} />
            Invoice Studio
          </Link>

          <Link
            href="/workspace/customer-engagement"
            className={secondary}
          >
            <BellRing size={18} />
            Customer Engagement
          </Link>
        </div>
      </header>

      <section className="grid gap-3 sm:grid-cols-3">
        <div className={card}>
          <ClipboardList size={24} />

          <strong>Review and confirm</strong>

          <p className="text-sm leading-6 text-gr-muted">
            Process customer enquiries before
            associating invoices.
          </p>
        </div>

        <div className={card}>
          <Receipt size={24} />

          <strong>Verified financial records</strong>

          <p className="text-sm leading-6 text-gr-muted">
            Payments must be verified through
            the existing billing system.
          </p>
        </div>

        <div className={card}>
          <Truck size={24} />

          <strong>Fulfillment and notifications</strong>

          <p className="text-sm leading-6 text-gr-muted">
            Record preparation, dispatch and delivery.
            Customers receive private in-app updates.
          </p>
        </div>
      </section>

      {!valid ? (
        <section className={card}>
          <h2 className="text-lg font-semibold">
            Customer orders unavailable
          </h2>

          <p role="alert" className="text-sm text-gr-muted">
            {error?.code === 'PGRST202'
              ? 'The customer order lifecycle migration is unavailable.'
              : 'Unable to load customer orders. Verify the owner session and refresh the page.'}
          </p>
        </section>
      ) : orders.length === 0 ? (
        <section className={card}>
          <ClipboardList size={34} />

          <h2 className="text-lg font-semibold">
            No customer orders on this page
          </h2>

          <p className="text-sm leading-6 text-gr-muted">
            Order requests submitted through
            the website or customer application
            will appear here when recorded.
          </p>
        </section>
      ) : (
        <section className="grid min-w-0 gap-5 xl:grid-cols-2">
          {orders.map(order => (
            <OrderCard
              key={order.id}
              order={order}
            />
          ))}
        </section>
      )}

      <nav
        aria-label="Order pagination"
        className="flex flex-wrap items-center justify-between gap-3"
      >
        <span className="text-sm text-gr-muted">
          Page {page}
        </span>

        <div className="flex gap-2">
          {page > 1 ? (
            <Link
              href={`${ROUTE}?page=${page - 1}`}
              className={secondary}
            >
              Previous
            </Link>
          ) : null}

          {hasMore && page < 5001 ? (
            <Link
              href={`${ROUTE}?page=${page + 1}`}
              className={secondary}
            >
              Next page
              <ArrowRight size={16} />
            </Link>
          ) : null}
        </div>
      </nav>
    </main>
  );
}

/* =====================================================
   PAGE ENTRY
===================================================== */

export default function CustomerOrdersPage({
  searchParams,
}: {
  searchParams: PageParams;
}) {
  return (
    <Suspense
      fallback={
        <p
          role="status"
          className="p-5 text-sm text-gr-muted"
        >
          Loading customer orders…
        </p>
      }
    >
      <AuthorizedCustomerOrders
        searchParams={searchParams}
      />
    </Suspense>
  );
}