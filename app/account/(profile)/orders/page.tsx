import type { Metadata } from 'next';
import { Suspense } from 'react';
import Link from 'next/link';

import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  MessageCircle,
  PackageOpen,
  ShoppingBag,
} from 'lucide-react';

import {
  CustomerAccountShell,
} from '@/src/components/customer-account-shell';

import {
  requireCustomer,
} from '@/src/lib/customer/session';

import {
  createClient,
} from '@/src/lib/supabase/server';

import {
  isRecord,
  ORDER_REFERENCE,
  parsePortalLines,
  portalDate,
  portalMoney,
  validMoney,
  type PortalLine,
} from '@/src/domain/customer-order-portal';

import OrderPortalPanel from './order-portal-panel';

export const metadata: Metadata = {
  title: 'My Orders — Golden Rose Perfume',
};

type Status =
  | 'prepared'
  | 'contacted'
  | 'confirmed'
  | 'cancelled';

type Enquiry = {
  reference: string;
  createdAt: string;
  updatedAt: string;
  status: Status;
  totalMinor: number;
  currency: 'NGN';
  delivery: string;
  items: PortalLine[];
};

type EnquiryPage = {
  items: Enquiry[];
  hasMore: boolean;
};

const statuses: Record<Status, {
  name: string;
  detail: string;
}> = {
  prepared: {
    name: 'Order request received',
    detail:
      'Your order request is recorded. Golden Rose will review product availability.',
  },
  contacted: {
    name: 'Under review',
    detail:
      'The store is reviewing your request and confirming available fragrances.',
  },
  confirmed: {
    name: 'Approved',
    detail:
      'Your request has been approved. Open order details for the latest invoice, payment and delivery information.',
  },
  cancelled: {
    name: 'Cancelled',
    detail:
      'This request has been closed. Do not make payment.',
  },
};

function parseEnquiry(value: unknown): Enquiry {
  if (
    !isRecord(value) ||
    typeof value.reference !== 'string' ||
    !ORDER_REFERENCE.test(value.reference) ||
    typeof value.createdAt !== 'string' ||
    !Number.isFinite(Date.parse(value.createdAt)) ||
    typeof value.updatedAt !== 'string' ||
    !Number.isFinite(Date.parse(value.updatedAt)) ||
    typeof value.status !== 'string' ||
    !Object.hasOwn(statuses, value.status) ||
    value.currency !== 'NGN' ||
    !validMoney(value.totalMinor) ||
    typeof value.delivery !== 'string'
  ) {
    throw new Error(
      'The order history could not be verified.',
    );
  }

  const items = parsePortalLines(value.items);

  if (
    items.reduce(
      (sum, item) =>
        sum + item.quantity * item.priceMinor,
      0,
    ) !== value.totalMinor
  ) {
    throw new Error(
      'The order subtotal could not be verified.',
    );
  }

  return {
    reference: value.reference,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    status: value.status as Status,
    currency: 'NGN',
    totalMinor: value.totalMinor,
    delivery: value.delivery,
    items,
  };
}

async function loadEnquiries(
  offset: number,
): Promise<EnquiryPage> {
  const client = await createClient();

  const { data, error } = await client.rpc(
    'gr_whatsapp_enquiry_my',
    {
      p_limit: 20,
      p_offset: offset,
    },
  );

  if (
    error ||
    !data ||
    !Array.isArray(data.items) ||
    data.items.length > 20 ||
    typeof data.hasMore !== 'boolean'
  ) {
    throw new Error(
      'Your order history is temporarily unavailable. Please retry.',
    );
  }

  return {
    items: data.items.map(parseEnquiry),
    hasMore: data.hasMore,
  };
}

const card =
  'min-w-0 rounded-2xl border border-[var(--gr-theme-border)] bg-[var(--gr-theme-surface)] p-4 shadow-sm sm:p-6';

const muted =
  'text-sm leading-6 text-[var(--gr-theme-muted)]';

function EnquiryCard({
  enquiry,
  viewer,
}: {
  enquiry: Enquiry;
  viewer: string;
}) {
  const status = statuses[enquiry.status];

  return (
    <article className={card}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-widest text-[var(--gr-theme-gold)]">
            Reference
          </p>

          <h3 className="mt-1 break-words font-serif text-xl">
            {enquiry.reference}
          </h3>

          <p className={muted}>
            {portalDate(enquiry.createdAt)}
          </p>
        </div>

        <span className="rounded-lg border border-[var(--gr-theme-border)] bg-[var(--gr-theme-surface-alt)] px-3 py-2 text-xs font-semibold">
          {status.name}
        </span>
      </div>

      <p className={`mt-3 ${muted}`}>
        {status.detail}
      </p>

      <ul className="mt-4 grid gap-3 border-t border-[var(--gr-theme-border)] pt-4 text-sm">
        {enquiry.items.map(item => (
          <li
            key={item.variantId}
            className="flex flex-wrap justify-between gap-3"
          >
            <span className="min-w-0 break-words">
              {item.name}
              {item.sizeMl ? ` · ${item.sizeMl} ml` : ''}
              {' × '}
              {item.quantity}
            </span>

            <strong>
              {portalMoney(
                item.priceMinor * item.quantity,
              )}
            </strong>
          </li>
        ))}
      </ul>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--gr-theme-border)] pt-4">
        <span className={muted}>
          {enquiry.status === 'confirmed'
            ? 'Reviewed product subtotal'
            : 'Requested product subtotal'}
        </span>

        <strong className="text-lg">
          {portalMoney(enquiry.totalMinor)}
        </strong>
      </div>

      {enquiry.delivery && (
        <p className={`mt-3 break-words ${muted}`}>
          Requested delivery: {enquiry.delivery}
        </p>
      )}

      <Link
        href={
          '/account/orders?reference=' +
          encodeURIComponent(enquiry.reference)
        }
        className="grc-button grc-button--gold mt-5"
      >
        View latest order details
        <ArrowRight size={16} />
      </Link>
    </article>
  );
}

type Props = {
  searchParams: Promise<{
    page?: string;
    reference?: string;
  }>;
};

export default function AccountOrdersPage(
  props: Props,
) {
  return (
    <Suspense fallback={
      <p className="grc-loading" role="status">
        Loading your orders…
      </p>
    }>
      <AccountOrders {...props} />
    </Suspense>
  );
}

async function AccountOrders({
  searchParams,
}: Props) {
  const customer = await requireCustomer();
  const params = await searchParams;

  const requestedPage = Number(params.page ?? '1');

  const page =
    Number.isSafeInteger(requestedPage) &&
    requestedPage >= 1 &&
    requestedPage <= 5000
      ? requestedPage
      : 1;

  const reference =
    typeof params.reference === 'string' &&
    ORDER_REFERENCE.test(params.reference)
      ? params.reference
      : null;

  let history: EnquiryPage | null = null;
  let error = '';

  if (!reference) {
    try {
      history = await loadEnquiries((page - 1) * 20);
    } catch (reason) {
      error = reason instanceof Error
        ? reason.message
        : 'Order history could not be loaded.';
    }
  }

  return (
    <CustomerAccountShell
      active="orders"
      name={customer.name}
    >
      <div className="grc-page min-w-0">
        <header className="grc-page__heading">
          <p className="grc-eyebrow">
            YOUR FRAGRANCE JOURNEY
          </p>

          <h1>My orders.</h1>

          <p>
            Follow your approved fragrances, invoices,
            payment verification and delivery progress
            directly from your Golden Rose account.
          </p>
        </header>

        {reference ? (
          <section className="grid min-w-0 gap-4">

            <Link
              href="/account/orders"
              className="grc-button grc-button--soft justify-self-start"
            >
              <ArrowLeft size={16} />
              Back to orders
            </Link>

            <h2 className="break-all font-serif text-2xl">
              {reference}
            </h2>

            <OrderPortalPanel
              viewer={customer.id}
              reference={reference}
            />

          </section>
        ) : error ? (
          <section className="grc-orders-empty" role="alert">
            <h2>Order history unavailable</h2>

            <p>{error}</p>

            <Link
              href={`/account/orders?page=${page}`}
              className="grc-button grc-button--gold"
            >
              Try again
            </Link>
          </section>
        ) : history?.items.length ? (
          <section className="grid min-w-0 gap-4">
            <h2 className="font-serif text-2xl">
              Your orders
            </h2>

            {history.items.map(enquiry => (
              <EnquiryCard
                key={enquiry.reference}
                enquiry={enquiry}
                viewer={customer.id}
              />
            ))}

            <nav
              aria-label="Order history pages"
              className="flex flex-wrap justify-between gap-3"
            >
              {page > 1 ? (
                <Link
                  href={`/account/orders?page=${page - 1}`}
                  className="grc-button grc-button--soft"
                >
                  <ArrowLeft size={16} />
                  Previous
                </Link>
              ) : <span />}

              {history.hasMore && (
                <Link
                  href={`/account/orders?page=${page + 1}`}
                  className="grc-button grc-button--soft"
                >
                  Next
                  <ArrowRight size={16} />
                </Link>
              )}
            </nav>
          </section>
        ) : (
          <section className="grc-orders-empty">
            <span
              className="grc-orders-empty__art"
              aria-hidden="true"
            />

            <div className="grc-panel__heading">
              <MessageCircle size={24} />

              <span className="grc-eyebrow">
                YOUR ORDERS
              </span>
            </div>

            <h2>Your fragrance journey starts here.</h2>

            <p>
              {page > 1
                ? 'No orders on this page.'
                : 'No orders are attached to your account yet.'}
            </p>

            <p>
              Prepare an order from your shopping bag.
              Golden Rose will review availability before
              issuing your final invoice.
            </p>

            {page > 1 && (
              <Link
                href={`/account/orders?page=${page - 1}`}
                className="grc-text-link"
              >
                Previous page
              </Link>
            )}

            <Link
              href="/account/shop?view=bag"
              className="grc-button grc-button--gold"
            >
              Open my fragrance bag
              <ArrowUpRight size={16} />
            </Link>
          </section>
        )}

        <div
          className="grc-quick-grid"
          style={{
            gridTemplateColumns:
              'repeat(auto-fit, minmax(min(100%, 230px), 1fr))',
          }}
        >
          <Link
            href="/account/shop"
            className="grc-quick-card"
          >
            <span className="grc-quick-card__icon">
              <ShoppingBag size={23} />
            </span>

            <div>
              <h2>Discover perfumes</h2>
              <p>Explore the Golden Rose collection.</p>
            </div>

            <ArrowRight
              size={17}
              className="grc-quick-card__arrow"
            />
          </Link>

          <Link
            href="/account/settings"
            className="grc-quick-card"
          >
            <span className="grc-quick-card__icon">
              <PackageOpen size={23} />
            </span>

            <div>
              <h2>Your account</h2>
              <p>Manage your account preferences.</p>
            </div>

            <ArrowRight
              size={17}
              className="grc-quick-card__arrow"
            />
          </Link>
        </div>

      </div>
    </CustomerAccountShell>
  );
}