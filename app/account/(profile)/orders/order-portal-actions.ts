'use server';

import {
  isRecord,
  ORDER_REFERENCE,
  type DeliveryResponse,
} from '@/src/domain/customer-order-portal';

import {
  loadOrderPortal,
  confirmOrderDelivery,
  type PortalResult,
} from './actions';

/* =========================================================
   GOLDEN ROSE — ORDER PORTAL COMPATIBILITY SERVICE

   Preserve the original customerOrderPortal export.

   All authentication, authorization, timeout handling,
   response validation and database operations are
   performed by the authoritative actions.ts service.

   Do not introduce a second independent implementation
   of the same payment and order authorization logic.
========================================================= */

export type OrderPortalResult =
  PortalResult;

type PortalInput = {
  viewer: string;

  reference: string;

  action: 'get' | 'delivery';

  revision?: number;

  response?: DeliveryResponse;
};

function failure(
  message: string,
): OrderPortalResult {
  return {
    ok: false,

    message,
  };
}

/* =========================================================
   COMPATIBILITY ENTRY POINT
========================================================= */

export async function customerOrderPortal(
  input: PortalInput,
): Promise<OrderPortalResult> {
  if (
    !isRecord(input) ||

    typeof input.viewer !== 'string' ||

    !input.viewer.trim() ||

    typeof input.reference !== 'string' ||

    !ORDER_REFERENCE.test(
      input.reference,
    ) ||

    (
      input.action !== 'get' &&

      input.action !== 'delivery'
    )
  ) {
    return failure(
      'Invalid order request.',
    );
  }

  /*
   * Read operations use the same authenticated
   * service as the current customer order panel.
   */

  if (input.action === 'get') {
    return loadOrderPortal(
      input.viewer,

      input.reference,
    );
  }

  /*
   * Delivery responses must apply to an explicit
   * order revision.
   */

  const revision =
    input.revision;

  const response =
    input.response;

  if (
    typeof revision !== 'number' ||

    !Number.isSafeInteger(revision) ||

    revision < 1 ||

    (
      response !== 'confirmed' &&

      response !== 'needs_help'
    )
  ) {
    return failure(
      'Refresh the order before submitting your delivery response.',
    );
  }

  /*
   * Delegate the mutation to the canonical action.
   *
   * The underlying database verifies customer identity,
   * order ownership, current order state and revision.
   */

  return confirmOrderDelivery(
    input.viewer,

    input.reference,

    revision,

    response,
  );
}