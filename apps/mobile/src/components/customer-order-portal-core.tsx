import {
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  Text,
  View,
  StyleSheet,
} from 'react-native';

import {
  useQueryClient,
} from '@tanstack/react-query';

import {
  Banknote,
  CheckCircle2,
  Clock3,
  FileText,
  MessageCircle,
  Sparkles,
  Truck,
} from 'lucide-react-native';

import {
  Button,
  Loading,
  openWhatsApp,
  getOrderingNumber,
  useUI,
} from './commerce';

import {
  orderPortalKey,
  submitDeliveryResponse,
  useCustomerOrderPortal,
  loadSupportContact,
} from '../lib/customer-order-portal';

import {
  assertOrderIdentity,
  orderHistoryKey,
} from '../lib/customer-orders';

import {
  awaitingPayment,
  canConfirmDelivery,
  ORDER_LABELS,
  orderChanges,
  portalMoney,
  portalDate,
  type DeliveryResponse,
} from '../lib/order-portal-contract';

import {
  colors,
  usePalette,
  useThemedStyles,
} from '../theme/brand';

export function CustomerOrderPortal({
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
  const palette = usePalette();
  const ui = useUI();
  const styles = useThemedStyles(baseStyles);

  const cache = useQueryClient();

  const query =
    useCustomerOrderPortal(viewer, reference);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const active = useRef(true);
  const lock = useRef(false);

  useEffect(() => {
    active.current = true;

    return () => {
      active.current = false;
    };
  }, []);

  const order = query.data;

  async function respond(
    response: DeliveryResponse,
  ) {
    if (
      !order ||
      order.revision === null ||
      !canConfirmDelivery(order) ||
      lock.current ||
      query.isError
    ) {
      return;
    }

    const revision = order.revision;

    lock.current = true;

    setBusy(true);
    setError('');

    try {
      await cache.cancelQueries({
        queryKey: orderPortalKey(viewer, reference),
        exact: true,
      });

      const result = await submitDeliveryResponse(
        viewer,
        reference,
        revision,
        response,
      );

      if (!active.current) return;

      cache.setQueryData(
        orderPortalKey(viewer, reference),
        result,
      );

      void cache.invalidateQueries({
        queryKey: orderHistoryKey(viewer),
      });

    } catch (issue) {
      if (active.current) {
        setError(
          issue instanceof Error
            ? issue.message
            : 'Unable to save your response.',
        );

        void query.refetch();
      }
    } finally {
      lock.current = false;

      if (active.current) {
        setBusy(false);
      }
    }
  }

  async function contactSupport() {
    if (lock.current) return;

    lock.current = true;
    setBusy(true);
    setError('');

    const controller = new AbortController();

    const timeout = setTimeout(
      () => controller.abort(),
      15000,
    );

    try {
      await assertOrderIdentity(viewer);

      const support =
        await loadSupportContact(controller.signal);

      /*
       * Prefer the separate support contact.
       *
       * When no support number has been configured,
       * preserve the existing ordering-team fallback.
       */

      const number =
        support ??
        await getOrderingNumber(controller.signal);

      await assertOrderIdentity(viewer);

      if (
        controller.signal.aborted ||
        !active.current
      ) {
        return;
      }

      await openWhatsApp(
        number,
        [
          'Hello Golden Rose Perfume.',
          'I need assistance with my order.',
          `Reference: ${reference}`,
        ].join('\n\n'),
      );

    } catch (issue) {
      if (active.current) {
        setError(
          issue instanceof Error
            ? issue.message
            : 'Customer support is unavailable.',
        );
      }
    } finally {
      clearTimeout(timeout);

      lock.current = false;

      if (active.current) {
        setBusy(false);
      }
    }
  }

  if (query.isPending) {
    return <Loading />;
  }

  if (query.isError || !order) {
    return (
      <View style={ui.panel}>
        <Text style={ui.error}>
          {query.error instanceof Error
            ? query.error.message
            : 'Unable to verify this order.'}
        </Text>

        <Button
          secondary
          onPress={() => {
            void query.refetch();
          }}
        >
          Refresh order
        </Button>
      </View>
    );
  }

  const invoice = order.invoice;
  const bank = order.paymentInstructions;

  const cancelled =
    order.stage === 'cancelled' ||
    order.stage === 'invoice_voided';

  const changes = orderChanges(order);

  const StatusIcon =
    order.stage === 'delivered' ||
    order.stage === 'paid'
      ? CheckCircle2
      : order.stage === 'dispatched'
        ? Truck
        : Clock3;

  return (
    <View style={styles.container}>

      {/* Latest approved order */}

      <View style={ui.panel}>
        <View style={styles.heading}>
          <StatusIcon
            size={27}
            color={
              cancelled
                ? palette.danger
                : palette.goldDark
            }
          />

          <View style={styles.identity}>
            <Text style={ui.sectionTitle}>
              {ORDER_LABELS[order.stage]}
            </Text>

            <Text style={ui.small}>
              {reference}
            </Text>
          </View>
        </View>

        <Text style={ui.muted}>
          {order.revision === null
            ? 'Your request is awaiting store review.'
            : `Reviewed order · Revision ${order.revision}`}
        </Text>

        <Button
          secondary
          disabled={busy || query.isRefetching}
          onPress={() => {
            void query.refetch();
          }}
        >
          {query.isRefetching
            ? 'Refreshing...'
            : 'Refresh order'}
        </Button>

        {order.items.map(item => (
          <View
            key={item.variantId}
            style={styles.line}
          >
            <View style={styles.identity}>
              <Text style={styles.strong}>
                {item.name}
              </Text>

              <Text style={ui.small}>
                {item.sizeMl
                  ? `${item.sizeMl} ml · `
                  : ''}
                Quantity {item.quantity}
                {' · '}
                {portalMoney(item.priceMinor)}
              </Text>
            </View>

            <Text style={styles.strong}>
              {portalMoney(
                item.quantity * item.priceMinor,
              )}
            </Text>
          </View>
        ))}

        {order.originalTotalMinor !==
          order.totalMinor && (
            <View style={styles.row}>
              <Text style={ui.muted}>
                Original subtotal
              </Text>

              <Text style={styles.previousAmount}>
                {portalMoney(order.originalTotalMinor)}
              </Text>
            </View>
          )}

        <View style={styles.row}>
          <Text style={styles.strong}>
            Reviewed subtotal
          </Text>

          <Text style={styles.amount}>
            {portalMoney(order.totalMinor)}
          </Text>
        </View>

        {!!changes.length && (
          <View style={styles.inset}>
            <Text style={styles.strong}>
              Changes to your order
            </Text>

            {changes.map(change => (
              <View
                key={change.variantId}
                style={styles.change}
              >
                <Text style={styles.strong}>
                  {change.name}
                </Text>

                <Text style={ui.muted}>
                  Requested: {change.requested}
                  {' · '}
                  Approved: {change.approved}
                </Text>

                {change.priceChanged &&
                  change.newPriceMinor !== null && (
                    <Text style={ui.muted}>
                      Updated price:{' '}
                      {portalMoney(change.newPriceMinor)}
                    </Text>
                  )}
              </View>
            ))}
          </View>
        )}
      </View>

      {/* Existing invoice and payment records */}

      {invoice && (
        <View style={ui.panel}>
          <View style={styles.heading}>
            <FileText
              size={24}
              color={palette.goldDark}
            />

            <Text style={ui.sectionTitle}>
              Invoice #{invoice.number}
            </Text>
          </View>

          <Text style={ui.small}>
            Issued {portalDate(invoice.issuedAt)}
          </Text>

          <View style={styles.row}>
            <Text style={ui.muted}>Invoice total</Text>

            <Text style={styles.strong}>
              {portalMoney(invoice.totalMinor)}
            </Text>
          </View>

          <View style={styles.row}>
            <Text style={ui.muted}>
              Verified payments
            </Text>

            <Text style={styles.strong}>
              {portalMoney(invoice.paidMinor)}
            </Text>
          </View>

          {invoice.balanceMinor !== null && (
            <View style={styles.line}>
              <Text style={styles.strong}>
                Outstanding balance
              </Text>

              <Text style={styles.amount}>
                {portalMoney(invoice.balanceMinor)}
              </Text>
            </View>
          )}

          {invoice.receipts.map(receipt => (
            <View
              key={receipt.number}
              style={styles.inset}
            >
              <Text style={styles.strong}>
                Receipt #{receipt.number}
              </Text>

              <Text style={styles.amount}>
                {portalMoney(receipt.amountMinor)}
              </Text>

              <Text style={ui.small}>
                {portalDate(receipt.recordedAt)}
              </Text>
            </View>
          ))}
        </View>
      )}

      {/* Owner-managed receiving account */}

      <View style={ui.panel}>
        <View style={styles.heading}>
          <Banknote
            size={24}
            color={palette.goldDark}
          />

          <Text style={ui.sectionTitle}>
            Payment instructions
          </Text>
        </View>

        {cancelled ? (
          <Text style={ui.error}>
            This order or invoice has been cancelled.
            Do not make payment.
          </Text>
        ) : awaitingPayment(order) ? (
          bank ? (
            <>
              <Text style={ui.muted}>
                Transfer to Golden Rose's official
                receiving account below.
              </Text>

              <View style={styles.inset}>
                <Text style={ui.small}>Bank name</Text>

                <Text style={styles.strong} selectable>
                  {bank.bankName}
                </Text>

                <Text style={ui.small}>
                  Account name
                </Text>

                <Text style={styles.strong} selectable>
                  {bank.accountName}
                </Text>

                <Text style={ui.small}>
                  Account number
                </Text>

                <Text
                  selectable
                  accessibilityLabel={
                    `Account number ${bank.accountNumber}`
                  }
                  style={styles.account}
                >
                  {bank.accountNumber}
                </Text>

                <Text style={ui.small}>
                  Press and hold the number to copy it.
                </Text>

                <Text style={ui.small}>
                  Transfer reference
                </Text>

                <Text style={styles.strong} selectable>
                  {bank.reference}
                </Text>

                <Text style={ui.small}>
                  Amount payable
                </Text>

                <Text style={styles.amount} selectable>
                  {portalMoney(invoice!.balanceMinor!)}
                </Text>
              </View>

              <Text style={ui.muted}>
                The store must verify your actual transfer
                before payment is marked as received.
                Do not make a duplicate payment.
              </Text>
            </>
          ) : (
            <Text style={ui.muted}>
              The official receiving account has not been
              configured. Please do not transfer money yet.
            </Text>
          )
        ) : invoice?.state === 'issued' &&
          invoice.balanceMinor === 0 ? (
          <View style={styles.heading}>
            <CheckCircle2
              size={24}
              color={palette.success}
            />

            <Text style={styles.strong}>
              Payment fully verified.
            </Text>
          </View>
        ) : (
          <Text style={ui.muted}>
            Official payment instructions will appear after
            the final invoice has been issued.
          </Text>
        )}
      </View>

      {/* Automated delivery assistance */}

      <View style={ui.panel}>
        <View style={styles.heading}>
          <Sparkles
            size={24}
            color={palette.goldDark}
          />

          <View style={styles.identity}>
            <Text style={ui.sectionTitle}>
              Order Assistant
            </Text>

            <Text style={ui.small}>
              Golden Rose automated assistance
            </Text>
          </View>
        </View>

        {order.delivery ? (
          <View style={styles.inset}>
            <Text style={ui.small}>
              Your requested delivery information
            </Text>

            <Text style={styles.strong}>
              {order.delivery}
            </Text>
          </View>
        ) : null}

        {canConfirmDelivery(order) ? (
          <>
            {order.deliveryResponse?.response ===
              'confirmed' ? (
                <Text style={ui.muted}>
                  Thank you. Your delivery details have
                  been confirmed.
                </Text>
              ) : order.deliveryResponse?.needsAttention ? (
                <Text style={ui.muted}>
                  Your request for help has been added to
                  Golden Rose's attention queue.
                </Text>
              ) : order.deliveryResponse?.response ===
                'needs_help' ? (
                  <Text style={ui.muted}>
                    Your previous assistance request has
                    been reviewed.
                  </Text>
                ) : (
                  <Text style={styles.strong}>
                    Is your delivery information correct?
                  </Text>
                )}

            <Button
              disabled={
                busy ||
                order.deliveryResponse?.response ===
                  'confirmed'
              }
              onPress={() => {
                void respond('confirmed');
              }}
            >
              Yes, correct
            </Button>

            <Button
              secondary
              disabled={
                busy ||
                order.deliveryResponse?.response ===
                  'needs_help'
              }
              onPress={() => {
                void respond('needs_help');
              }}
            >
              I need help with delivery
            </Button>
          </>
        ) : (
          <Text style={ui.muted}>
            Delivery confirmation is not required
            at the current order stage.
          </Text>
        )}

        <View style={styles.heading}>
          <MessageCircle
            size={20}
            color={palette.goldDark}
          />

          <Text style={styles.strong}>
            Need further assistance?
          </Text>
        </View>

        <Button
          secondary
          disabled={busy}
          onPress={() => {
            void contactSupport();
          }}
        >
          Contact Golden Rose support
        </Button>

        {!!error && (
          <Text
            accessibilityLiveRegion="polite"
            style={ui.error}
          >
            {error}
          </Text>
        )}
      </View>

      {/* Actual recorded order timeline */}

      <View style={ui.panel}>
        <Text style={ui.sectionTitle}>
          Order activity
        </Text>

        {order.events.length ? (
          order.events.map(event => (
            <View
              key={`${event.stage}:${event.at}`}
              style={styles.timeline}
            >
              <Text style={styles.strong}>
                {ORDER_LABELS[event.stage]}
              </Text>

              <Text style={ui.small}>
                {portalDate(event.at)}
              </Text>
            </View>
          ))
        ) : (
          <Text style={ui.muted}>
            No additional order activity yet.
          </Text>
        )}
      </View>

    </View>
  );
}

const baseStyles = StyleSheet.create({
  container: {
    gap: 16,
  },

  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },

  identity: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },

  strong: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 22,
  },

  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 10,
  },

  line: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingBottom: 12,
  },

  amount: {
    color: colors.goldDark,
    fontWeight: '700',
    fontSize: 20,
  },

  previousAmount: {
    color: colors.secondary,
    fontSize: 15,
    textDecorationLine: 'line-through',
  },

  account: {
    color: colors.text,
    fontSize: 23,
    letterSpacing: 1,
    fontWeight: '700',
  },

  inset: {
    backgroundColor: colors.cream,
    padding: 15,
    borderRadius: 12,
    gap: 9,
  },

  change: {
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
    paddingBottom: 10,
    gap: 4,
  },

  timeline: {
    borderLeftWidth: 2,
    borderLeftColor: colors.goldDark,
    paddingLeft: 14,
    paddingVertical: 6,
    gap: 4,
  },
});