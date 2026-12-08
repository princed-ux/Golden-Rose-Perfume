
'use server';

import { revalidatePath } from 'next/cache';

import {
  requireStaff,
} from '@/src/lib/golden-rose/staff';

import {
  createClient,
} from '@/src/lib/supabase/server';

const REFERENCE = /^GR-WA-[0-9]{7,18}$/;

const UUID =
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

const ROUTE = '/workspace/customer-orders';

function failure(message: string) {
  return {
    status: 'error' as const,
    message,
  };
}

export async function submitOrderReview(
  form: FormData,
) {
  const staff = await requireStaff();

  if (staff.role !== 'owner') {
    return failure(
      'Only authorized owners can manage these orders.',
    );
  }

  const field = (name: string) =>
    String(form.get(name) ?? '').trim();

  const reference = field('reference');
  const command = field('command');

  if (!REFERENCE.test(reference)) {
    return failure('Invalid order reference.');
  }

  if (
    ![
      'review',
      'issue',
      'advance',
      'cancel',
    ].includes(command)
  ) {
    return failure('Invalid order operation.');
  }

  if (field('confirm') !== 'on') {
    return failure(
      'Confirm this operation before continuing.',
    );
  }

  const expectedUpdatedAt =
    field('expectedUpdatedAt');

  if (
    !expectedUpdatedAt ||
    !Number.isFinite(
      Date.parse(expectedUpdatedAt),
    )
  ) {
    return failure(
      'Refresh the order before continuing.',
    );
  }

  const input: Record<string, unknown> = {
    confirm: true,
    expectedUpdatedAt,
  };

  if (command === 'review') {
    const storeId = field('storeId');
    const note = field('note');

    if (!UUID.test(storeId)) {
      return failure('Select a valid store.');
    }

    if (note.length > 500) {
      return failure(
        'The review note is too long.',
      );
    }

    const items: {
      variantId: string;
      quantity: number;
    }[] = [];

    const seen = new Set<string>();

    for (const [key, value] of form.entries()) {
      if (!key.startsWith('quantity:')) {
        continue;
      }

      const variantId = key.slice(9);
      const raw = String(value);

      if (
        !UUID.test(variantId) ||
        !/^(0|[1-9][0-9]?)$/.test(raw) ||
        seen.has(variantId)
      ) {
        return failure(
          'One or more order quantities are invalid.',
        );
      }

      const quantity = Number(raw);

      if (quantity < 0 || quantity > 20) {
        return failure(
          'Product quantities must be between 0 and 20.',
        );
      }

      seen.add(variantId);

      items.push({
        variantId,
        quantity,
      });
    }

    if (
      !items.length ||
      items.length > 50 ||
      !items.some(item => item.quantity > 0)
    ) {
      return failure(
        'Keep at least one available product or cancel the order.',
      );
    }

    input.storeId = storeId;
    input.items = items;
    input.note = note;
  }

  if (command === 'advance') {
    const status = field('status');

    if (
      ![
        'preparing',
        'dispatched',
        'delivered',
      ].includes(status)
    ) {
      return failure(
        'Invalid fulfilment status.',
      );
    }

    input.status = status;
  }

  const client = await createClient();

  const { data, error } = await client.rpc(
    'gr_whatsapp_order_review',
    {
      p_reference: reference,
      p_action: command,
      p_input: input,
    },
  );

  if (error) {
    if (
      ['42501', 'GR403'].includes(
        error.code ?? '',
      )
    ) {
      return failure(
        'You are not authorized to update this order.',
      );
    }

    if (
      ['PGRST202', '42883'].includes(
        error.code ?? '',
      )
    ) {
      return failure(
        'The order-review database service is unavailable.',
      );
    }

    if (
      [
        '22023',
        'GR422',
        'GR409',
        'GR404',
      ].includes(error.code ?? '')
    ) {
      return failure(error.message);
    }

    if (error.code === '23514') {
      return failure(
        'Available inventory changed. Refresh the order before continuing.',
      );
    }

    if (
      error.code === '40001' ||
      error.code === '40P01'
    ) {
      return failure(
        'Another transaction updated this order. Refresh and try again.',
      );
    }

    return failure(
      'The order could not be updated. Refresh and retry.',
    );
  }

  if (!data || typeof data !== 'object') {
    return failure(
      'The server did not confirm the requested change.',
    );
  }

  revalidatePath(ROUTE);
  revalidatePath(`${ROUTE}/${reference}`);

  revalidatePath('/workspace/orders');
  revalidatePath('/workspace/orders/whatsapp');
  revalidatePath('/workspace/invoices');
  revalidatePath('/workspace/inventory');
  revalidatePath('/account/orders');

  const messages: Record<string, string> = {
    review:
      'Order reviewed successfully. The revised customer link is ready.',

    issue:
      'Invoice issued and available stock reserved. Bank transfer can now be requested.',

    advance:
      'Order fulfilment updated successfully.',

    cancel:
      'Order cancelled successfully. The original request remains in your history.',
  };

  return {
    status: 'success' as const,
    message: messages[command],
  };
}
