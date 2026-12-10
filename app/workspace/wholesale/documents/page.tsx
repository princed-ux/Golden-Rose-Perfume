
import type { Metadata } from 'next';

import { Suspense } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import {
  ArrowLeft,
  ArrowRight,
  FileText,
  Printer,
  Search,
} from 'lucide-react';

import {
  WorkspacePageHeader,
  WorkspaceNotice,
  workspaceSecondary,
} from '@/src/components/workspace/page-layout';

import {
  requireStaff,
} from '@/src/lib/golden-rose/staff';

import {
  UUID,
} from '@/src/lib/golden-rose/contracts';

import {
  loadMyPermissions,
} from '../../permissions/actions';

import {
  loadWholesaleLocations,
  loadWholesaleOrders,
  loadWholesaleDetails,
  type WholesaleDetails,
} from '../actions';

import {
  PrintWholesaleDocument,
} from './print-button';

import './print.css';

/* =====================================================
   GOLDEN ROSE PERFUME
   WHOLESALE PRINTING STUDIO
===================================================== */

export const metadata: Metadata = {
  title: 'Wholesale Documents | Golden Rose Perfume',

  description:
    'Print saved wholesale sales, supply documents and blank handwritten order sheets.',

  robots: {
    index: false,
    follow: false,
  },
};

const ROUTE =
  '/workspace/wholesale/documents';

type PageParams = Promise<
  Record<string, string | string[] | undefined>
>;

const moneyFormatter =
  new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
  });

function money(
  minor: number | undefined,
): string {
  if (
    typeof minor !== 'number' ||
    !Number.isSafeInteger(minor)
  ) {
    return '—';
  }

  return moneyFormatter.format(
    minor / 100,
  );
}

function dateLabel(
  value: string | null,
): string {
  if (!value) return '—';

  const date = new Date(value);

  if (
    Number.isNaN(date.getTime())
  ) {
    return '—';
  }

  return new Intl.DateTimeFormat(
    'en-NG',
    {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Africa/Lagos',
    },
  ).format(date);
}

function first(
  value: string | string[] | undefined,
): string {
  return typeof value === 'string'
    ? value
    : '';
}

function listingUrl(
  search: string,
  offset = 0,
) {
  const query =
    new URLSearchParams();

  if (search) {
    query.set('q', search);
  }

  if (offset > 0) {
    query.set(
      'offset',
      String(offset),
    );
  }

  return query.size

    ? `${ROUTE}?${query.toString()}`

    : ROUTE;
}

/* =====================================================
   PRINT DOCUMENT HEADER
===================================================== */

function DocumentHeader({
  title,
  subtitle,
}: {
  title: string;
  subtitle: string;
}) {
  return (
    <header className="gr-wholesale-print__header">

      <div className="gr-wholesale-print__brand">

        <Image
          src="/assets/brand/golden-rose-logo.png"
          alt="Golden Rose Perfume"
          width={68}
          height={76}
          className="gr-wholesale-print__logo"
        />

        <div>
          <h2>GOLDEN ROSE PERFUME</h2>

          <p>Beauty of Fragrance</p>

          <p className="gr-wholesale-print__website">
            goldenroseperfume.com.ng
          </p>
        </div>

      </div>

      <div className="gr-wholesale-print__heading">
        <h1>{title}</h1>

        <p>{subtitle}</p>
      </div>

    </header>
  );
}

/* =====================================================
   SIGNATURE AND DELIVERY ACKNOWLEDGEMENT

   Leave handwritten signature areas blank.

   Printing a document is not confirmation
   of actual payment or delivery.
===================================================== */

function Signatures() {
  return (
    <section className="gr-wholesale-print__signatures">

      <div>
        <div className="gr-wholesale-print__sign-line" />

        <strong>Authorized supplier signature</strong>

        <span>Name: ______________________</span>

        <span>Date: _______________________</span>
      </div>

      <div>
        <div className="gr-wholesale-print__sign-line" />

        <strong>Customer / receiver signature</strong>

        <span>Name: ______________________</span>

        <span>Date: _______________________</span>
      </div>

    </section>
  );
}

/* =====================================================
   BLANK HANDWRITTEN WHOLESALE ORDER SHEET

   This is deliberately not numbered.

   No financial or inventory transaction is created
   until the completed order is recorded separately.
===================================================== */

function BlankOrderSheet({
  rows,
}: {
  rows: number;
}) {
  return (
    <article
      id="gr-wholesale-print"
      className="gr-wholesale-print"
    >

      <DocumentHeader
        title="Wholesale Order Sheet"
        subtitle="Manual order / supply request"
      />

      <div className="gr-wholesale-print__notice">
        Unrecorded form — not an issued invoice
        or proof of payment.
      </div>

      <section className="gr-wholesale-print__fields">

        <div>
          <span>Business / customer name</span>
          <div />
        </div>

        <div>
          <span>Order date</span>
          <div />
        </div>

        <div>
          <span>Contact person / telephone</span>
          <div />
        </div>

        <div>
          <span>Store / supplier</span>
          <div />
        </div>

        <div className="gr-wholesale-print__wide">
          <span>Delivery address</span>
          <div />
        </div>

      </section>

      <table className="gr-wholesale-print__table">

        <colgroup>
          <col style={{ width: '6%' }} />
          <col style={{ width: '33%' }} />
          <col style={{ width: '13%' }} />
          <col style={{ width: '12%' }} />
          <col style={{ width: '12%' }} />
          <col style={{ width: '12%' }} />
          <col style={{ width: '12%' }} />
        </colgroup>

        <thead>
          <tr>
            <th scope="col">S/N</th>
            <th scope="col">Product / fragrance</th>
            <th scope="col">Pack / size</th>
            <th scope="col">Qty</th>
            <th scope="col">Bottles</th>
            <th scope="col">Unit ₦</th>
            <th scope="col">Total ₦</th>
          </tr>
        </thead>

        <tbody>
          {Array.from(
            { length: rows },
            (_, index) => (
              <tr
                key={index}
                className="gr-wholesale-print__blank-row"
              >
                <td>{index + 1}</td>
                <td />
                <td />
                <td />
                <td />
                <td />
                <td />
              </tr>
            ),
          )}
        </tbody>

      </table>

      <section className="gr-wholesale-print__totals">

        <div>
          <span>Subtotal</span>
          <span>₦ __________________</span>
        </div>

        <div>
          <span>Discount</span>
          <span>₦ __________________</span>
        </div>

        <div>
          <span>Total</span>
          <span>₦ __________________</span>
        </div>

        <div>
          <span>Amount received</span>
          <span>₦ __________________</span>
        </div>

        <div>
          <strong>Balance outstanding</strong>
          <span>₦ __________________</span>
        </div>

      </section>

      <section className="gr-wholesale-print__notes">
        <strong>Notes / delivery instructions</strong>

        <div />

        <div />
      </section>

      <Signatures />

      <footer className="gr-wholesale-print__footer">
        Record completed manual orders in Golden
        Rose Wholesale Sales before treating them
        as financial or inventory transactions.
      </footer>

    </article>
  );
}

/* =====================================================
   SAVED WHOLESALE SALES DOCUMENT

   The existing wholesale database remains the
   source of truth for prices, quantities, payments
   and dispatch status.
===================================================== */

function SavedWholesaleDocument({
  details,
  locationName,
}: {
  details: WholesaleDetails;
  locationName: string;
}) {
  const {
    order,
    lines,
  } = details;

  const showFinancials =
    typeof order.total_minor === 'number' &&
    typeof order.paid_minor === 'number' &&
    typeof order.balance_minor === 'number' &&

    lines.every(
      line =>
        typeof line.package_price_minor === 'number' &&
        typeof line.line_total_minor === 'number',
    );

  const bottleCount =
    lines.reduce(
      (total, line) =>
        total + line.base_quantity,
      0,
    );

  return (
    <article
      id="gr-wholesale-print"
      className="gr-wholesale-print"
    >

      <DocumentHeader
        title={
          showFinancials
            ? 'Wholesale Sales Statement'
            : 'Wholesale Supply Document'
        }
        subtitle="Recorded business customer order"
      />

      <section className="gr-wholesale-print__metadata">

        <div>
          <span>Order reference</span>

          <strong className="gr-wholesale-print__reference">
            {order.id}
          </strong>
        </div>

        <div>
          <span>Recorded date</span>

          <strong>
            {dateLabel(order.created_at)}
          </strong>
        </div>

        <div>
          <span>Business customer</span>

          <strong>
            {order.business_name}
          </strong>
        </div>

        <div>
          <span>Selling location</span>

          <strong>
            {locationName}
          </strong>
        </div>

        <div>
          <span>Contact</span>

          <strong>
            {order.contact || 'Not provided'}
          </strong>
        </div>

        <div>
          <span>Dispatch status</span>

          <strong>
            {order.dispatched_at
              ? 'Dispatched'
              : 'Awaiting dispatch'}
          </strong>
        </div>

        <div className="gr-wholesale-print__wide">
          <span>Delivery address</span>

          <strong>
            {order.delivery_address ||
              'Collection / not provided'}
          </strong>
        </div>

      </section>

      {/* TABLE USES SAVED PACK AND BOTTLE QUANTITIES */}

      <table className="gr-wholesale-print__table">

        <colgroup>
          <col style={{ width: '5%' }} />
          <col />

          <col style={{ width: '14%' }} />
          <col style={{ width: '10%' }} />
          <col style={{ width: '10%' }} />

          {showFinancials && (
            <>
              <col style={{ width: '15%' }} />
              <col style={{ width: '16%' }} />
            </>
          )}
        </colgroup>

        <thead>
          <tr>
            <th scope="col">S/N</th>
            <th scope="col">Product / SKU</th>
            <th scope="col">Pack / unit</th>
            <th scope="col">Qty</th>
            <th scope="col">Bottles</th>

            {showFinancials && (
              <>
                <th scope="col">Unit price</th>
                <th scope="col">Amount</th>
              </>
            )}
          </tr>
        </thead>

        <tbody>
          {lines.map((line, index) => (
            <tr key={line.line_id}>

              <td>{index + 1}</td>

              <td>
                <strong>{line.product_name}</strong>

                {line.sku && (
                  <small>SKU: {line.sku}</small>
                )}
              </td>

              <td>
                {line.unit_name}

                <small>
                  {line.units_per_package} bottle(s)
                </small>
              </td>

              <td className="gr-wholesale-print__number">
                {line.package_quantity}
              </td>

              <td className="gr-wholesale-print__number">
                {line.base_quantity}
              </td>

              {showFinancials && (
                <>
                  <td className="gr-wholesale-print__number">
                    {money(line.package_price_minor)}
                  </td>

                  <td className="gr-wholesale-print__number">
                    {money(line.line_total_minor)}
                  </td>
                </>
              )}

            </tr>
          ))}
        </tbody>

      </table>

      <section className="gr-wholesale-print__totals">

        <div>
          <span>Product lines</span>
          <strong>{lines.length}</strong>
        </div>

        <div>
          <span>Total individual bottles</span>
          <strong>{bottleCount}</strong>
        </div>

        {showFinancials && (
          <>
            <div>
              <span>Recorded sale total</span>

              <strong>
                {money(order.total_minor)}
              </strong>
            </div>

            <div>
              <span>Recorded payments</span>

              <strong>
                {money(order.paid_minor)}
              </strong>
            </div>

            <div className="gr-wholesale-print__balance">
              <strong>Outstanding balance</strong>

              <strong>
                {money(order.balance_minor)}
              </strong>
            </div>
          </>
        )}

      </section>

      {order.notes && (
        <section className="gr-wholesale-print__notes">
          <strong>Order notes</strong>

          <p>{order.notes}</p>
        </section>
      )}

      <section className="gr-wholesale-print__notes">

        <strong>Delivery acknowledgement</strong>

        <p>
          Dispatch recorded:{' '}

          {order.dispatched_at
            ? dateLabel(order.dispatched_at)
            : 'Not yet recorded'}
        </p>

        <p>
          The signatures below may be completed
          when the goods are handed over.
        </p>

      </section>

      <Signatures />

      <footer className="gr-wholesale-print__footer">
        Generated from the existing Golden Rose
        wholesale sales register.

        {showFinancials
          ? ' This is a sales statement, not a separately issued tax invoice or payment receipt.'
          : ' Financial information is omitted from this supply document.'}
      </footer>

    </article>
  );
}

/* =====================================================
   AUTHORIZED DOCUMENT STUDIO

   Preserve both application-level permissions
   and backend order-specific authorization.
===================================================== */

async function AuthorizedDocuments({
  searchParams,
}: {
  searchParams: PageParams;
}) {
  const staff = await requireStaff();

  const access = await loadMyPermissions();

  if (!access.ok) {
    return (
      <WorkspaceNotice
        tone="error"
        title="Wholesale access unavailable"
      >
        {access.message}
      </WorkspaceNotice>
    );
  }

  if (
    access.data.userId !== staff.userId ||
    access.data.role !== staff.role ||
    !access.data.wholesaleAllowed
  ) {
    notFound();
  }

  const locations =
    await loadWholesaleLocations();

  if (!locations.ok) {
    return (
      <WorkspaceNotice
        tone="error"
        title="Wholesale locations unavailable"
      >
        {locations.message}
      </WorkspaceNotice>
    );
  }

  if (!locations.data.canSell) {
    notFound();
  }

  const params = await searchParams;

  const orderId = first(params.orderId);

  const blank =
    first(params.mode) === 'blank';

  const requestedRows =
    Number(first(params.rows));

  const rows =
    [12, 20, 30].includes(requestedRows)
      ? requestedRows
      : 12;

  const search =
    first(params.q).trim().slice(0, 100);

  const rawOffset =
    Number(first(params.offset) || '0');

  const offset =
    Number.isSafeInteger(rawOffset) &&
    rawOffset >= 0 &&
    rawOffset <= 10000

      ? rawOffset

      : 0;

  /* ===================================================
     BLANK PRINTABLE FORM
  =================================================== */

  if (blank) {
    return (
      <div className="grid min-w-0 gap-5">

        <WorkspacePageHeader
          kicker="Wholesale / Documents"
          title="Blank wholesale order sheet"
          description="Print an empty ruled form to complete by hand. This does not create a sale."
          actions={
            <>
              <Link
                href={ROUTE}
                className={workspaceSecondary}
              >
                <ArrowLeft size={17} />
                All documents
              </Link>

              <PrintWholesaleDocument
                label="Print blank order sheet"
              />
            </>
          }
        />

        <nav
          className="flex flex-wrap gap-2"
          aria-label="Choose number of blank rows"
        >
          {[12, 20, 30].map(count => (
            <Link
              key={count}
              href={`${ROUTE}?mode=blank&rows=${count}`}
              className={workspaceSecondary}
              aria-current={
                rows === count
                  ? 'page'
                  : undefined
              }
            >
              {count} rows
              {rows === count
                ? ' — selected'
                : ''}
            </Link>
          ))}
        </nav>

        <BlankOrderSheet rows={rows} />

      </div>
    );
  }

  /* ===================================================
     EXISTING DIGITAL WHOLESALE ORDER
  =================================================== */

  if (orderId) {
    if (!UUID.test(orderId)) {
      notFound();
    }

    const result =
      await loadWholesaleDetails(orderId);

    if (!result.ok) {
      return (
        <WorkspaceNotice
          tone="error"
          title="Wholesale document unavailable"
        >
          {result.message}
        </WorkspaceNotice>
      );
    }

    const location =
      locations.data.items.find(
        item =>
          item.id.toLowerCase() ===
          result.data.order.location_id.toLowerCase(),
      );

    return (
      <div className="grid min-w-0 gap-5">

        <WorkspacePageHeader
          kicker="Wholesale / Documents"
          title="Saved wholesale document"
          description="Print the existing order or save a PDF copy. No duplicate transaction will be created."
          actions={
            <>
              <Link
                href={ROUTE}
                className={workspaceSecondary}
              >
                <ArrowLeft size={17} />
                All documents
              </Link>

              <PrintWholesaleDocument
                label="Print document / Save PDF"
              />
            </>
          }
        />

        <SavedWholesaleDocument
          details={result.data}
          locationName={
            location?.name ||
            'Recorded selling location'
          }
        />

      </div>
    );
  }

  /* ===================================================
     SEARCHABLE WHOLESALE DOCUMENT REGISTER
  =================================================== */

  const result =
    await loadWholesaleOrders(
      search,
      offset,
    );

  return (
    <div className="grid min-w-0 gap-6">

      <WorkspacePageHeader
        kicker="Wholesale / Documents"
        title="Wholesale Documents"
        description="Print saved business customer orders and clean handwritten order sheets."
        actions={
          <>
            <Link
              href="/workspace/wholesale"
              className={workspaceSecondary}
            >
              <ArrowLeft size={17} />
              Wholesale Sales
            </Link>

            <Link
              href={`${ROUTE}?mode=blank`}
              className={workspaceSecondary}
            >
              <Printer size={17} />
              Print blank sheet
            </Link>
          </>
        }
      />

      <section className="grid gap-4 sm:grid-cols-2">

        <div className="grid gap-3 rounded-xl border border-gr-border bg-gr-surface p-5">
          <FileText size={25} />

          <h2 className="text-lg font-semibold">
            Create a digital order
          </h2>

          <p className="text-sm leading-6 text-gr-muted">
            Enter the customer, fragrances,
            package quantities and negotiated
            prices in Wholesale Sales. Save the
            transaction, then print it here.
          </p>

          <Link
            href="/workspace/wholesale"
            className={workspaceSecondary}
          >
            Open Wholesale Sales

            <ArrowRight size={16} />
          </Link>
        </div>

        <div className="grid gap-3 rounded-xl border border-gr-border bg-gr-surface p-5">
          <Printer size={25} />

          <h2 className="text-lg font-semibold">
            Blank handwritten form
          </h2>

          <p className="text-sm leading-6 text-gr-muted">
            Print a clean table with empty product
            rows, amounts, business information
            and customer signature spaces.
          </p>

          <Link
            href={`${ROUTE}?mode=blank`}
            className={workspaceSecondary}
          >
            Open printable form

            <ArrowRight size={16} />
          </Link>
        </div>

      </section>

      <section className="grid min-w-0 gap-4 rounded-xl border border-gr-border bg-gr-surface p-5">

        <h2 className="text-xl font-semibold">
          Recorded wholesale orders
        </h2>

        <form
          action={ROUTE}
          method="get"
          className="flex flex-wrap items-center gap-3"
          role="search"
        >

          <label className="flex min-w-0 flex-1 items-center gap-3 rounded-lg border border-gr-border bg-gr-surface-alt px-3">

            <Search
              size={18}
              aria-hidden="true"
            />

            <input
              name="q"
              type="search"
              defaultValue={search}
              maxLength={100}
              aria-label="Search wholesale sales"
              placeholder="Search business customers or orders"
              className="min-h-11 min-w-0 flex-1 bg-transparent text-sm outline-none"
            />

          </label>

          <button
            type="submit"
            className={workspaceSecondary}
          >
            Search
          </button>

        </form>

        {!result.ok ? (

          <WorkspaceNotice
            tone="error"
            title="Wholesale register unavailable"
          >
            {result.message}
          </WorkspaceNotice>

        ) : result.data.items.length === 0 ? (

          <p className="py-4 text-sm text-gr-muted">
            No recorded wholesale orders match
            this selection.
          </p>

        ) : (

          <div className="overflow-x-auto">

            <table className="w-full min-w-[650px] border-collapse text-left text-sm">

              <thead>
                <tr className="border-b border-gr-border text-gr-muted">
                  <th scope="col" className="p-3">Business customer</th>
                  <th scope="col" className="p-3">Recorded</th>
                  <th scope="col" className="p-3">Sale total</th>
                  <th scope="col" className="p-3">Document</th>
                </tr>
              </thead>

              <tbody>
                {result.data.items.map(order => (
                  <tr
                    key={order.id}
                    className="border-b border-gr-border"
                  >
                    <td className="p-3 font-medium">
                      {order.business_name}
                    </td>

                    <td className="p-3">
                      {dateLabel(order.created_at)}
                    </td>

                    <td className="p-3">
                      {money(order.total_minor)}
                    </td>

                    <td className="p-3">
                      <Link
                        href={`${ROUTE}?orderId=${encodeURIComponent(order.id)}`}
                        className={workspaceSecondary}
                      >
                        <FileText size={16} />
                        Open document
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>

            </table>

          </div>
        )}

        {result.ok && (
          <nav
            className="flex flex-wrap justify-end gap-3"
            aria-label="Wholesale document pagination"
          >

            {offset > 0 && (
              <Link
                href={listingUrl(
                  search,
                  Math.max(0, offset - 50),
                )}
                className={workspaceSecondary}
              >
                Previous
              </Link>
            )}

            {result.data.hasMore &&
              offset + 50 <= 10000 && (
                <Link
                  href={listingUrl(
                    search,
                    offset + 50,
                  )}
                  className={workspaceSecondary}
                >
                  Next

                  <ArrowRight size={16} />
                </Link>
              )}

          </nav>
        )}

      </section>

    </div>
  );
}

/* =====================================================
   PAGE ENTRY
===================================================== */

export default function WholesaleDocumentsPage({
  searchParams,
}: {
  searchParams: PageParams;
}) {
  return (
    <Suspense
      fallback={
        <p
          role="status"
          className="p-6 text-sm text-gr-muted"
        >
          Loading wholesale documents…
        </p>
      }
    >
      <AuthorizedDocuments
        searchParams={searchParams}
      />
    </Suspense>
  );
}
