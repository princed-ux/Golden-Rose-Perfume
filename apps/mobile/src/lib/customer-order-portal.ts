import { useQuery } from '@tanstack/react-query';

import { getCustomerClient } from './customer-auth';

import {
  ORDER_REFERENCE,
  parseOrderPortal,
  type OrderPortal,
  type DeliveryResponse,
} from './order-portal-contract';

const endpoint =
  'https://eixbmsethgrtezhdmgsh.supabase.co';

async function verifiedSession(viewer: string) {
  const client = getCustomerClient();

  const { data, error } =
    await client.auth.getSession();

  if (
    error ||
    !data.session ||
    data.session.user.id !== viewer ||
    data.session.user.is_anonymous
  ) {
    throw new Error(
      'Your account changed. Please sign in again.',
    );
  }

  return data.session;
}

async function requestPortal(
  viewer: string,
  reference: string,
  action: 'get' | 'delivery',
  payload: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<OrderPortal> {
  if (!ORDER_REFERENCE.test(reference)) {
    throw new Error('Invalid order reference.');
  }

  const key =
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
      ?.trim();

  if (
    process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() !==
      endpoint ||
    !key?.startsWith('sb_publishable_')
  ) {
    throw new Error(
      'The Golden Rose order service is unavailable.',
    );
  }

  const session = await verifiedSession(viewer);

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

  const timer = setTimeout(cancel, 15000);

  try {
    const response = await fetch(
      `${endpoint}/rest/v1/rpc/gr_customer_order_portal`,
      {
        method: 'POST',

        signal: controller.signal,

        headers: {
          apikey: key,
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },

        body: JSON.stringify({
          p_reference: reference,
          p_action: action,
          p_payload: payload,
        }),
      },
    );

    const data: unknown =
      await response.json().catch(() => null);

    if (!response.ok) {
      if (
        response.status === 401 ||
        response.status === 403
      ) {
        throw new Error(
          'Sign in with the account associated with this order.',
        );
      }

      if (
        response.status === 400 ||
        response.status === 409
      ) {
        throw new Error(
          'Your order may have changed. Refresh before continuing.',
        );
      }

      throw new Error(
        'The store could not retrieve your order. Try again.',
      );
    }

    await verifiedSession(viewer);

    return parseOrderPortal(data, reference);
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(
        'The order request timed out. Refresh and try again.',
      );
    }

    throw error;
  } finally {
    clearTimeout(timer);

    signal?.removeEventListener(
      'abort',
      cancel,
    );
  }
}

export const orderPortalKey = (
  viewer: string,
  reference: string,
) => [
  'customer-order-history',
  viewer,
  'portal',
  reference,
] as const;

export function useCustomerOrderPortal(
  viewer: string,
  reference: string,
) {
  return useQuery({
    queryKey: orderPortalKey(viewer, reference),

    enabled:
      Boolean(viewer) &&
      ORDER_REFERENCE.test(reference),

    gcTime: 0,

    staleTime: 0,

    refetchInterval: 15000,

    refetchIntervalInBackground: false,

    retry: 1,

    queryFn: ({ signal }) =>
      requestPortal(
        viewer,
        reference,
        'get',
        {},
        signal,
      ),
  });
}

export function submitDeliveryResponse(
  viewer: string,
  reference: string,
  revision: number,
  response: DeliveryResponse,
): Promise<OrderPortal> {
  if (
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    (
      response !== 'confirmed' &&
      response !== 'needs_help'
    )
  ) {
    throw new Error('Invalid delivery response.');
  }

  return requestPortal(
    viewer,
    reference,
    'delivery',
    {
      revision,
      response,
    },
  );
}

export async function loadSupportContact(
  signal?: AbortSignal,
): Promise<string | null> {
  const key =
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
      ?.trim();

  if (
    process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() !==
      endpoint ||
    !key?.startsWith('sb_publishable_')
  ) {
    throw new Error('Store contacts are unavailable.');
  }

  const response = await fetch(
    `${endpoint}/functions/v1/store-contacts`,
    {
      headers: {
        apikey: key,
        Accept: 'application/json',
      },
      signal,
    },
  );

  if (!response.ok) {
    throw new Error('Store contacts are unavailable.');
  }

  const data = await response.json();

  if (
    data?.ok !== true ||
    !Array.isArray(data.numbers)
  ) {
    throw new Error(
      'The store contact information could not be verified.',
    );
  }

  const support = data.numbers.find(
    (item: {
      number?: unknown;
      purpose?: unknown;
    }) =>
      item?.purpose === 'support' &&
      typeof item.number === 'string' &&
      /^[1-9]\d{7,14}$/.test(item.number),
  );

  return typeof support?.number === 'string'
    ? support.number
    : null;
}