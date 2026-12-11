'use server';

import {
  getCustomer,
} from '@/src/lib/customer/session';

import {
  createClient,
} from '@/src/lib/supabase/server';

import {
  ORDER_REFERENCE,
  parseOrderPortal,
  type DeliveryResponse,
  type OrderPortal,
} from '@/src/domain/customer-order-portal';

export type OrderPortalResult =
  | {
      ok: true;
      order: OrderPortal;
    }
  | {
      ok: false;
      message: string;
    };

type PortalInput = {
  viewer: string;
  reference: string;
  action: 'get' | 'delivery';
  revision?: number;
  response?: DeliveryResponse;
};

export async function customerOrderPortal(
  input: PortalInput,
): Promise<OrderPortalResult> {
  if (
    !input ||
    typeof input !== 'object' ||
    typeof input.viewer !== 'string' ||
    typeof input.reference !== 'string' ||
    !ORDER_REFERENCE.test(input.reference) ||
    !['get', 'delivery'].includes(input.action)
  ) {
    return {
      ok: false,
      message: 'Invalid order request.',
    };
  }

  const payload: Record<string, unknown> = {};

  if (input.action === 'delivery') {
    if (
      typeof input.revision !== 'number' ||
      !Number.isSafeInteger(input.revision) ||
      input.revision < 1 ||
      (
        input.response !== 'confirmed' &&
        input.response !== 'needs_help'
      )
    ) {
      return {
        ok: false,
        message: 'Refresh the order before responding.',
      };
    }

    payload.revision = input.revision;
    payload.response = input.response;
  }

  try {
    const customer = await getCustomer();

    if (
      !customer ||
      customer.id !== input.viewer
    ) {
      return {
        ok: false,
        message:
          'Sign in with the account associated with this order.',
      };
    }

    const client = await createClient();

    const {
      data,
      error,
    } = await client.rpc(
      'gr_customer_order_portal',
      {
        p_reference: input.reference,
        p_action: input.action,
        p_payload: payload,
      },
    ).abortSignal(
      AbortSignal.timeout(15000),
    );

    if (error) {
      return {
        ok: false,

        message:
          error.code === '42501'
            ? 'This order is not available to your account.'
            : error.code === '22023'
              ? 'The order has changed. Refresh before continuing.'
              : 'Golden Rose could not confirm this request. Please try again.',
      };
    }

    return {
      ok: true,

      order: parseOrderPortal(
        data,
        input.reference,
      ),
    };

  } catch {
    return {
      ok: false,
      message:
        'Unable to retrieve your latest order details. Please try again.',
    };
  }
}