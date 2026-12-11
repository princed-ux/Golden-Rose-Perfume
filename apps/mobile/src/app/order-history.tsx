import {
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  useLocalSearchParams,
  useRouter,
} from 'expo-router';

import {
  useInfiniteQuery,
  useQueryClient,
} from '@tanstack/react-query';

import {
  ArrowLeft,
  ArrowRight,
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
  Banknote,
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
  CustomerOrderPortal,
} from '../components/customer-order-portal';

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
  loadSupportContact,
} from '../lib/customer-order-portal';

import {
  ORDER_REFERENCE,
} from '../lib/order-portal-contract';

import {
  colors,
  formatPrice,
  usePalette,
  useThemedStyles,
} from '../theme/brand';

/* =====================================================
   GOLDEN ROSE — CUSTOMER ORDER CENTRE

   Existing functionality retained:
   - Customer-specific order history
   - Expandable order cards
   - Original order information
   - Product sizes and SKU references
   - Live tracking timeline
   - Linked invoice details
   - Verified payment information
   - Actual POS receipt references
   - Pagination and status filters
   - WhatsApp assistance
   - Responsive seasonal styling

   Additional functionality:
   - Direct order notification navigation
   - Approved order portal
   - Owner-configured bank instructions
   - Delivery confirmation
   - Human assistance escalation
   - Dedicated support contact selection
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

function validReference(
  value: unknown,
): value is string {
  return (
    typeof value === 'string' &&
    ORDER_REFERENCE.test(value)
  );
}

/* =====================================================
   INVOICE, PAYMENT AND TRACKING DETAILS

   Retain the original detailed tracking presentation.

   The payment portal is separate from this historical
   view so that transfer instructions are always obtained
   through the current authorized order service.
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
          accessibilityState={{
            disabled: tracking.isRefetching,
          }}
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
          Open the order portal to verify current
          payment instructions before making a transfer.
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
  onOpenPortal: () => void;
  onContact: () => void;
  contacting: boolean;
  contactDisabled: boolean;
};

function OrderCard({
  viewer,
  order,
  expanded,
  onToggle,
  onOpenPortal,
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
            {order.status === 'confirmed'
              ? 'Reviewed product subtotal'
              : 'Requested product subtotal'}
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

      {/* NEW CUSTOMER ORDER PORTAL */}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          `Open latest order details for ${order.reference}`
        }
        onPress={onOpenPortal}
        style={({ pressed }) => [
          styles.portalButton,
          pressed && { opacity: 0.75 },
        ]}
      >
        <View style={styles.portalIcon}>
          {order.status === 'confirmed' ? (
            <Banknote
              size={23}
              color={palette.goldDark}
            />
          ) : (
            <FileText
              size={23}
              color={palette.goldDark}
            />
          )}
        </View>

        <View style={styles.identity}>
          <Text style={styles.portalTitle}>
            {order.status === 'confirmed'
              ? 'Payment and delivery details'
              : 'Open latest order details'}
          </Text>

          <Text style={ui.small}>
            {order.status === 'cancelled'
              ? 'View the recorded order status.'
              : 'Approved products, invoice and order assistance.'}
          </Text>
        </View>

        <ArrowRight
          size={20}
          color={palette.goldDark}
        />
      </Pressable>

      {/* ORIGINAL EXPANDABLE TRACKING CARD */}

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
            {order.status === 'confirmed'
              ? 'Confirmed products'
              : 'Requested products'}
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

          <Text style={ui.small}>
            Open the latest order details to confirm
            changes, retrieve current payment instructions
            or request delivery assistance.
          </Text>
        </>
      ) : null}

      {/* ORIGINAL HUMAN SUPPORT ACTION */}

      {order.status !== 'cancelled' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{
            disabled: contactDisabled,
          }}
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

   Keep the history state when navigating into an order.

   Direct notification references are not restricted
   to orders that happen to be loaded on the first
   history page.

   The server independently verifies ownership.
===================================================== */

type CustomerOrderHistoryProps = {
  viewer: string;
  selectedReference: string | null;
  onOpenPortal: (reference: string) => void;
  onClosePortal: () => void;
};

function CustomerOrderHistory({
  viewer,
  selectedReference,
  onOpenPortal,
  onClosePortal,
}: CustomerOrderHistoryProps) {
  const ui = useUI();

  const palette = usePalette();

  const styles = useThemedStyles(baseStyles);

  const cache = useQueryClient();

  const [expanded, setExpanded] =
    useState<string | null>(null);

  const [contacting, setContacting] =
    useState<string | null>(null);

  const [error, setError] = useState('');

  const contactingLock = useRef(false);

  const contactController =
    useRef<AbortController | null>(null);

  const mounted = useRef(true);

  const [filter, setFilter] = useState<
    'all' | 'active' | 'confirmed' | 'cancelled'
  >('all');

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;

      contactController.current?.abort();

      contactController.current = null;

      contactingLock.current = false;
    };
  }, []);

  const history = useInfiniteQuery({
    queryKey: orderHistoryKey(viewer),

    enabled: selectedReference === null,

    initialPageParam: 0,

    staleTime: 15_000,

    refetchInterval:
      selectedReference ? false : 30_000,

    refetchIntervalInBackground: false,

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
    {
      id: 'all',
      label: 'All',
    },
    {
      id: 'active',
      label: 'Pending',
    },
    {
      id: 'confirmed',
      label: 'Confirmed',
    },
    {
      id: 'cancelled',
      label: 'Cancelled',
    },
  ] as const;

  /* ===================================================
     REFRESH ALL ORDER-RELATED PROJECTIONS
  =================================================== */

  async function refresh() {
    await Promise.all([
      history.refetch(),

      cache.invalidateQueries({
        queryKey: [
          ...orderHistoryKey(viewer),
          'tracking',
        ],
      }),

      cache.invalidateQueries({
        queryKey: [
          ...orderHistoryKey(viewer),
          'portal',
        ],
      }),
    ]);
  }

  /* ===================================================
     HUMAN SUPPORT CONTACT

     Prefer the owner-configured support number.

     Use the primary ordering number only when no
     dedicated support contact is available.
  =================================================== */

  async function contactOrder(
    order: OrderHistoryItem,
  ) {
    if (
      contactingLock.current ||
      order.status === 'cancelled'
    ) {
      return;
    }

    contactingLock.current = true;

    setError('');

    setContacting(order.reference);

    const controller = new AbortController();

    contactController.current = controller;

    const timeout = setTimeout(
      () => controller.abort(),
      15_000,
    );

    try {
      await assertOrderIdentity(viewer);

      const support = await loadSupportContact(
        controller.signal,
      );

      const number =
        support ??
        await getOrderingNumber(
          controller.signal,
        );

      await assertOrderIdentity(viewer);

      if (
        controller.signal.aborted ||
        !mounted.current
      ) {
        throw new Error(
          'Connection timed out or was cancelled.',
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
      if (mounted.current) {
        setError(
          issue instanceof Error
            ? issue.message
            : 'Unable to contact the store.',
        );
      }
    } finally {
      clearTimeout(timeout);

      if (
        contactController.current === controller
      ) {
        contactController.current = null;
      }

      contactingLock.current = false;

      if (mounted.current) {
        setContacting(null);
      }
    }
  }

  /* ===================================================
     OPEN THE AUTHORITATIVE ORDER PORTAL
  =================================================== */

  function openPortal(reference: string) {
    if (!validReference(reference)) {
      setError(
        'This order reference could not be verified.',
      );

      return;
    }

    /*
     * Do not leave an unfinished WhatsApp navigation
     * running while opening another order.
     */

    contactController.current?.abort();

    setError('');

    onOpenPortal(reference);
  }

  function closePortal() {
    onClosePortal();

    /*
     * The history query becomes enabled again after
     * the route parameter changes.
     */

    void cache.invalidateQueries({
      queryKey: orderHistoryKey(viewer),
    });
  }

  /* ===================================================
     ORDER DETAIL MODE

     The customer's previous filter, loaded pages and
     expanded history card remain in component state.
  =================================================== */

  if (
    selectedReference &&
    validReference(selectedReference)
  ) {
    return (
      <>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Return to order history"
          onPress={closePortal}
          style={styles.backButton}
        >
          <ArrowLeft
            size={20}
            color={palette.goldDark}
          />

          <Text style={styles.detailsLabel}>
            Back to my orders
          </Text>
        </Pressable>

        <View style={ui.panel}>
          <Text style={ui.sectionTitle}>
            Order details
          </Text>

          <Text
            style={styles.reference}
            selectable
          >
            {selectedReference}
          </Text>

          <Text style={ui.muted}>
            View the latest information verified by
            Golden Rose. Payment status changes only
            after the store confirms receipt.
          </Text>
        </View>

        <CustomerOrderPortal
          key={`${viewer}:${selectedReference}`}
          viewer={viewer}
          reference={selectedReference}
        />
      </>
    );
  }

  /* ===================================================
     ORIGINAL HISTORY MODE
  =================================================== */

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

        <Text style={ui.small}>
          You can now receive updated payment and delivery
          information without waiting for a separate
          WhatsApp message.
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

          {history.isRefetchError &&
          records.length > 0 ? (
            <View style={styles.warningPanel}>
              <Text style={ui.muted}>
                The latest order history could not be
                retrieved. Previously loaded orders
                remain visible.
              </Text>

              <Text style={ui.small}>
                Open an individual order to verify
                its current invoice and payment information.
              </Text>
            </View>
          ) : null}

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
                onOpenPortal={() => {
                  openPortal(order.reference);
                }}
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

   Supported route:
   /order-history

   Supported notification destination:
   /order-history?reference=GR-WA-0000001

   An order reference is a navigation identifier,
   not an authorization credential.
===================================================== */

export default function OrderHistoryScreen() {
  const router = useRouter();

  const customer = useCustomerSession();

  const params = useLocalSearchParams<{
    reference?: string;
  }>();

  const ui = useUI();

  const palette = usePalette();

  const styles = useThemedStyles(baseStyles);

  const reference = validReference(
    params.reference,
  )
    ? params.reference
    : null;

  const invalidReference =
    params.reference !== undefined &&
    params.reference !== '' &&
    !validReference(params.reference);

  function openOrder(
    nextReference: string,
  ) {
    if (!validReference(nextReference)) {
      return;
    }

    router.setParams({
      reference: nextReference,
    });
  }

  function closeOrder() {
    router.setParams({
      reference: '',
    });
  }

  function goBack() {
    if (reference) {
      closeOrder();
      return;
    }

    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/account');
    }
  }

  return (
    <Screen
      title={
        reference
          ? 'Order details'
          : 'My order requests'
      }
      subtitle={
        reference
          ? 'Your latest Golden Rose order information'
          : 'Track your Golden Rose purchases'
      }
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
          {reference
            ? 'Back to orders'
            : 'Back to account'}
        </Text>
      </Pressable>

      {invalidReference ? (
        <View style={styles.warningPanel}>
          <Text style={ui.error}>
            The order reference in this link is invalid.
            You can select your order from the history below.
          </Text>

          <Button
            secondary
            onPress={closeOrder}
          >
            Dismiss invalid link
          </Button>
        </View>
      ) : null}

      {!customer.ready ? (
        <Loading />
      ) : customer.user ? (
        <CustomerOrderHistory
          key={customer.user.id}
          viewer={customer.user.id}
          selectedReference={reference}
          onOpenPortal={openOrder}
          onClosePortal={closeOrder}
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

          {reference ? (
            <Text style={ui.small}>
              Sign in using the same customer account
              associated with this order.
            </Text>
          ) : null}

          {customer.error ? (
            <Text style={ui.error}>
              {customer.error}
            </Text>
          ) : null}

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

   Retains the existing order history style registry
   and adds the new portal navigation surfaces.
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

  portalButton: {
    minHeight: 78,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.goldLight,
    backgroundColor: colors.cream,
  },

  portalIcon: {
    width: 40,
    height: 40,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },

  portalTitle: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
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
    minHeight: 42,
    borderRadius: 20,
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

  warningPanel: {
    gap: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.cream,
    borderRadius: 14,
    padding: 14,
  },

  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
  },
});