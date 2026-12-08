import { useRef, useState } from 'react';

import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useRouter } from 'expo-router';

import {
  useInfiniteQuery,
  useQueryClient,
} from '@tanstack/react-query';

import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock3,
  CheckCircle2,
  CircleX,
  FileText,
  Receipt,
  Truck,
  PackageCheck,
  RefreshCw,
} from 'lucide-react-native';

import {
  Screen,
  Button,
  Loading,
  EmptyState,
  getOrderingNumber,
  openWhatsApp,
  useUI,
} from '../components/commerce';

import {
  WhatsAppIcon,
} from '../components/whatsapp-icon';

import {
  useCustomerSession,
} from '../lib/customer-auth';

import {
  loadOrderHistory,
  orderHistoryKey,
  orderStatusLabel,
  orderStatusDescription,
  assertOrderIdentity,
  type OrderHistoryItem,
} from '../lib/customer-orders';

import {
  useCustomerOrderTracking,
  trackingLabels,
  trackingDescriptions,
} from '../lib/customer-order-tracking';

import {
  colors,
  formatPrice,
  usePalette,
  useThemedStyles,
} from '../theme/brand';

/* =====================================================
   GOLDEN ROSE — CUSTOMER ORDER CENTRE
===================================================== */

const dateFormatter = new Intl.DateTimeFormat(
  'en-NG',
  {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Lagos',
  },
);

function displayDate(value: string) {
  const date = new Date(value);

  return Number.isFinite(date.getTime())
    ? dateFormatter.format(date)
    : 'Date unavailable';
}

/* =====================================================
   INVOICE, PAYMENT AND TRACKING DETAILS
===================================================== */

function TrackingPanel({
  viewer,
  reference,
}: {
  viewer: string;
  reference: string;
}) {
  const palette = usePalette();
  const ui = useUI();
  const styles = useThemedStyles(baseStyles);

  const tracking =
    useCustomerOrderTracking(
      viewer,
      reference,
    );

  if (tracking.isPending) {
    return <Loading />;
  }

  if (!tracking.data) {
    return (
      <View style={styles.trackingPanel}>
        <Text style={ui.error}>
          {tracking.error instanceof Error
            ? tracking.error.message
            : 'Order tracking is unavailable.'}
        </Text>

        <Button
          secondary
          onPress={() => {
            void tracking.refetch();
          }}
        >
          Retry tracking
        </Button>
      </View>
    );
  }

  const order = tracking.data;
  const invoice = order.invoice;

  const StatusIcon =
    order.stage === 'delivered'
      ? PackageCheck
      : order.stage === 'dispatched'
        ? Truck
        : order.stage === 'cancelled' ||
            order.stage === 'invoice_voided'
          ? CircleX
          : order.stage === 'paid'
            ? CheckCircle2
            : Clock3;

  const statusColor =
    order.stage === 'cancelled' ||
    order.stage === 'invoice_voided'
      ? palette.danger
      : order.stage === 'paid' ||
          order.stage === 'delivered'
        ? palette.success
        : palette.goldDark;

  return (
    <View style={styles.trackingPanel}>
      <View style={styles.headerRow}>
        <StatusIcon
          size={27}
          color={statusColor}
        />

        <View style={styles.identity}>
          <Text style={styles.trackingTitle}>
            {trackingLabels[order.stage]}
          </Text>

          <Text style={ui.muted}>
            {trackingDescriptions[order.stage]}
          </Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh order tracking"
          disabled={tracking.isRefetching}
          onPress={() => {
            void tracking.refetch();
          }}
          style={styles.iconButton}
        >
          <RefreshCw
            size={20}
            color={palette.goldDark}
          />
        </Pressable>
      </View>

      {tracking.isRefetchError ? (
        <Text style={ui.small}>
          The latest update could not be retrieved.
          Displaying the last available information.
        </Text>
      ) : null}

      {/* ACTUAL LINKED INVOICE */}

      {invoice ? (
        <View style={styles.invoicePanel}>
          <View style={styles.headerRow}>
            <FileText
              size={23}
              color={palette.goldDark}
            />

            <View style={styles.identity}>
              <Text style={styles.itemName}>
                Invoice #{invoice.number}
              </Text>

              <Text style={ui.small}>
                Issued {displayDate(invoice.issuedAt)}
              </Text>
            </View>
          </View>

          <View style={styles.amountRow}>
            <Text style={ui.muted}>
              Invoice total
            </Text>

            <Text style={styles.amountText}>
              {formatPrice(invoice.totalMinor)}
            </Text>
          </View>

          <View style={styles.amountRow}>
            <Text style={ui.muted}>
              Verified payments
            </Text>

            <Text style={styles.paidText}>
              {formatPrice(invoice.paidMinor)}
            </Text>
          </View>

          {invoice.balanceMinor !== null ? (
            <View style={styles.balanceRow}>
              <Text style={styles.itemName}>
                Outstanding balance
              </Text>

              <Text style={styles.total}>
                {formatPrice(invoice.balanceMinor)}
              </Text>
            </View>
          ) : (
            <Text style={ui.error}>
              This invoice has been voided.
              Contact Golden Rose before paying.
            </Text>
          )}

          <Text style={ui.small}>
            Only payments verified through Golden Rose's
            billing system are included.
          </Text>
        </View>
      ) : (
        <Text style={ui.small}>
          A final invoice has not been linked to
          this enquiry.
        </Text>
      )}

      {/* AUTHORITATIVE LIFECYCLE HISTORY */}

      <Text style={ui.sectionTitle}>
        Order journey
      </Text>

      {order.events.length === 0 ? (
        <Text style={ui.muted}>
          No additional tracking events have
          been recorded.
        </Text>
      ) : (
        order.events.map((event, index) => {
          const current =
            event.stage === order.stage;

          const negative =
            event.stage === 'cancelled' ||
            event.stage === 'invoice_voided';

          const Icon = negative
            ? CircleX
            : current &&
                event.stage !== 'delivered'
              ? Clock3
              : CheckCircle2;

          return (
            <View
              key={`${event.stage}-${event.at}`}
              style={styles.timelineRow}
            >
              <View style={styles.timelineMarker}>
                <Icon
                  size={21}
                  color={
                    negative
                      ? palette.danger
                      : current
                        ? palette.goldDark
                        : palette.success
                  }
                />

                {index < order.events.length - 1 ? (
                  <View style={styles.timelineLine} />
                ) : null}
              </View>

              <View style={styles.timelineContent}>
                <Text style={styles.itemName}>
                  {trackingLabels[event.stage]}
                </Text>

                <Text style={ui.small}>
                  {displayDate(event.at)}
                </Text>
              </View>
            </View>
          );
        })
      )}

      {/* REAL POS RECEIPT REFERENCES */}

      {invoice &&
      invoice.receipts.length > 0 ? (
        <View style={styles.receiptPanel}>
          <Text style={ui.sectionTitle}>
            Verified receipt references
          </Text>

          {invoice.receipts.map(receipt => (
            <View
              key={receipt.number}
              style={styles.receiptRow}
            >
              <Receipt
                size={23}
                color={palette.goldDark}
              />

              <View style={styles.identity}>
                <Text style={styles.itemName}>
                  POS receipt #{receipt.number}
                </Text>

                <Text style={ui.small}>
                  {displayDate(receipt.recordedAt)}
                </Text>

                <Text style={styles.paidText}>
                  {formatPrice(receipt.amountMinor)}
                </Text>
              </View>
            </View>
          ))}

          <Text style={ui.small}>
            These references come from completed POS
            transactions allocated to your invoice.
            Contact Golden Rose for a full receipt copy.
          </Text>
        </View>
      ) : invoice && invoice.paidMinor > 0 ? (
        <Text style={ui.small}>
          Verified payment information is available.
          No linked POS receipt has been recorded.
          Contact Golden Rose for payment documentation.
        </Text>
      ) : null}
    </View>
  );
}

/* =====================================================
   INDIVIDUAL ORDER REQUEST
===================================================== */

type OrderCardProps = {
  viewer: string;
  order: OrderHistoryItem;
  expanded: boolean;
  onToggle: () => void;
  onContact: () => void;
  contacting: boolean;
  contactDisabled: boolean;
};

function OrderCard({
  viewer,
  order,
  expanded,
  onToggle,
  onContact,
  contacting,
  contactDisabled,
}: OrderCardProps) {
  const palette = usePalette();
  const ui = useUI();
  const styles = useThemedStyles(baseStyles);

  const statusColor =
    order.status === 'confirmed'
      ? palette.success
      : order.status === 'cancelled'
        ? palette.danger
        : palette.goldDark;

  const StatusIcon =
    order.status === 'confirmed'
      ? CheckCircle2
      : order.status === 'cancelled'
        ? CircleX
        : Clock3;

  const quantity = order.items.reduce(
    (sum, item) => sum + item.quantity,
    0,
  );

  return (
    <View style={ui.panel}>
      <View style={styles.headerRow}>
        <View style={styles.orderIcon}>
          <ClipboardList
            size={24}
            color={palette.goldDark}
          />
        </View>

        <View style={styles.identity}>
          <Text style={styles.reference}>
            {order.reference}
          </Text>

          <Text style={ui.small}>
            {displayDate(order.createdAt)}
          </Text>
        </View>
      </View>

      <View
        style={[
          styles.status,
          { borderColor: statusColor },
        ]}
      >
        <StatusIcon
          size={16}
          color={statusColor}
        />

        <Text
          style={{
            color: statusColor,
            fontSize: 12,
            fontWeight: '600',
          }}
        >
          {orderStatusLabel(order.status)}
        </Text>
      </View>

      <View style={styles.amountRow}>
        <View style={styles.identity}>
          <Text style={ui.muted}>
            {quantity}
            {' '}
            {quantity === 1 ? 'item' : 'items'}
          </Text>

          <Text style={ui.small}>
            {order.status === 'confirmed' ? 'Reviewed product subtotal' : 'Requested product subtotal'}
          </Text>
        </View>

        <Text style={styles.total}>
          {formatPrice(
            order.totalMinor,
            order.currency,
          )}
        </Text>
      </View>

      {!expanded ? (
        <Text style={ui.muted}>
          {orderStatusDescription(order.status)}
        </Text>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={onToggle}
        style={styles.detailsButton}
      >
        <Text style={styles.detailsLabel}>
          {expanded
            ? 'Hide tracking and details'
            : 'View tracking and details'}
        </Text>

        {expanded ? (
          <ChevronUp
            size={20}
            color={palette.goldDark}
          />
        ) : (
          <ChevronDown
            size={20}
            color={palette.goldDark}
          />
        )}
      </Pressable>

      {expanded ? (
        <>
          <TrackingPanel
            viewer={viewer}
            reference={order.reference}
          />

          <Text style={ui.sectionTitle}>
            {order.status === 'confirmed' ? 'Confirmed products' : 'Requested products'}
          </Text>

          {order.items.map(item => (
            <View
              key={item.variantId}
              style={styles.line}
            >
              <View style={styles.identity}>
                <Text style={styles.itemName}>
                  {item.name}
                </Text>

                <Text style={ui.small}>
                  {[
                    item.sizeMl
                      ? `${item.sizeMl} ml`
                      : 'Standard size',

                    item.sku
                      ? `SKU: ${item.sku}`
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>

                <Text style={ui.small}>
                  {item.quantity}
                  {' × '}
                  {formatPrice(item.priceMinor)}
                </Text>
              </View>

              <Text style={ui.price}>
                {formatPrice(
                  item.priceMinor * item.quantity,
                )}
              </Text>
            </View>
          ))}

          {order.delivery ? (
            <View style={styles.delivery}>
              <Text style={styles.itemName}>
                Delivery information
              </Text>

              <Text style={ui.muted}>
                {order.delivery}
              </Text>
            </View>
          ) : null}

          <Text style={ui.small}>
            Enquiry last updated:
            {' '}
            {displayDate(order.updatedAt)}
          </Text>
        </>
      ) : null}

      {order.status !== 'cancelled' ? (
        <Pressable
          accessibilityRole="button"
          disabled={contactDisabled}
          onPress={onContact}
          style={[
            styles.contactButton,
            contactDisabled && { opacity: 0.6 },
          ]}
        >
          <WhatsAppIcon size={21} />

          <Text style={styles.contactText}>
            {contacting
              ? 'Connecting...'
              : 'Contact Golden Rose about this order'}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/* =====================================================
   CUSTOMER ORDER HISTORY
===================================================== */

function CustomerOrderHistory({
  viewer,
}: {
  viewer: string;
}) {
  const ui = useUI();
  const styles = useThemedStyles(baseStyles);
  const cache = useQueryClient();

  const [expanded, setExpanded] =
    useState<string | null>(null);

  const [contacting, setContacting] =
    useState<string | null>(null);

  const [error, setError] = useState('');

  const contactingLock = useRef(false);

  const [filter, setFilter] = useState<
    'all' | 'active' | 'confirmed' | 'cancelled'
  >('all');

  const history = useInfiniteQuery({
    queryKey: orderHistoryKey(viewer),

    initialPageParam: 0,

    staleTime: 15_000,

    refetchInterval: 30_000,

    retry: 1,

    queryFn: ({ pageParam, signal }) =>
      loadOrderHistory(
        viewer,
        pageParam,
        signal,
      ),

    getNextPageParam: (lastPage, allPages) =>
      lastPage.hasMore
        ? allPages.length * 20
        : undefined,
  });

  const records = Array.from(
    new Map(
      (
        history.data?.pages.flatMap(
          page => page.items,
        ) ?? []
      ).map(order => [
        order.reference,
        order,
      ]),
    ).values(),
  );

  const filtered = records.filter(order => {
    if (filter === 'all') return true;

    if (filter === 'active') {
      return (
        order.status === 'prepared' ||
        order.status === 'contacted'
      );
    }

    return order.status === filter;
  });

  const filters = [
    { id: 'all', label: 'All' },
    { id: 'active', label: 'Pending' },
    { id: 'confirmed', label: 'Confirmed' },
    { id: 'cancelled', label: 'Cancelled' },
  ] as const;

  async function refresh() {
    await Promise.all([
      history.refetch(),

      cache.invalidateQueries({
        queryKey: [
          ...orderHistoryKey(viewer),
          'tracking',
        ],
      }),
    ]);
  }

  async function contactOrder(
    order: OrderHistoryItem,
  ) {
    if (contactingLock.current) return;

    contactingLock.current = true;

    setError('');
    setContacting(order.reference);

    const controller = new AbortController();

    const timeout = setTimeout(
      () => controller.abort(),
      15_000,
    );

    try {
      await assertOrderIdentity(viewer);

      const number = await getOrderingNumber(
        controller.signal,
      );

      await assertOrderIdentity(viewer);

      if (controller.signal.aborted) {
        throw new Error(
          'Connection timed out.',
        );
      }

      await openWhatsApp(
        number,

        [
          'Hello Golden Rose Perfume.',

          'I would like assistance with my order.',

          `Reference: ${order.reference}`,

          'Please help me with the latest order information.',
        ].join('\n\n'),
      );
    } catch (issue) {
      setError(
        issue instanceof Error
          ? issue.message
          : 'Unable to contact the store.',
      );
    } finally {
      clearTimeout(timeout);

      contactingLock.current = false;

      setContacting(null);
    }
  }

  return (
    <>
      <View style={ui.panel}>
        <Text style={ui.sectionTitle}>
          Your orders
        </Text>

        <Text style={ui.muted}>
          Follow your reviewed products, final invoices,
          verified bank transfers and delivery progress.
        </Text>

        <View
          accessibilityRole="radiogroup"
          accessibilityLabel="Filter order requests"
          style={styles.filters}
        >
          {filters.map(item => (
            <Pressable
              key={item.id}
              accessibilityRole="radio"
              accessibilityState={{
                checked: filter === item.id,
                selected: filter === item.id,
              }}
              onPress={() => setFilter(item.id)}
              style={[
                styles.filter,
                filter === item.id &&
                  styles.selectedFilter,
              ]}
            >
              <Text
                style={[
                  styles.filterText,
                  filter === item.id &&
                    styles.selectedFilterText,
                ]}
              >
                {item.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {error ? (
        <Text
          accessibilityLiveRegion="polite"
          style={ui.error}
        >
          {error}
        </Text>
      ) : null}

      {history.isPending ? (
        <Loading />
      ) : history.isError &&
        records.length === 0 ? (
        <EmptyState
          title="Unable to load orders"
          description={
            history.error instanceof Error
              ? history.error.message
              : 'Please check your connection.'
          }
          action="Try again"
          onPress={() => {
            void refresh();
          }}
        />
      ) : (
        <>
          <Button
            secondary
            disabled={history.isRefetching}
            onPress={() => {
              void refresh();
            }}
          >
            {history.isRefetching
              ? 'Refreshing...'
              : 'Refresh orders'}
          </Button>

          {filtered.length === 0 ? (
            <View style={ui.panel}>
              <Text style={ui.sectionTitle}>
                {records.length
                  ? 'No matching requests'
                  : 'No order requests yet'}
              </Text>

              <Text style={ui.muted}>
                {records.length
                  ? 'Choose another filter or load more requests.'
                  : 'Requests created while signed in will appear here.'}
              </Text>
            </View>
          ) : (
            filtered.map(order => (
              <OrderCard
                key={order.reference}
                viewer={viewer}
                order={order}
                expanded={
                  expanded === order.reference
                }
                onToggle={() =>
                  setExpanded(current =>
                    current === order.reference
                      ? null
                      : order.reference,
                  )
                }
                onContact={() => {
                  void contactOrder(order);
                }}
                contacting={
                  contacting === order.reference
                }
                contactDisabled={
                  contacting !== null
                }
              />
            ))
          )}

          {history.hasNextPage ? (
            <Button
              secondary
              disabled={history.isFetchingNextPage}
              onPress={() => {
                void history.fetchNextPage();
              }}
            >
              {history.isFetchingNextPage
                ? 'Loading...'
                : 'Load more orders'}
            </Button>
          ) : null}

          {history.isFetchNextPageError ? (
            <Text style={ui.error}>
              Additional orders could not be loaded.
              Please try again.
            </Text>
          ) : null}
        </>
      )}

      <Text style={ui.small}>
        Only order requests associated with this
        account are displayed. Guest requests
        are not automatically linked to your account.
      </Text>
    </>
  );
}

/* =====================================================
   SCREEN ENTRY
===================================================== */

export default function OrderHistoryScreen() {
  const router = useRouter();
  const customer = useCustomerSession();

  const ui = useUI();
  const palette = usePalette();

  const styles = useThemedStyles(baseStyles);

  function goBack() {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/account');
    }
  }

  return (
    <Screen
      title="My order requests"
      subtitle="Track your Golden Rose purchases"
    >
      <Pressable
        accessibilityRole="button"
        onPress={goBack}
        style={styles.backButton}
      >
        <ArrowLeft
          size={20}
          color={palette.goldDark}
        />

        <Text style={styles.detailsLabel}>
          Back to account
        </Text>
      </Pressable>

      {!customer.ready ? (
        <Loading />
      ) : customer.user ? (
        <CustomerOrderHistory
          key={customer.user.id}
          viewer={customer.user.id}
        />
      ) : (
        <View style={ui.panel}>
          <Text style={ui.sectionTitle}>
            Sign in to view your orders
          </Text>

          <Text style={ui.muted}>
            Your personal order history is
            available through your own account.
          </Text>

          <Button
            onPress={() =>
              router.push({
                pathname: '/auth',
                params: {
                  returnTo: '/account',
                },
              })
            }
          >
            Sign in
          </Button>
        </View>
      )}
    </Screen>
  );
}

/* =====================================================
   RESPONSIVE THEMED STYLES
===================================================== */

const baseStyles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },

  orderIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },

  identity: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },

  reference: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '700',
  },

  trackingTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '700',
    lineHeight: 25,
  },

  status: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },

  amountRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },

  amountText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
  },

  paidText: {
    color: colors.success,
    fontSize: 15,
    fontWeight: '600',
  },

  total: {
    color: colors.goldDark,
    fontSize: 20,
    fontWeight: '700',
  },

  trackingPanel: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 15,
    padding: 14,
    backgroundColor: colors.surface,
    gap: 18,
  },

  invoicePanel: {
    backgroundColor: colors.cream,
    borderRadius: 12,
    padding: 13,
    gap: 13,
  },

  balanceRow: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },

  timelineRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 12,
    minHeight: 54,
  },

  timelineMarker: {
    width: 26,
    alignItems: 'center',
  },

  timelineLine: {
    width: 1,
    flex: 1,
    backgroundColor: colors.border,
    marginTop: 4,
    minHeight: 12,
  },

  timelineContent: {
    flex: 1,
    gap: 5,
    paddingBottom: 9,
  },

  receiptPanel: {
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 14,
  },

  receiptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.cream,
    borderRadius: 12,
    padding: 12,
  },

  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },

  detailsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 46,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 8,
  },

  detailsLabel: {
    color: colors.goldDark,
    fontSize: 14,
    fontWeight: '600',
    flexShrink: 1,
  },

  line: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },

  itemName: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 21,
  },

  delivery: {
    gap: 6,
  },

  contactButton: {
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },

  contactText: {
    flexShrink: 1,
    color: colors.text,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '600',
  },

  filters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },

  filter: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: 20,
    minHeight: 42,
    paddingHorizontal: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },

  selectedFilter: {
    borderColor: colors.goldDark,
    backgroundColor: colors.cream,
  },

  filterText: {
    color: colors.secondary,
    fontSize: 13,
  },

  selectedFilterText: {
    color: colors.goldDark,
    fontWeight: '700',
  },

  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
  },
});