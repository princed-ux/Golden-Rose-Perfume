import { useQuery } from '@tanstack/react-query';

import { getCustomerClient } from './customer-auth';

const SUPABASE_URL =
  'https://eixbmsethgrtezhdmgsh.supabase.co';

const REFERENCE = /^GR-WA-[0-9]{7,18}$/;

export const trackingStages = [
  'prepared',
  'contacted',
  'confirmed',
  'cancelled',
  'awaiting_payment',
  'partially_paid',
  'paid',
  'preparing',
  'dispatched',
  'delivered',
  'invoice_voided',
] as const;

export type TrackingStage =
  typeof trackingStages[number];

export type TrackingEvent = {
  stage: TrackingStage;
  at: string;
};

export type ReceiptReference = {
  number: string;
  amountMinor: number;
  recordedAt: string;
};

export type TrackingInvoice = {
  number: string;
  state: 'issued' | 'voided';
  issuedAt: string;
  totalMinor: number;
  paidMinor: number;
  balanceMinor: number | null;
  receipts: ReceiptReference[];
};

export type OrderTracking = {
  stage: TrackingStage;
  invoice: TrackingInvoice | null;
  events: TrackingEvent[];
};

/* =====================================================
   CUSTOMER-FACING ORDER LABELS
===================================================== */

export const trackingLabels: Record<
  TrackingStage,
  string
> = {
  prepared: 'Request recorded',
  contacted: 'Store contacted',
  confirmed: 'Request confirmed',
  cancelled: 'Request cancelled',
  awaiting_payment: 'Awaiting payment',
  partially_paid: 'Partial payment verified',
  paid: 'Payment verified',
  preparing: 'Preparing your order',
  dispatched: 'Order dispatched',
  delivered: 'Order delivered',
  invoice_voided: 'Invoice voided',
};

export const trackingDescriptions: Record<
  TrackingStage,
  string
> = {
  prepared:
    'Your order request has been recorded. Complete your conversation with Golden Rose on WhatsApp.',

  contacted:
    'Golden Rose has recorded contact regarding your enquiry.',

  confirmed:
    'Your enquiry has been confirmed. The store will arrange the invoice and payment details.',

  cancelled:
    'This order enquiry has been cancelled.',

  awaiting_payment:
    'Your invoice is available. No payment has been verified yet.',

  partially_paid:
    'Part of the invoiced amount has been verified. The outstanding balance is displayed below.',

  paid:
    'The full invoiced amount has been verified.',

  preparing:
    'Golden Rose is preparing your order.',

  dispatched:
    'Golden Rose has recorded the dispatch of your order.',

  delivered:
    'Golden Rose has marked your order as delivered.',

  invoice_voided:
    'The linked invoice has been voided. Contact Golden Rose before making any payment.',
};

/* =====================================================
   RESPONSE VALIDATION
===================================================== */

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value)
  );
}

function validStage(
  value: unknown,
): value is TrackingStage {
  return trackingStages.some(
    stage => stage === value,
  );
}

function validDate(
  value: unknown,
): value is string {
  return (
    typeof value === 'string' &&
    Number.isFinite(Date.parse(value))
  );
}

function validMoney(
  value: unknown,
): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= 9_000_000_000_000_000
  );
}

function validNumber(
  value: unknown,
): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9]{1,19}$/.test(value) &&
    /[1-9]/.test(value)
  );
}

function parseReceipt(
  value: unknown,
): ReceiptReference {
  if (
    !isRecord(value) ||
    !validNumber(value.number) ||
    !validMoney(value.amountMinor) ||
    value.amountMinor <= 0 ||
    !validDate(value.recordedAt)
  ) {
    throw new Error(
      'The store returned invalid receipt information.',
    );
  }

  return {
    number: value.number,
    amountMinor: value.amountMinor,
    recordedAt: value.recordedAt,
  };
}

function parseInvoice(
  value: unknown,
): TrackingInvoice | null {
  if (value === null) return null;

  if (
    !isRecord(value) ||
    !validNumber(value.number) ||
    (
      value.state !== 'issued' &&
      value.state !== 'voided'
    ) ||
    !validDate(value.issuedAt) ||
    !validMoney(value.totalMinor) ||
    !validMoney(value.paidMinor) ||
    !Array.isArray(value.receipts)
  ) {
    throw new Error(
      'The store returned invalid invoice information.',
    );
  }

  const balance = value.balanceMinor;

  if (value.state === 'issued') {
    if (
      !validMoney(balance) ||
      balance !== Math.max(
        value.totalMinor - value.paidMinor,
        0,
      )
    ) {
      throw new Error(
        'The invoice balance could not be verified.',
      );
    }
  } else if (balance !== null) {
    throw new Error(
      'The invoice status could not be verified.',
    );
  }

  const receipts = value.receipts.map(
    parseReceipt,
  );

  const receiptNumbers = new Set(
    receipts.map(receipt => receipt.number),
  );

  if (receiptNumbers.size !== receipts.length) {
    throw new Error(
      'Duplicate receipt information was returned.',
    );
  }

  return {
    number: value.number,
    state: value.state,
    issuedAt: value.issuedAt,
    totalMinor: value.totalMinor,
    paidMinor: value.paidMinor,
    balanceMinor: value.state === 'voided'
      ? null
      : balance as number,
    receipts,
  };
}

function parseTracking(
  value: unknown,
): OrderTracking {
  if (
    !isRecord(value) ||
    !validStage(value.stage) ||
    !Array.isArray(value.events) ||
    value.events.length > trackingStages.length
  ) {
    throw new Error(
      'The store returned invalid order tracking information.',
    );
  }

  const events = value.events.map(
    (event: unknown): TrackingEvent => {
      if (
        !isRecord(event) ||
        !validStage(event.stage) ||
        !validDate(event.at)
      ) {
        throw new Error(
          'The order timeline could not be verified.',
        );
      }

      return {
        stage: event.stage,
        at: event.at,
      };
    },
  );

  return {
    stage: value.stage,
    invoice: parseInvoice(value.invoice),
    events,
  };
}

/* =====================================================
   SESSION-PINNED CUSTOMER REQUEST
===================================================== */

async function sessionForViewer(viewer: string) {
  const client = getCustomerClient();

  const { data, error } =
    await client.auth.getSession();

  const session = data.session;

  if (
    error ||
    !session ||
    session.user.id !== viewer ||
    session.user.is_anonymous
  ) {
    throw new Error(
      'Your account changed. Please sign in again.',
    );
  }

  return session;
}

/* =====================================================
   LOAD ACTUAL ORDER TRACKING
===================================================== */

export async function loadCustomerOrderTracking(
  viewer: string,
  reference: string,
  signal?: AbortSignal,
): Promise<OrderTracking> {
  if (!REFERENCE.test(reference)) {
    throw new Error(
      'Invalid order request reference.',
    );
  }

  const url =
    process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();

  const key =
    process.env
      .EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
      ?.trim();

  if (
    url !== SUPABASE_URL ||
    !key?.startsWith('sb_publishable_')
  ) {
    throw new Error(
      'Order tracking is unavailable.',
    );
  }

  const session =
    await sessionForViewer(viewer);

  const controller = new AbortController();

  const cancel = () => controller.abort();

  if (signal?.aborted) {
    cancel();
  } else {
    signal?.addEventListener(
      'abort',
      cancel,
      { once: true },
    );
  }

  const timeout = setTimeout(cancel, 15_000);

  try {
    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/rpc/gr_customer_order_tracking`,
      {
        method: 'POST',

        signal: controller.signal,

        headers: {
          apikey: key,

          Authorization:
            `Bearer ${session.access_token}`,

          'Content-Type': 'application/json',
        },

        body: JSON.stringify({
          p_reference: reference,
        }),
      },
    );

    const body: unknown =
      await response.json().catch(() => null);

    if (!response.ok) {
      if (
        response.status === 401 ||
        response.status === 403
      ) {
        throw new Error(
          'Sign in with the account associated with this order request.',
        );
      }

      throw new Error(
        'Unable to retrieve order tracking. Please try again.',
      );
    }

    await sessionForViewer(viewer);

    return parseTracking(body);
  } catch (issue) {
    if (controller.signal.aborted) {
      throw new Error(
        'The tracking request was cancelled or timed out.',
      );
    }

    throw issue;
  } finally {
    clearTimeout(timeout);

    signal?.removeEventListener(
      'abort',
      cancel,
    );
  }
}

/* =====================================================
   ACCOUNT-SCOPED QUERY CACHE
===================================================== */

export const trackingQueryKey = (
  viewer: string,
  reference: string,
) => [
  'customer-order-history',
  viewer,
  'tracking',
  reference,
] as const;

export function useCustomerOrderTracking(
  viewer: string,
  reference: string,
) {
  return useQuery({
    queryKey: trackingQueryKey(
      viewer,
      reference,
    ),

    enabled: Boolean(
      viewer &&
      REFERENCE.test(reference),
    ),

    staleTime: 10_000,

    gcTime: 0,

    refetchInterval: 20_000,

    retry: 1,

    queryFn: ({ signal }) =>
      loadCustomerOrderTracking(
        viewer,
        reference,
        signal,
      ),
  });
}