'use client';

import {
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  Banknote,
  CheckCircle2,
  ClipboardList,
  Copy,
  MessageCircle,
  RefreshCw,
  Sparkles,
} from 'lucide-react';

import {
  awaitingPayment,
  canConfirmDelivery,
  ORDER_LABELS,
  orderChanges,
  portalDate,
  portalMoney,
  type DeliveryResponse,
  type OrderPortal,
} from '@/src/domain/customer-order-portal';

import {
  confirmOrderDelivery,
  loadOrderPortal,
  type PortalResult,
} from './actions';

const panel =
  'grid min-w-0 gap-4 rounded-xl border border-[var(--gr-theme-border)] bg-[var(--gr-theme-surface)] p-4';

const muted =
  'text-sm leading-6 text-[var(--gr-theme-muted)]';

const button =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[var(--gr-theme-border)] px-4 py-2 text-sm font-semibold disabled:opacity-50';

export default function OrderPortalPanel({
  viewer,
  reference,
}: {
  viewer: string;
  reference: string;
}) {
  return (
    <Portal
      key={`${viewer}:${reference}`}
      viewer={viewer}
      reference={reference}
    />
  );
}

function Portal({
  viewer,
  reference,
}: {
  viewer: string;
  reference: string;
}) {
  const [order, setOrder] =
    useState<OrderPortal | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const active = useRef(false);
  const lock = useRef(false);
  const generation = useRef(0);

  async function perform(
    request: () => Promise<PortalResult>,
    interactive: boolean,
  ) {
    if (lock.current || !active.current) return;

    lock.current = true;

    const current = generation.current;

    if (interactive) {
      setBusy(true);
      setNotice('');
    }

    setError('');

    try {
      const result = await request();

      if (
        !active.current ||
        generation.current !== current
      ) {
        return;
      }

      if (!result.ok) {
        setOrder(null);
        setError(result.message);
        return;
      }

      setOrder(result.order);

    } catch {
      if (
        active.current &&
        generation.current === current
      ) {
        setOrder(null);
        setError(
          'The latest order information could not be loaded.',
        );
      }
    } finally {
      if (
        active.current &&
        generation.current === current
      ) {
        lock.current = false;
        setBusy(false);
      }
    }
  }

  useEffect(() => {
    active.current = true;
    generation.current += 1;
    lock.current = false;

    const refresh = () => {
      if (document.visibilityState === 'visible') {
        void perform(
          () => loadOrderPortal(viewer, reference),
          false,
        );
      }
    };

    refresh();

    const timer = window.setInterval(refresh, 15000);

    document.addEventListener(
      'visibilitychange',
      refresh,
    );

    return () => {
      active.current = false;
      generation.current += 1;
      lock.current = false;

      window.clearInterval(timer);

      document.removeEventListener(
        'visibilitychange',
        refresh,
      );
    };
    // The parent key isolates viewer and reference.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer, reference]);

  function refresh() {
    void perform(
      () => loadOrderPortal(viewer, reference),
      true,
    );
  }

  function respond(response: DeliveryResponse) {
    if (
      !order ||
      order.revision === null ||
      !canConfirmDelivery(order)
    ) {
      return;
    }

    const revision = order.revision;

    void perform(
      () => confirmOrderDelivery(
        viewer,
        reference,
        revision,
        response,
      ),
      true,
    );
  }

  async function copyAccount() {
    const account =
      order?.paymentInstructions?.accountNumber;

    if (!account || busy || lock.current) return;

    try {
      await navigator.clipboard.writeText(account);

      setNotice('Account number copied.');
    } catch {
      setNotice(
        'Select and copy the account number displayed below.',
      );
    }
  }

  if (!order) {
    return (
      <section className={panel}>
        <p role={error ? 'alert' : 'status'}>
          {error || 'Loading the latest order details…'}
        </p>

        {error && (
          <button
            type="button"
            className={button}
            disabled={busy}
            onClick={refresh}
          >
            Retry
          </button>
        )}
      </section>
    );
  }

  const invoice = order.invoice;
  const changes = orderChanges(order);

  const cancelled =
    order.stage === 'cancelled' ||
    order.stage === 'invoice_voided';

  const bank = order.paymentInstructions;

  return (
    <div className="grid min-w-0 gap-4">

      <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 font-semibold">
            <ClipboardList size={19} />
            {ORDER_LABELS[order.stage]}
          </h3>

          <button
            type="button"
            className={button}
            disabled={busy}
            onClick={refresh}
          >
            <RefreshCw size={16} />
            Refresh
          </button>
        </div>

        <p className={muted}>
          {order.revision === null
            ? 'The store is reviewing your request.'
            : `Reviewed order · Revision ${order.revision}`}
        </p>

        <div className="grid gap-3">
          {order.items.map(item => (
            <div
              key={item.variantId}
              className="flex flex-wrap justify-between gap-3 border-b border-[var(--gr-theme-border)] pb-3"
            >
              <div className="min-w-0">
                <strong className="break-words">
                  {item.name}
                </strong>

                <p className={muted}>
                  {item.sizeMl
                    ? `${item.sizeMl} ml · `
                    : ''}
                  Quantity {item.quantity}
                  {' · '}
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
        </div>

        {order.originalTotalMinor !== order.totalMinor && (
          <div className="flex justify-between gap-3 text-sm">
            Original product subtotal

            <del>
              {portalMoney(order.originalTotalMinor)}
            </del>
          </div>
        )}

        <div className="flex justify-between gap-3 text-lg font-semibold">
          {order.revision === null
            ? 'Requested subtotal'
            : 'Reviewed subtotal'}

          <span>
            {portalMoney(order.totalMinor)}
          </span>
        </div>

        {!!changes.length && (
          <div className="grid gap-3 rounded-xl bg-[var(--gr-theme-surface-alt)] p-4">
            <strong>Changes to your request</strong>

            {changes.map(change => (
              <div
                key={change.variantId}
                className={muted}
              >
                <strong>{change.name}</strong>

                <p>
                  Requested: {change.requested}
                  {' · '}
                  Approved: {change.approved}
                </p>

                {change.priceChanged &&
                  change.newPriceMinor !== null && (
                    <p>
                      Updated unit price:{' '}
                      {portalMoney(change.newPriceMinor)}
                    </p>
                  )}
              </div>
            ))}
          </div>
        )}

      </section>

      {invoice && (
        <section className={panel}>
          <h3 className="font-semibold">
            Invoice #{invoice.number}
          </h3>

          <p className={muted}>
            Issued {portalDate(invoice.issuedAt)}
          </p>

          <div className="flex justify-between gap-3">
            Invoice total
            <strong>{portalMoney(invoice.totalMinor)}</strong>
          </div>

          <div className="flex justify-between gap-3">
            Verified payments
            <strong>{portalMoney(invoice.paidMinor)}</strong>
          </div>

          {invoice.balanceMinor !== null && (
            <div className="flex justify-between gap-3 border-t pt-3">
              Outstanding balance
              <strong>
                {portalMoney(invoice.balanceMinor)}
              </strong>
            </div>
          )}

          {invoice.receipts.map(receipt => (
            <div
              key={receipt.number}
              className="rounded-lg border p-3 text-sm"
            >
              Receipt #{receipt.number}

              <p>{portalMoney(receipt.amountMinor)}</p>

              <p className={muted}>
                {portalDate(receipt.recordedAt)}
              </p>
            </div>
          ))}

        </section>
      )}

      <section className={panel}>
        <h3 className="flex items-center gap-2 font-semibold">
          <Banknote size={19} />
          Payment instructions
        </h3>

        {cancelled ? (
          <p role="alert">
            This order or invoice has been cancelled.
            Do not make a transfer.
          </p>
        ) : awaitingPayment(order) ? (
          bank ? (
            <>
              <p className={muted}>
                Transfer only to the official receiving
                account displayed here.
              </p>

              <dl className="grid gap-3 rounded-xl bg-[var(--gr-theme-surface-alt)] p-4">

                <div>
                  <dt className={muted}>Bank</dt>
                  <dd className="font-semibold">
                    {bank.bankName}
                  </dd>
                </div>

                <div>
                  <dt className={muted}>Account name</dt>
                  <dd className="break-words font-semibold">
                    {bank.accountName}
                  </dd>
                </div>

                <div>
                  <dt className={muted}>Account number</dt>

                  <dd className="flex flex-wrap items-center gap-3">
                    <strong className="select-all text-lg tracking-wider">
                      {bank.accountNumber}
                    </strong>

                    <button
                      type="button"
                      className={button}
                      disabled={busy}
                      onClick={() => void copyAccount()}
                    >
                      <Copy size={16} />
                      Copy
                    </button>
                  </dd>
                </div>

                <div>
                  <dt className={muted}>
                    Transfer reference
                  </dt>

                  <dd className="break-all font-semibold">
                    {bank.reference}
                  </dd>
                </div>

                <div>
                  <dt className={muted}>
                    Amount payable
                  </dt>

                  <dd className="text-xl font-semibold">
                    {portalMoney(invoice!.balanceMinor!)}
                  </dd>
                </div>

              </dl>

              <p className={muted}>
                Payment is confirmed only after the store
                verifies the transfer. Do not pay the same
                invoice twice while verification is pending.
              </p>
            </>
          ) : (
            <p role="status" className={muted}>
              The official bank account has not been
              configured. Please do not transfer money yet.
            </p>
          )
        ) : invoice?.state === 'issued' &&
          invoice.balanceMinor === 0 ? (
          <p className="flex items-center gap-2 font-semibold">
            <CheckCircle2 size={20} />
            Your payment has been fully verified.
          </p>
        ) : (
          <p className={muted}>
            Payment instructions will appear when Golden
            Rose issues your final invoice.
          </p>
        )}

        {notice && (
          <p role="status" className={muted}>
            {notice}
          </p>
        )}
      </section>

      <section className={panel}>
        <h3 className="flex items-center gap-2 font-semibold">
          <Sparkles size={19} />
          Golden Rose Order Assistant
        </h3>

        <p className={muted}>
          Automated assistance using your verified order
          information.
        </p>

        {order.delivery && (
          <div className="rounded-xl bg-[var(--gr-theme-surface-alt)] p-4">
            <p className={muted}>Requested delivery</p>

            <p className="mt-1 whitespace-pre-wrap break-words">
              {order.delivery}
            </p>
          </div>
        )}

        {canConfirmDelivery(order) ? (
          <>
            {order.deliveryResponse?.response === 'confirmed' ? (
              <p role="status" className={muted}>
                Thank you. Your delivery information has
                been confirmed.
              </p>
            ) : order.deliveryResponse?.needsAttention ? (
              <p role="status" className={muted}>
                Your request for delivery assistance has
                been added to Golden Rose's attention queue.
              </p>
            ) : order.deliveryResponse?.response === 'needs_help' ? (
              <p className={muted}>
                Your previous assistance request has been
                reviewed by the store.
              </p>
            ) : (
              <p>
                Is the delivery information above correct?
              </p>
            )}

            <div className="grid gap-3 sm:grid-cols-2">

              <button
                type="button"
                className={button}
                disabled={
                  busy ||
                  order.deliveryResponse?.response ===
                    'confirmed'
                }
                onClick={() => respond('confirmed')}
              >
                <CheckCircle2 size={18} />
                Yes, correct
              </button>

              <button
                type="button"
                className={button}
                disabled={
                  busy ||
                  order.deliveryResponse?.response ===
                    'needs_help'
                }
                onClick={() => respond('needs_help')}
              >
                <MessageCircle size={18} />
                I need help
              </button>

            </div>
          </>
        ) : (
          <p className={muted}>
            Delivery confirmation is not required at
            this stage.
          </p>
        )}
      </section>

      <section className={panel}>
        <h3 className="font-semibold">Order activity</h3>

        {order.events.length ? (
          <ol className="grid gap-4">
            {order.events.map(event => (
              <li
                key={`${event.stage}:${event.at}`}
                className="border-l-2 border-[var(--gr-theme-gold)] pl-4"
              >
                <strong className="text-sm">
                  {ORDER_LABELS[event.stage]}
                </strong>

                <p className={muted}>
                  {portalDate(event.at)}
                </p>
              </li>
            ))}
          </ol>
        ) : (
          <p className={muted}>
            No additional order activity yet.
          </p>
        )}
      </section>

      {error && <p role="alert">{error}</p>}

    </div>
  );
}