
import {
  getCustomerClient,
} from './customer-auth';

/* =====================================================
   GOLDEN ROSE — CUSTOMER ORDER SERVICE

   Connects to the existing hosted WhatsApp
   enquiry infrastructure.

   Enquiries are not paid sales or receipts.
===================================================== */

const SUPABASE_URL =
  'https://eixbmsethgrtezhdmgsh.supabase.co';

const UUID_PATTERN =
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

const REFERENCE_PATTERN =
  /^GR-WA-\d{7,}$/;

export const MAX_DELIVERY_LENGTH = 240;

export const orderStatuses = [
  'prepared',
  'contacted',
  'confirmed',
  'cancelled',
] as const;

export type OrderStatus =
  typeof orderStatuses[number];

export type OrderLine = {
  variantId: string;
  name: string;
  slug: string;
  sku: string | null;
  sizeMl: number | null;
  priceMinor: number;
  quantity: number;
};

export type OrderEnquiry = {
  reference: string;
  totalMinor: number;
  status: OrderStatus;
  items: OrderLine[];
};

export type OrderHistoryItem =
  OrderEnquiry & {
    createdAt: string;
    updatedAt: string;
    currency: 'NGN';
    delivery: string;
  };

export type OrderHistoryPage = {
  items: OrderHistoryItem[];
  hasMore: boolean;
};

export type CreateEnquiryInput = {
  requestKey: string;
  name: string;
  phone: string;
  email: string;
  delivery: string;
  items: {
    variantId: string;
    quantity: number;
  }[];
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

function isMoney(
  value: unknown,
): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= 9_000_000_000_000_000
  );
}

function isStatus(
  value: unknown,
): value is OrderStatus {
  return orderStatuses.some(
    status => status === value,
  );
}

function isDate(
  value: unknown,
): value is string {
  return (
    typeof value === 'string' &&
    Number.isFinite(Date.parse(value))
  );
}

function parseOrderLine(
  value: unknown,
): OrderLine {
  if (
    !isRecord(value) ||
    typeof value.variantId !== 'string' ||
    !UUID_PATTERN.test(value.variantId) ||
    typeof value.name !== 'string' ||
    !value.name.trim() ||
    typeof value.slug !== 'string' ||
    !isMoney(value.priceMinor) ||
    typeof value.quantity !== 'number' ||
    !Number.isInteger(value.quantity) ||
    value.quantity < 1 ||
    value.quantity > 20
  ) {
    throw new Error(
      'The store returned an invalid order item.',
    );
  }

  if (
    value.sku !== null &&
    value.sku !== undefined &&
    typeof value.sku !== 'string'
  ) {
    throw new Error(
      'The store returned an invalid product reference.',
    );
  }

  if (
    value.sizeMl !== null &&
    value.sizeMl !== undefined &&
    (
      typeof value.sizeMl !== 'number' ||
      !Number.isFinite(value.sizeMl) ||
      value.sizeMl <= 0
    )
  ) {
    throw new Error(
      'The store returned an invalid product size.',
    );
  }

  return {
    variantId: value.variantId,
    name: value.name,
    slug: value.slug,

    sku:
      typeof value.sku === 'string'
        ? value.sku
        : null,

    sizeMl:
      typeof value.sizeMl === 'number'
        ? value.sizeMl
        : null,

    priceMinor: value.priceMinor,
    quantity: value.quantity,
  };
}

function parseEnquiry(
  value: unknown,
): OrderEnquiry {
  if (
    !isRecord(value) ||
    typeof value.reference !== 'string' ||
    !REFERENCE_PATTERN.test(value.reference) ||
    !isMoney(value.totalMinor) ||
    !isStatus(value.status) ||
    !Array.isArray(value.items) ||
    value.items.length < 1 ||
    value.items.length > 50
  ) {
    throw new Error(
      'The store returned an invalid order request.',
    );
  }

  const items =
    value.items.map(parseOrderLine);

  const variants =
    new Set<string>();

  let total = 0;

  for (const item of items) {
    if (variants.has(item.variantId)) {
      throw new Error(
        'The order contains duplicate product variants.',
      );
    }

    variants.add(item.variantId);

    const lineTotal =
      item.priceMinor * item.quantity;

    if (!isMoney(lineTotal)) {
      throw new Error(
        'An order amount could not be verified.',
      );
    }

    total += lineTotal;

    if (!isMoney(total)) {
      throw new Error(
        'The order total could not be verified.',
      );
    }
  }

  if (total !== value.totalMinor) {
    throw new Error(
      'The store returned inconsistent order totals.',
    );
  }

  return {
    reference: value.reference,
    status: value.status,
    totalMinor: value.totalMinor,
    items,
  };
}

function parseHistoryItem(
  value: unknown,
): OrderHistoryItem {
  const enquiry =
    parseEnquiry(value);

  if (
    !isRecord(value) ||
    !isDate(value.createdAt) ||
    !isDate(value.updatedAt) ||
    value.currency !== 'NGN' ||
    typeof value.delivery !== 'string'
  ) {
    throw new Error(
      'The store returned incomplete order history.',
    );
  }

  return {
    ...enquiry,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    currency: 'NGN',
    delivery: value.delivery,
  };
}

/* =====================================================
   PIN REQUESTS TO THE ACTIVE CUSTOMER
===================================================== */

async function activeSession(
  viewer: string | null,
) {
  const client =
    getCustomerClient();

  const { data, error } =
    await client.auth.getSession();

  if (error) {
    throw new Error(
      'Unable to verify your customer session.',
    );
  }

  const session =
    data.session;

  const currentViewer =
    session?.user &&
    !session.user.is_anonymous

      ? session.user.id

      : null;

  if (currentViewer !== viewer) {
    throw new Error(
      'Your account changed. Please review your order and try again.',
    );
  }

  return viewer ? session : null;
}

export async function assertOrderIdentity(
  viewer: string | null,
) {
  await activeSession(viewer);
}

/* =====================================================
   SECURE DATABASE REQUEST
===================================================== */

async function orderRpc(
  operation:
    | 'gr_whatsapp_enquiry_create'
    | 'gr_whatsapp_enquiry_my',

  viewer: string | null,

  payload: Record<string, unknown>,

  signal?: AbortSignal,
): Promise<unknown> {
  const key =
    process.env
      .EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
      ?.trim();

  const url =
    process.env
      .EXPO_PUBLIC_SUPABASE_URL
      ?.trim();

  if (
    url !== SUPABASE_URL ||
    !key?.startsWith('sb_publishable_')
  ) {
    throw new Error(
      'The order service is not configured.',
    );
  }

  if (signal?.aborted) {
    throw new Error(
      'The order request was cancelled.',
    );
  }

  const session =
    await activeSession(viewer);

  const controller =
    new AbortController();

  const cancel = () =>
    controller.abort();

  if (signal?.aborted) {
    cancel();
  } else {
    signal?.addEventListener(
      'abort',
      cancel,
      { once: true },
    );
  }

  const timeout =
    setTimeout(cancel, 20_000);

  try {
    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/rpc/${operation}`,

      {
        method: 'POST',

        signal: controller.signal,

        headers: {
          apikey: key,

          'Content-Type':
            'application/json',

          ...(session
            ? {
                Authorization:
                  `Bearer ${session.access_token}`,
              }
            : {}),
        },

        body:
          JSON.stringify(payload),
      },
    );

    const body: unknown =
      await response.json()
        .catch(() => null);

    if (!response.ok) {
      if (
        response.status === 401 ||
        response.status === 403 ||
        (
          isRecord(body) &&
          body.code === '28000'
        )
      ) {
        throw new Error(
          'Your session has expired. Please sign in again.',
        );
      }

      if (
        response.status === 429 ||
        (
          isRecord(body) &&
          body.code === 'P0001'
        )
      ) {
        throw new Error(
          'The store cannot accept another request right now. Please try again later.',
        );
      }

      if (
        isRecord(body) &&
        body.code === '22023'
      ) {
        throw new Error(
          'Check your contact details, delivery information and selected products.',
        );
      }

      if (
        isRecord(body) &&
        body.code === '23505'
      ) {
        throw new Error(
          'This request reference is already in use. Review your order before retrying.',
        );
      }

      throw new Error(
        'The order service is temporarily unavailable.',
      );
    }

    await activeSession(viewer);

    return body;
  } catch (issue) {
    if (controller.signal.aborted) {
      throw new Error(
        'The request timed out or was cancelled. Retry the same request before creating another one.',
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
   CREATE VERIFIED ORDER ENQUIRY
===================================================== */

export async function createOrderEnquiry(
  viewer: string | null,

  input: CreateEnquiryInput,

  signal?: AbortSignal,
): Promise<OrderEnquiry> {
  if (
    !UUID_PATTERN.test(
      input.requestKey,
    ) ||

    input.items.length < 1 ||

    input.items.length > 50 ||

    input.delivery.length >
      MAX_DELIVERY_LENGTH
  ) {
    throw new Error(
      'Review your order information.',
    );
  }

  const response =
    await orderRpc(
      'gr_whatsapp_enquiry_create',

      viewer,

      {
        p_payload: input,
      },

      signal,
    );

  return parseEnquiry(response);
}

/* =====================================================
   CUSTOMER-SPECIFIC HISTORY
===================================================== */

export const orderHistoryKey = (
  viewer: string | null,
) => [
  'customer-order-history',
  viewer ?? 'guest',
] as const;

export async function loadOrderHistory(
  viewer: string,

  offset = 0,

  signal?: AbortSignal,
): Promise<OrderHistoryPage> {
  if (
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset > 100_000
  ) {
    throw new Error(
      'Invalid order history page.',
    );
  }

  const response =
    await orderRpc(
      'gr_whatsapp_enquiry_my',

      viewer,

      {
        p_limit: 20,
        p_offset: offset,
      },

      signal,
    );

  if (
    !isRecord(response) ||
    !Array.isArray(response.items) ||
    response.items.length > 20 ||
    typeof response.hasMore !== 'boolean'
  ) {
    throw new Error(
      'Unable to verify your order history.',
    );
  }

  return {
    items:
      response.items.map(
        parseHistoryItem,
      ),

    hasMore:
      response.hasMore,
  };
}

/* =====================================================
   CUSTOMER-FACING STATUS INFORMATION
===================================================== */

export function orderStatusLabel(
  status: OrderStatus,
) {
  switch (status) {
    case 'prepared':
      return 'Request prepared';

    case 'contacted':
      return 'Store contacted';

    case 'confirmed':
      return 'Request confirmed';

    case 'cancelled':
      return 'Cancelled';
  }
}

export function orderStatusDescription(
  status: OrderStatus,
) {
  switch (status) {
    case 'prepared':
      return 'Your request is recorded. Send the WhatsApp message so the store can assist you.';

    case 'contacted':
      return 'The store has marked this enquiry as contacted.';

    case 'confirmed':
      return 'The store has confirmed your enquiry. Payment and delivery arrangements are separate.';

    case 'cancelled':
      return 'This enquiry has been cancelled.';
  }
}
