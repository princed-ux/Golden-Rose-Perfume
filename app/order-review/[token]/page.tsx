import type { Metadata } from 'next';
import { Suspense } from 'react';
import Link from 'next/link';

import {
  createClient,
} from '@/src/lib/supabase/server';

export const metadata: Metadata = {
  title: 'Your Confirmed Order',
  robots: {
    index: false,
    follow: false,
  },
  referrer: 'no-referrer',
};

const TOKEN = /^[a-f0-9]{64}$/;

const money = (minor: number) =>
  new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
  }).format(minor / 100);

type Quote = {
  reference: string;
  revision: number;
  stage: string;
  totalMinor: number;
  expiresAt: string;
  items: {
    variantId: string;
    name: string;
    quantity: number;
    sizeMl: number | null;
    priceMinor: number;
  }[];
  invoice: {
    number: string;
    state: string;
    totalMinor: number;
    paidMinor: number;
    balanceMinor: number | null;
  } | null;
};

export default function CustomerOrderReviewPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  return (
    <Suspense
      fallback={
        <p className="p-8 text-center" role="status">
          Loading your order…
        </p>
      }
    >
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
        This link may have expired or been replaced by
        a newer order revision. Ask Golden Rose for
        the latest link.
      </p>

      <Link
        href="/"
        className="mt-6 inline-block underline"
      >
        Return to Golden Rose
      </Link>
    </main>
  );
}

async function OrderSummary({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  if (!TOKEN.test(token)) {
    return <Unavailable />;
  }

  const client = await createClient();

  const { data, error } = await client.rpc(
    'gr_whatsapp_order_quote',
    {
      p_token: token,
    },
  );

  if (error || !data) {
    return <Unavailable />;
  }

  const quote = data as Quote;

  const invoice = quote.invoice;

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
          Your confirmed order
        </h1>

        <p className="mt-2 text-sm opacity-70">
          {quote.reference}
        </p>

        <p className="mt-3 text-sm capitalize">
          {quote.stage.replaceAll('_', ' ')}
        </p>
      </header>

      <section className="rounded-2xl border border-current/15 p-5 sm:p-7">
        <h2 className="mb-4 text-lg font-semibold">
          Confirmed fragrances
        </h2>

        {quote.items.map(item => (
          <div
            key={item.variantId}
            className="flex flex-wrap justify-between gap-3 border-b border-current/10 py-4"
          >
            <div className="min-w-0">
              <h3 className="font-medium">
                {item.name}
              </h3>

              <p className="mt-1 text-sm opacity-70">
                {item.sizeMl
                  ? `${item.sizeMl} ml · `
                  : ''}
                {item.quantity} ×{' '}
                {money(item.priceMinor)}
              </p>
            </div>

            <p className="font-medium">
              {money(
                item.quantity * item.priceMinor,
              )}
            </p>
          </div>
        ))}

        <div className="mt-5 grid gap-3 text-sm">
          <div className="flex justify-between">
            <span>Product subtotal</span>

            <strong>
              {money(quote.totalMinor)}
            </strong>
          </div>

          {invoice && (
            <>
              <div className="flex justify-between">
                <span>
                  Invoice #{invoice.number}
                </span>

                <strong>
                  {money(invoice.totalMinor)}
                </strong>
              </div>

              <div className="flex justify-between">
                <span>Verified payment</span>

                <strong>
                  {money(invoice.paidMinor)}
                </strong>
              </div>

              {invoice.balanceMinor !== null && (
                <div className="flex justify-between border-t border-current/15 pt-4 text-lg font-semibold">
                  <span>Amount outstanding</span>

                  <span>
                    {money(invoice.balanceMinor)}
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      <section className="rounded-2xl border border-current/15 p-5 sm:p-7">
        <h2 className="text-lg font-semibold">
          Payment and delivery
        </h2>

        {cancelled ? (
          <p className="mt-3 text-sm">
            This order or invoice has been cancelled.
            Do not make payment using this link.
          </p>
        ) : settled ? (
          <p className="mt-3 text-sm">
            Your invoice has been fully settled and
            verified. Golden Rose will communicate the
            preparation and delivery arrangements.
          </p>
        ) : awaitingPayment ? (
          <p className="mt-3 text-sm leading-relaxed">
            Payment is by bank transfer. Golden Rose
            will confirm the official bank account
            details in your WhatsApp conversation.
            Please quote your order reference when
            sending payment information. Your order
            will only proceed after payment has been
            verified.
          </p>
        ) : (
          <p className="mt-3 text-sm leading-relaxed">
            Your products have been reviewed.
            Please wait for Golden Rose to send the
            final invoice, delivery arrangements and
            bank-transfer instructions before making
            payment.
          </p>
        )}
      </section>

      <p className="text-center text-xs opacity-60">
        This is a private order-summary link.
        Do not forward it to unrelated persons.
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