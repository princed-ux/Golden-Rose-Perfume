'use server';

import { revalidatePath } from 'next/cache';

import {
  requireStaff,
} from '@/src/lib/golden-rose/staff';

import {
  createClient,
} from '@/src/lib/supabase/server';

/* =====================================================
   GOLDEN ROSE — OWNER CUSTOMER ORDER ACTIONS
===================================================== */

const ROUTE = '/workspace/customer-orders';

const UUID =
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

const commands = [
  'enquiry',
  'link',
  'advance',
] as const;

type Command = typeof commands[number];

function isCommand(
  value: string,
): value is Command {
  return commands.some(
    command => command === value,
  );
}

function failure(message: string) {
  return {
    status: 'error' as const,
    message,
  };
}

const knownErrors: Record<string, string> = {
  'Active owner session required':
    'An active owner session is required.',

  'Issued invoice not found':
    'No issued invoice matches that invoice number.',

  'Invoice email must match verified customer email':
    'The invoice email must match the customer’s verified account email.',

  'Invoice variants and quantities must match the enquiry':
    'The invoice products and quantities do not match this order request.',

  'Select a confirmed registered customer enquiry':
    'Confirm a registered customer’s enquiry before linking its invoice.',

  'Enquiry already linked to another invoice':
    'This enquiry is already linked to a different invoice.',

  'Link an issued invoice first':
    'Link an issued invoice before starting fulfillment.',

  'Verified full payment required':
    'The full invoice amount must be verified before fulfillment can advance.',

  'Invalid fulfillment transition':
    'The selected fulfillment stage is not available. Refresh the order.',

  'Enquiry not found or status transition is not allowed.':
    'This enquiry is no longer in the expected state. Refresh the order.',
};

/* =====================================================
   VALIDATED OWNER ACTION
===================================================== */

export async function manageCustomerOrder(
  form: FormData,
) {
  const staff = await requireStaff();

  if (staff.role !== 'owner') {
    return failure(
      'Only an active owner can manage customer order fulfillment.',
    );
  }

  const field = (name: string) =>
    String(form.get(name) ?? '').trim();

  const action = field('command');
  const id = field('id');
  const status = field('status');

  if (!isCommand(action) || !UUID.test(id)) {
    return failure(
      'Invalid customer order operation.',
    );
  }

  if (field('confirm') !== 'on') {
    return failure(
      'Confirm the requested change before continuing.',
    );
  }

  const input: Record<string, unknown> = {
    id,
    confirm: true,
  };

  if (action === 'enquiry') {
    if (
      ![
        'contacted',
        'confirmed',
        'cancelled',
      ].includes(status)
    ) {
      return failure(
        'Invalid enquiry status.',
      );
    }

    input.status = status;
  }

  if (action === 'link') {
    const invoiceNumber =
      field('invoiceNumber');

    if (
      !/^[0-9]{1,15}$/.test(invoiceNumber) ||
      !/[1-9]/.test(invoiceNumber)
    ) {
      return failure(
        'Enter the numeric reference of an issued invoice.',
      );
    }

    input.invoiceNumber = invoiceNumber;
  }

  if (action === 'advance') {
    if (
      ![
        'preparing',
        'dispatched',
        'delivered',
      ].includes(status)
    ) {
      return failure(
        'Invalid fulfillment stage.',
      );
    }

    input.status = status;
  }

  const client = await createClient();

  const { data, error } =
    await client.rpc(
      'gr_customer_order_manage',

      {
        p_action: action,
        p_input: input,
      },
    );

  if (error) {
    if (error.code === '42501') {
      return failure(
        'Your session is not authorized to manage this order.',
      );
    }

    if (error.code === '23505') {
      return failure(
        'That invoice is already linked to another customer order.',
      );
    }

    if (error.code === 'PGRST202') {
      return failure(
        'The customer order lifecycle migration is unavailable.',
      );
    }

    return failure(
      knownErrors[error.message] ??
      'The order could not be updated. Review its current state and try again.',
    );
  }

  if (!data || typeof data !== 'object') {
    return failure(
      'The order service did not confirm the update.',
    );
  }

  revalidatePath(ROUTE);

  if (action === 'link') {
    return {
      status: 'success' as const,

      message:
        'Invoice linked. Verified payments will now determine the customer’s payment status.',
    };
  }

  if (action === 'advance') {
    return {
      status: 'success' as const,

      message:
        'Fulfillment updated and the customer’s in-app order notification recorded.',
    };
  }

  return {
    status: 'success' as const,

    message:
      'Order enquiry updated successfully.',
  };
}