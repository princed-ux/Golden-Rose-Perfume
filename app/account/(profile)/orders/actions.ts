'use server';

import { createClient } from '@/src/lib/supabase/server';

import {
  ORDER_REFERENCE,
  parseOrderPortal,
  type DeliveryResponse,
  type OrderPortal,
} from '@/src/domain/customer-order-portal';

export type PortalResult =
  | { ok: true; order: OrderPortal }
  | { ok: false; message: string };

function failure(message: string): PortalResult {
  return { ok: false, message };
}

async function requestPortal(
  viewer: string,
  reference: string,
  action: 'get' | 'delivery',
  payload: Record<string, unknown>,
): Promise<PortalResult> {
  if (
    typeof viewer !== 'string' ||
    !ORDER_REFERENCE.test(reference)
  ) {
    return failure('Invalid order reference.');
  }

  try {
    const client = await createClient();

    const { data: identity, error: identityError } =
      await client.auth.getUser();

    if (
      identityError ||
      !identity.user ||
      identity.user.id !== viewer ||
      identity.user.is_anonymous
    ) {
      return failure(
        'Your account has changed. Please sign in again.',
      );
    }

    const { data, error } = await client
      .rpc('gr_customer_order_portal', {
        p_reference: reference,
        p_action: action,
        p_payload: payload,
      })
      .abortSignal(AbortSignal.timeout(15000));

    if (error) {
      if (
        error.code === '42501' ||
        error.code === '28000'
      ) {
        return failure(
          'Sign in with the account associated with this order.',
        );
      }

      if (
        error.code === '22023' ||
        error.code === '40001'
      ) {
        return failure(
          'Your order has changed. Refresh before continuing.',
        );
      }

      return failure(
        'Order details are temporarily unavailable.',
      );
    }

    const { data: current, error: currentError } =
      await client.auth.getUser();

    if (
      currentError ||
      current.user?.id !== viewer
    ) {
      return failure(
        'Your account has changed. Please sign in again.',
      );
    }

    return {
      ok: true,
      order: parseOrderPortal(data, reference),
    };
  } catch {
    return failure(
      'Unable to verify the latest order information. Please retry.',
    );
  }
}

export async function loadOrderPortal(
  viewer: string,
  reference: string,
): Promise<PortalResult> {
  return requestPortal(
    viewer,
    reference,
    'get',
    {},
  );
}

export async function confirmOrderDelivery(
  viewer: string,
  reference: string,
  revision: number,
  response: DeliveryResponse,
): Promise<PortalResult> {
  if (
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    (
      response !== 'confirmed' &&
      response !== 'needs_help'
    )
  ) {
    return failure('Invalid delivery response.');
  }

  return requestPortal(
    viewer,
    reference,
    'delivery',
    { revision, response },
  );
}