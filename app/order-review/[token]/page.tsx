import type { Metadata } from 'next';
import { Suspense } from 'react';
import Link from 'next/link';

import {
  createClient,
} from '@/src/lib/supabase/server';

import {
  isRecord,
  ORDER_REFERENCE,
  ORDER_LABELS,
  ORDER_STAGES,
  parsePortalLines,
  parsePaymentInstructions,
  portalMoney,
  validMoney,
  type OrderStage,
  type PortalLine,
  type PaymentInstructions,
} from '@/src/domain/customer-order-portal';

export const metadata: Metadata = {
  title: 'Your Confirmed Order',
  robots: {
    index: false,
    follow: false,
  },
  referrer: 'no-referrer',
};

const TOKEN = /^[a-f0-9]{64}$/;

type Quote = {
  reference: string;
  revision: number;
  stage: OrderStage;
  totalMinor: number;
  originalTotalMinor: number;
  expiresAt: string;
  items: PortalLine[];
  paymentInstructions: PaymentInstructions | null;
  invoice: {
    number: string;
    state: 'issued' | 'voided';
    totalMinor: number;
    paidMinor: number;
    balanceMinor: number | null;
  } | null;
};

function parseQuote(value: unknown): Quote {
  if (
    !isRecord(value) ||
    typeof value.reference !== 'string' ||
    !ORDER_REFERENCE.test(value.reference) ||
    typeof value.revision !== 'number' ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 1 ||
    !ORDER_STAGES.some(stage => stage === value.stage) ||
    !validMoney(value.totalMinor) ||
    !validMoney(value.originalTotalMinor) ||
    typeof value.expiresAt !== 'string' ||
    !Number.isFinite(Date.parse(value.expiresAt)) ||
    Date.parse(value.expiresAt) <= Date.now()
  ) {
    throw new Error('Invalid order summary.');
  }

  const items = parsePortalLines(value.items);

  if (
    items.reduce(
      (sum, item) =>
        sum + item.quantity * item.priceMinor,
      0,
    ) !== value.totalMinor
  ) {
    throw new Error('Invalid order subtotal.');
  }

  let invoice: Quote['invoice'] = null;

  if (value.invoice !== null) {
    const raw = value.invoice;

    if (
      !isRecord(raw) ||
      typeof raw.number !== 'string' ||
      !/^\d{1,19}$/.test(raw.number) ||
      (
        raw.state !== 'issued' &&
        raw.state !== 'voided'
      ) ||
      !validMoney(raw.totalMinor) ||
      !validMoney(raw.paidMinor) ||
      (
        raw.state === 'issued' &&
        (
          !validMoney(raw.balanceMinor) ||
          raw.balanceMinor !==
            Math.max(raw.totalMinor - raw.paidMinor, 0)
        )
      ) ||
      (
        raw.state === 'voided' &&
        raw.balanceMinor !== null
      )
    ) {
      throw new Error('Invalid invoice summary.');
    }

    invoice = {
      number: raw.number,
      state: raw.state,
      totalMinor: raw.totalMinor,
      paidMinor: raw.paidMinor,
      balanceMinor: raw.balanceMinor as number | null,
    };
  }

  const stage = value.stage as OrderStage;

  const mayPay =
    stage !== 'cancelled' &&
    stage !== 'invoice_voided' &&
    invoice?.state === 'issued' &&
    invoice.balanceMinor !== null &&
    invoice.balanceMinor > 0;

  return {
    reference: value.reference,
    revision: value.revision,
    stage,
    totalMinor: value.totalMinor,
    originalTotalMinor: value.originalTotalMinor,
    expiresAt: value.expiresAt,
    items,
    invoice,
    paymentInstructions: mayPay
      ? parsePaymentInstructions(
          value.paymentInstructions,
          value.reference,
        )
      : null,
  };
}

export default function CustomerOrderReviewPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  return (
    <Suspense fallback={
      <p className="p-8 text-center" role="status">
        Loading your order…
      </p>
    }>
      <OrderSummary params={params} />
    </Suspense>
  );
}

function Unavailable() {
  return (
    <main className="mx-auto max-w-xl px-5 py-20 text-center">
      <h1 className="text-2xl font-semibold">
        Order link unavailable
      </h1>

      <p className="mt-4 text-sm opacity-75">
        This link may have expired, been replaced by a
        newer revision or become temporarily unavailable.
        Ask Golden Rose for the latest order information.
      </p>

      <Link
        href="/account/orders"
        className="mt-6 inline-block underline"
      >
        View my orders
      </Link>

      <Link
        href="/"
        className="mt-4 block underline"
      >
        Return to Golden Rose
      </Link>
    </main>
  );
}

const panel =
  'rounded-2xl border border-current/15 p-5 sm:p-7';

async function OrderSummary({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  if (!TOKEN.test(token)) {
    return <Unavailable />;
  }

  let quote: Quote;

  try {
    const client = await createClient();

    const { data, error } = await client.rpc(
      'gr_whatsapp_order_quote',
      {
        p_token: token,
      },
    );

    if (error || !data) {
  throw new Error('Order summary unavailable.');
}

    quote = parseQuote(data);

  } catch {
    return <Unavailable />;
  }

  const invoice = quote.invoice;
  const bank = quote.paymentInstructions;

  const cancelled =
    quote.stage === 'cancelled' ||
    quote.stage === 'invoice_voided';

  const awaitingPayment =
    !cancelled &&
    invoice?.state === 'issued' &&
    invoice.balanceMinor !== null &&
    invoice.balanceMinor > 0;

  const settled =
    !cancelled &&
    invoice?.state === 'issued' &&
    invoice.balanceMinor === 0;

  return (
    <main className="mx-auto grid max-w-2xl gap-6 px-4 py-10 sm:px-6 sm:py-16">

      <header className="text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.3em] opacity-70">
          Golden Rose Perfume
        </p>

        <h1 className="mt-4 text-3xl font-semibold sm:text-4xl">
          {cancelled
            ? 'Order cancelled'
            : 'Your reviewed order'}
        </h1>

        <p className="mt-2 break-all text-sm opacity-70">
          {quote.reference}
        </p>

        <p className="mt-3 font-semibold">
          {ORDER_LABELS[quote.stage]}
        </p>

        <p className="mt-2 text-xs opacity-70">
          Revision {quote.revision}
        </p>
      </header>

      <section className={panel}>
        <h2 className="mb-4 text-lg font-semibold">
          {cancelled
            ? 'Previously reviewed fragrances'
            : 'Confirmed fragrances'}
        </h2>

        {quote.items.map(item => (
          <div
            key={item.variantId}
            className="flex flex-wrap justify-between gap-3 border-b border-current/10 py-4"
          >
            <div className="min-w-0">
              <h3 className="break-words font-medium">
                {item.name}
              </h3>

              <p className="mt-1 text-sm opacity-70">
                {item.sizeMl
                  ? `${item.sizeMl} ml · `
                  : ''}
                {item.quantity} ×{' '}
                {portalMoney(item.priceMinor)}
              </p>
            </div>

            <strong>
              {portalMoney(
                item.quantity * item.priceMinor,
              )}
            </strong>
          </div>
        ))}

        <div className="mt-5 grid gap-3 text-sm">

          {quote.originalTotalMinor !==
            quote.totalMinor && (
              <div className="flex justify-between gap-3">
                <span>Original product subtotal</span>

                <del>
                  {portalMoney(quote.originalTotalMinor)}
                </del>
              </div>
            )}

          <div className="flex justify-between gap-3">
            <span>Reviewed product subtotal</span>

            <strong>
              {portalMoney(quote.totalMinor)}
            </strong>
          </div>

          {invoice && (
            <>
              <div className="flex justify-between gap-3">
                <span>Invoice #{invoice.number}</span>

                <strong>
                  {portalMoney(invoice.totalMinor)}
                </strong>
              </div>

              <div className="flex justify-between gap-3">
                <span>Verified payments</span>

                <strong>
                  {portalMoney(invoice.paidMinor)}
                </strong>
              </div>

              {invoice.balanceMinor !== null && (
                <div className="flex justify-between gap-3 border-t border-current/15 pt-4 text-lg font-semibold">
                  <span>Amount outstanding</span>

                  <span>
                    {portalMoney(invoice.balanceMinor)}
                  </span>
                </div>
              )}
            </>
          )}

        </div>
      </section>

      <section className={panel}>
        <h2 className="text-lg font-semibold">
          Payment and delivery
        </h2>

        {cancelled ? (
          <p role="alert" className="mt-3 text-sm">
            This order or invoice has been cancelled.
            Do not make payment using this link.
          </p>
        ) : settled ? (
          <p className="mt-3 text-sm">
            Your invoice has been fully settled and verified.
            Follow the latest preparation and delivery
            status above.
          </p>
        ) : awaitingPayment ? (
          bank ? (
            <div className="mt-4 grid gap-4">

              <p className="text-sm">
                Transfer the outstanding amount to the
                official Golden Rose receiving account.
              </p>

              <dl className="grid gap-3 rounded-xl border border-current/15 p-4">

                <div>
                  <dt className="text-xs opacity-70">
                    Bank name
                  </dt>

                  <dd className="font-semibold">
                    {bank.bankName}
                  </dd>
                </div>

                <div>
                  <dt className="text-xs opacity-70">
                    Account name
                  </dt>

                  <dd className="break-words font-semibold">
                    {bank.accountName}
                  </dd>
                </div>

                <div>
                  <dt className="text-xs opacity-70">
                    Account number
                  </dt>

                  <dd className="select-all text-xl font-semibold tracking-wider">
                    {bank.accountNumber}
                  </dd>
                </div>

                <div>
                  <dt className="text-xs opacity-70">
                    Transfer reference
                  </dt>

                  <dd className="select-all break-all font-semibold">
                    {bank.reference}
                  </dd>
                </div>

                <div>
                  <dt className="text-xs opacity-70">
                    Amount payable
                  </dt>

                  <dd className="text-xl font-semibold">
                    {portalMoney(invoice!.balanceMinor!)}
                  </dd>
                </div>

              </dl>

              <p className="text-sm leading-relaxed">
                Payment is only confirmed after Golden Rose
                verifies receipt of the transfer. Keep your
                transfer reference. Do not make a duplicate
                payment while verification is pending.
              </p>

            </div>
          ) : (
            <p className="mt-3 text-sm leading-relaxed">
              Your invoice is available, but the official
              receiving account has not been configured.
              Do not transfer money until the store provides
              verified payment instructions.
            </p>
          )
        ) : (
          <p className="mt-3 text-sm leading-relaxed">
            Your products have been reviewed. The official
            invoice and payment instructions will appear
            here when Golden Rose issues the invoice.
            Do not make payment before then.
          </p>
        )}
      </section>

      <Link
        href={`/account/orders?reference=${encodeURIComponent(quote.reference)}`}
        className="rounded-xl border border-current/20 px-5 py-3 text-center text-sm font-semibold"
      >
        Open order in my account
      </Link>

      <p className="text-center text-xs opacity-60">
        This is a private order-summary link.
        Keep it confidential. Refresh this page for the
        latest order and payment information.
        Guest orders are not automatically attached
        to newly created accounts.
      </p>

      <Link
        href="/"
        className="text-center text-sm underline"
      >
        Continue shopping
      </Link>

    </main>
  );
}