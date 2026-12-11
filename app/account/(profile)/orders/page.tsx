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

/* =========================================================
   CUSTOMER ORDER HISTORY CONTRACT
========================================================= */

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

const PAGE_SIZE = 20;

const MAX_PAGE = 5000;

const statuses: Record<
  Status,
  {
    name: string;
    detail: string;
  }
> = {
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

/* =========================================================
   RESPONSE VALIDATION
========================================================= */

function parseEnquiry(
  value: unknown,
): Enquiry {
  if (
    !isRecord(value) ||

    typeof value.reference !== 'string' ||

    !ORDER_REFERENCE.test(value.reference) ||

    typeof value.createdAt !== 'string' ||

    !Number.isFinite(
      Date.parse(value.createdAt),
    ) ||

    typeof value.updatedAt !== 'string' ||

    !Number.isFinite(
      Date.parse(value.updatedAt),
    ) ||

    typeof value.status !== 'string' ||

    !Object.hasOwn(
      statuses,
      value.status,
    ) ||

    value.currency !== 'NGN' ||

    !validMoney(value.totalMinor) ||

    typeof value.delivery !== 'string'
  ) {
    throw new Error(
      'The order history could not be verified.',
    );
  }

  const items = parsePortalLines(
    value.items,
  );

  let total = 0;

  for (const item of items) {
    const amount =
      item.quantity * item.priceMinor;

    if (!validMoney(amount)) {
      throw new Error(
        'An order amount could not be verified.',
      );
    }

    total += amount;

    if (!validMoney(total)) {
      throw new Error(
        'The order subtotal could not be verified.',
      );
    }
  }

  if (total !== value.totalMinor) {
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

/* =========================================================
   AUTHENTICATED CUSTOMER HISTORY

   The authenticated customer determines which
   records are returned by the database.

   An order reference is not an authorization token.
========================================================= */

async function loadEnquiries(
  viewer: string,

  offset: number,
): Promise<EnquiryPage> {
  if (
    !Number.isSafeInteger(offset) ||

    offset < 0 ||

    offset > 100000
  ) {
    throw new Error(
      'Invalid order history page.',
    );
  }

  const client =
    await createClient();

  const {
    data: identity,

    error: identityError,
  } = await client.auth.getUser();

  if (
    identityError ||

    !identity.user ||

    identity.user.id !== viewer ||

    identity.user.is_anonymous
  ) {
    throw new Error(
      'Your customer session changed. Please sign in again.',
    );
  }

  const {
    data,

    error,
  } = await client.rpc(
    'gr_whatsapp_enquiry_my',

    {
      p_limit: PAGE_SIZE,

      p_offset: offset,
    },
  ).abortSignal(
    AbortSignal.timeout(15000),
  );

  if (error) {
    if (
      ['PGRST202', '42883'].includes(
        error.code ?? '',
      )
    ) {
      throw new Error(
        'Order tracking is temporarily unavailable.',
      );
    }

    if (
      error.code === '42501' ||

      error.code === '28000'
    ) {
      throw new Error(
        'Please sign in with your verified customer account.',
      );
    }

    throw new Error(
      'Your order history is temporarily unavailable. Please retry.',
    );
  }

  if (
    !isRecord(data) ||

    !Array.isArray(data.items) ||

    data.items.length > PAGE_SIZE ||

    typeof data.hasMore !== 'boolean'
  ) {
    throw new Error(
      'The order history response could not be verified.',
    );
  }

  const {
    data: current,

    error: currentError,
  } = await client.auth.getUser();

  if (
    currentError ||

    current.user?.id !== viewer ||

    current.user.is_anonymous
  ) {
    throw new Error(
      'Your customer session changed. Please sign in again.',
    );
  }

  return {
    items: data.items.map(parseEnquiry),

    hasMore: data.hasMore,
  };
}

/* =========================================================
   SHARED PRESENTATION
========================================================= */

const card =
  'min-w-0 rounded-2xl border border-[var(--gr-theme-border)] bg-[var(--gr-theme-surface)] p-4 shadow-sm sm:p-6';

const muted =
  'text-sm leading-6 text-[var(--gr-theme-muted)]';

function historyUrl(
  page: number,
) {
  return page > 1
    ? `/account/orders?page=${page}`
    : '/account/orders';
}

function orderUrl(
  reference: string,

  page: number,
) {
  const params = new URLSearchParams({
    reference,
  });

  if (page > 1) {
    params.set(
      'page',

      String(page),
    );
  }

  return `/account/orders?${params.toString()}`;
}

/* =========================================================
   INDIVIDUAL ORDER CARD
========================================================= */

function EnquiryCard({
  enquiry,

  page,
}: {
  enquiry: Enquiry;

  page: number;
}) {
  const status =
    statuses[enquiry.status];

  return (
    <article className={card}>

      <div className="flex flex-wrap items-start justify-between gap-3">

        <div className="min-w-0">

          <p className="text-xs font-semibold uppercase tracking-widest text-[var(--gr-theme-gold)]">
            Reference
          </p>

          <h3 className="mt-1 break-words font-serif text-xl text-[var(--gr-theme-text)]">
            {enquiry.reference}
          </h3>

          <p className={muted}>
            {portalDate(
              enquiry.createdAt,
            )}
          </p>

        </div>

        <span className="max-w-full rounded-lg border border-[var(--gr-theme-border)] bg-[var(--gr-theme-surface-alt)] px-3 py-2 text-xs font-semibold text-[var(--gr-theme-gold)]">
          {status.name}
        </span>

      </div>

      <p className={`mt-3 ${muted}`}>
        {status.detail}
      </p>

      {/* EXISTING PRODUCT SUMMARY */}

      <ul className="mt-4 grid gap-3 border-t border-[var(--gr-theme-border)] pt-4 text-sm text-[var(--gr-theme-text)]">

        {enquiry.items.map(item => (
          <li
            key={item.variantId}

            className="flex min-w-0 flex-wrap justify-between gap-2 sm:flex-nowrap sm:gap-4"
          >

            <span className="min-w-0 break-words">
              {item.name}

              {item.sizeMl
                ? ` · ${item.sizeMl} ml`
                : ''}

              {' × '}

              {item.quantity}
            </span>

            <strong className="shrink-0">
              {portalMoney(
                item.priceMinor *
                  item.quantity,
              )}
            </strong>

          </li>
        ))}

      </ul>

      {/* PRODUCT SUBTOTAL — NOT A PAYMENT RECEIPT */}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--gr-theme-border)] pt-4">

        <span className={muted}>
          {enquiry.status === 'confirmed'
            ? 'Reviewed product subtotal'
            : 'Requested product subtotal'}
        </span>

        <strong className="text-lg text-[var(--gr-theme-text)]">
          {portalMoney(
            enquiry.totalMinor,
          )}
        </strong>

      </div>

      <p className="mt-2 text-xs text-[var(--gr-theme-muted)]">
        This subtotal is not a paid receipt.
        Your final invoice and verified payments
        appear in the order details.
      </p>

      {/* EXISTING DELIVERY INFORMATION */}

      {enquiry.delivery && (
        <p className={`mt-3 break-words ${muted}`}>
          Requested delivery:

          {' '}

          {enquiry.delivery}
        </p>
      )}

      <p className="mt-3 text-xs text-[var(--gr-theme-muted)]">
        Last updated:

        {' '}

        {portalDate(
          enquiry.updatedAt,
        )}
      </p>

      {/* NEW AUTHENTICATED ORDER PORTAL */}

      <Link
        href={orderUrl(
          enquiry.reference,

          page,
        )}

        className="grc-button grc-button--gold mt-5"

        aria-label={
          `View latest order details for ${enquiry.reference}`
        }
      >
        View latest order details

        <ArrowRight
          size={16}

          aria-hidden="true"
        />
      </Link>

    </article>
  );
}

/* =========================================================
   CUSTOMER ORDER PAGE
========================================================= */

type Props = {
  searchParams: Promise<{
    page?: string | string[];

    reference?: string | string[];
  }>;
};

export default function AccountOrdersPage(
  props: Props,
) {
  return (
    <Suspense
      fallback={
        <p
          className="grc-loading"

          role="status"
        >
          Loading your orders…
        </p>
      }
    >
      <AccountOrders {...props} />
    </Suspense>
  );
}

async function AccountOrders({
  searchParams,
}: Props) {
  const customer =
    await requireCustomer();

  const params =
    await searchParams;

  const requestedPage =
    typeof params.page === 'string'
      ? Number(params.page)
      : 1;

  const page =
    Number.isSafeInteger(requestedPage) &&

    requestedPage >= 1 &&

    requestedPage <= MAX_PAGE

      ? requestedPage

      : 1;

  const reference =
    typeof params.reference === 'string' &&

    ORDER_REFERENCE.test(
      params.reference,
    )

      ? params.reference

      : null;

  const invalidReference =
    params.reference !== undefined &&

    params.reference !== '' &&

    reference === null;

  const offset =
    (page - 1) * PAGE_SIZE;

  let history: EnquiryPage | null =
    null;

  let error = '';

  /*
   * Direct order navigation does not require the
   * corresponding history page to have been loaded.
   */

  if (!reference) {
    try {
      history =
        await loadEnquiries(
          customer.id,

          offset,
        );

    } catch (reason) {
      error =
        reason instanceof Error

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

        {invalidReference && (
          <section
            className={card}

            role="alert"
          >

            <h2 className="font-semibold">
              Invalid order reference
            </h2>

            <p className={`mt-2 ${muted}`}>
              The supplied link could not be verified.
              Select your order from the history below.
            </p>

            <Link
              href={historyUrl(page)}

              className="grc-button grc-button--soft mt-4"
            >
              Dismiss
            </Link>

          </section>
        )}

        {/* AUTHENTICATED ORDER DETAIL */}

        {reference ? (
          <section
            aria-labelledby="grc-order-detail-title"

            className="grid min-w-0 gap-4"
          >

            <Link
              href={historyUrl(page)}

              className="grc-button grc-button--soft justify-self-start"
            >
              <ArrowLeft
                size={16}

                aria-hidden="true"
              />

              Back to orders
            </Link>

            <h2
              id="grc-order-detail-title"

              className="break-all font-serif text-2xl text-[var(--gr-theme-text)]"
            >
              {reference}
            </h2>

            <OrderPortalPanel
              key={`${customer.id}:${reference}`}

              viewer={customer.id}

              reference={reference}
            />

          </section>

        ) : error ? (

          /* HISTORY ERROR STATE */

          <section
            className="grc-orders-empty"

            role="alert"
          >

            <h2>
              Order history unavailable
            </h2>

            <p>
              {error}
            </p>

            <Link
              href={historyUrl(page)}

              className="grc-button grc-button--gold"
            >
              Try again
            </Link>

          </section>

        ) : history?.items.length ? (

          /* AUTHENTICATED ORDER LIST */

          <section
            aria-labelledby="grc-orders-title"

            className="grid min-w-0 gap-4"
          >

            <h2
              id="grc-orders-title"

              className="font-serif text-2xl text-[var(--gr-theme-text)]"
            >
              Your orders
            </h2>

            {history.items.map(enquiry => (
              <EnquiryCard
                key={enquiry.reference}

                enquiry={enquiry}

                page={page}
              />
            ))}

            {/* PRESERVED PAGINATION */}

            <nav
              aria-label="Order history pages"

              className="flex flex-wrap items-center justify-between gap-3"
            >

              {page > 1 ? (
                <Link
                  href={historyUrl(
                    page - 1,
                  )}

                  className="grc-button grc-button--soft"
                >
                  <ArrowLeft
                    size={16}

                    aria-hidden="true"
                  />

                  Previous
                </Link>
              ) : (
                <span />
              )}

              <span className="text-xs text-[var(--gr-theme-muted)]">
                Page {page}
              </span>

              {history.hasMore &&
                page < MAX_PAGE && (
                  <Link
                    href={historyUrl(
                      page + 1,
                    )}

                    className="grc-button grc-button--soft"
                  >
                    Next

                    <ArrowRight
                      size={16}

                      aria-hidden="true"
                    />
                  </Link>
                )}

            </nav>

          </section>

        ) : (

          /* ORIGINAL EMPTY ORDER EXPERIENCE */

          <section
            className="grc-orders-empty"

            aria-labelledby="grc-orders-title"
          >

            <span
              className="grc-orders-empty__art"

              aria-hidden="true"
            />

            <div className="grc-panel__heading">

              <MessageCircle
                size={24}

                strokeWidth={1.5}

                aria-hidden="true"
              />

              <span className="grc-eyebrow">
                YOUR ORDERS
              </span>

            </div>

            <h2 id="grc-orders-title">
              Your fragrance journey starts here.
            </h2>

            <p>
              {page > 1

                ? 'No orders on this page.'

                : 'No orders are attached to your account yet.'}
            </p>

            <p>
              Prepare an order from your shopping bag.
              Golden Rose will review availability
              before issuing your final invoice.
            </p>

            <p>
              Orders prepared through WhatsApp while
              signed in remain associated with your
              customer account.
            </p>

            {page > 1 && (
              <Link
                href={historyUrl(
                  page - 1,
                )}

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

              <ArrowUpRight
                size={16}

                aria-hidden="true"
              />
            </Link>

          </section>

        )}

        {/* ORIGINAL CUSTOMER SHOPPING SHORTCUTS */}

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

              <ShoppingBag
                size={23}

                aria-hidden="true"
              />

            </span>

            <div>

              <h2>
                Discover perfumes
              </h2>

              <p>
                Explore the Golden Rose collection.
              </p>

            </div>

            <ArrowRight
              size={17}

              aria-hidden="true"

              className="grc-quick-card__arrow"
            />

          </Link>

          <Link
            href="/account/settings"

            className="grc-quick-card"
          >

            <span className="grc-quick-card__icon">

              <PackageOpen
                size={23}

                aria-hidden="true"
              />

            </span>

            <div>

              <h2>
                Your account
              </h2>

              <p>
                Manage your account preferences.
              </p>

            </div>

            <ArrowRight
              size={17}

              aria-hidden="true"

              className="grc-quick-card__arrow"
            />

          </Link>

        </div>

      </div>

    </CustomerAccountShell>
  );
}