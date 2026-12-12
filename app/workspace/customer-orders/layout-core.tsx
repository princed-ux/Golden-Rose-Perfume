import {
  Suspense,
  type ReactNode,
} from 'react';

import Link from 'next/link';

import { notFound } from 'next/navigation';
import { revalidatePath } from 'next/cache';

import {
  BellRing,
  CheckCircle2,
  MessageCircle,
  ArrowUpRight,
} from 'lucide-react';

import {
  ActionForm,
  ActionButton,
} from '@/src/components/action-feedback';

import {
  requireStaff,
} from '@/src/lib/golden-rose/staff';

import {
  createClient,
} from '@/src/lib/supabase/server';

import {
  ORDER_REFERENCE,
  isRecord,
  portalDate,
} from '@/src/domain/customer-order-portal';

const route = '/workspace/customer-orders';

type AttentionRequest = {
  id: string;
  reference: string;
  customer_name: string;
  delivery: string;
  revision: number;
  updated_at: string;
};

function validRequest(
  value: unknown,
): value is AttentionRequest {
  return isRecord(value) &&
    typeof value.id === 'string' &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value.id) &&
    typeof value.reference === 'string' &&
    ORDER_REFERENCE.test(value.reference) &&
    typeof value.customer_name === 'string' &&
    typeof value.delivery === 'string' &&
    typeof value.revision === 'number' &&
    Number.isSafeInteger(value.revision) &&
    value.revision > 0 &&
    typeof value.updated_at === 'string' &&
    Number.isFinite(Date.parse(value.updated_at));
}

function failure(message: string) {
  return {
    status: 'error' as const,
    message,
  };
}

async function resolveRequest(form: FormData) {
  'use server';

  const staff = await requireStaff();

  if (staff.role !== 'owner') {
    return failure('Owner access is required.');
  }

  const id = form.get('id');
  const revision = Number(form.get('revision'));
  const expectedUpdatedAt = form.get('updatedAt');

  if (
    typeof id !== 'string' ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) ||
    !Number.isSafeInteger(revision) ||
    revision < 1 ||
    typeof expectedUpdatedAt !== 'string' ||
    !Number.isFinite(Date.parse(expectedUpdatedAt)) ||
    form.get('confirm') !== 'on'
  ) {
    return failure(
      'Confirm that you have handled the delivery request.',
    );
  }

  try {
    const client = await createClient();

    const { data, error } = await client.rpc(
      'gr_order_delivery_attention',
      {
        p_action: 'resolve',
        p_payload: {
          id,
          revision,
          expectedUpdatedAt,
        },
      },
    );

    if (error || data?.ok !== true) {
      return failure(
        'This request may have changed. Refresh and review it again.',
      );
    }
  } catch {
    return failure(
      'The store could not confirm this operation. Please refresh.',
    );
  }

  revalidatePath(route);

  return {
    status: 'success' as const,
    message: 'Delivery assistance request resolved.',
  };
}

async function DeliveryAttentionPanel() {
  const staff = await requireStaff();

  if (staff.role !== 'owner') {
    notFound();
  }

  let items: AttentionRequest[] = [];
  let unavailable = false;

  try {
    const client = await createClient();

    const { data, error } = await client.rpc(
      'gr_order_delivery_attention',
      {
        p_action: 'list',
        p_payload: {
          offset: 0,
        },
      },
    );

    if (
      error ||
      data?.ok !== true ||
      !Array.isArray(data.items) ||
      !data.items.every(validRequest)
    ) {
      unavailable = true;
    } else {
      items = data.items;
    }

  } catch {
    unavailable = true;
  }

  return (
    <section className="mx-auto w-full max-w-7xl px-4 pt-5">

      <div className="grid gap-5 rounded-2xl border border-gr-border bg-gr-surface p-5 sm:p-6">

        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <BellRing
              size={24}
              className="mt-1 shrink-0"
            />

            <div>
              <h2 className="text-xl font-semibold">
                Customer assistance
              </h2>

              <p className="mt-2 text-sm text-gr-muted">
                Orders requiring a human response.
                Customers who confirm their delivery details
                do not need manual follow-up.
              </p>
            </div>
          </div>

          <Link
            href={route}
            className="rounded-xl border border-gr-border px-4 py-2 text-sm"
          >
            Refresh requests
          </Link>
        </header>

        {unavailable ? (
          <p role="alert" className="text-sm">
            Assistance requests could not be loaded.
            Refresh the page before continuing.
          </p>
        ) : items.length === 0 ? (
          <div className="flex items-center gap-3 rounded-xl border border-gr-border p-4">
            <CheckCircle2 size={21} />

            <div>
              <strong>No delivery exceptions</strong>

              <p className="mt-1 text-sm text-gr-muted">
                There are no unresolved delivery assistance
                requests at the moment.
              </p>
            </div>
          </div>
        ) : (
          <div className="grid gap-4">

            <p className="text-sm font-semibold">
              {items.length === 50
                ? 'Showing the latest 50 unresolved requests'
                : `${items.length} unresolved ${
                    items.length === 1
                      ? 'request'
                      : 'requests'
                  }`}
            </p>

            {items.map(item => (
              <article
                key={item.id}
                className="grid gap-4 rounded-xl border border-gr-border p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="flex items-center gap-2 font-semibold">
                      <MessageCircle size={18} />

                      {item.customer_name}
                    </h3>

                    <p className="mt-1 text-sm text-gr-muted">
                      {item.reference}
                    </p>

                    <p className="mt-1 text-xs text-gr-muted">
                      Requested {portalDate(item.updated_at)}
                    </p>
                  </div>

                  <span className="rounded-lg border border-gr-border px-3 py-1 text-xs font-semibold">
                    Needs attention
                  </span>
                </div>

                <div className="rounded-xl bg-gr-surface-alt p-4">
                  <p className="text-xs text-gr-muted">
                    Customer's delivery information
                  </p>

                  <p className="mt-2 whitespace-pre-wrap break-words text-sm">
                    {item.delivery}
                  </p>
                </div>

                <Link
                  href={
                    `${route}/${encodeURIComponent(item.reference)}`
                  }
                  className="inline-flex min-h-10 items-center gap-2 justify-self-start rounded-xl border border-gr-border px-4 py-2 text-sm font-semibold"
                >
                  Open customer order
                  <ArrowUpRight size={16} />
                </Link>

                <ActionForm
                  action={resolveRequest}
                  className="grid gap-3 border-t border-gr-border pt-4"
                >
                  <input
                    type="hidden"
                    name="id"
                    value={item.id}
                  />

                  <input
                    type="hidden"
                    name="revision"
                    value={item.revision}
                  />

                  <input
                    type="hidden"
                    name="updatedAt"
                    value={item.updated_at}
                  />

                  <label className="flex items-start gap-3 text-sm">
                    <input
                      type="checkbox"
                      name="confirm"
                      required
                      className="mt-1"
                    />

                    <span>
                      I have addressed this customer's
                      delivery assistance request.
                    </span>
                  </label>

                  <ActionButton
                    type="submit"
                    pendingLabel="Resolving..."
                    className="min-h-10 justify-self-start rounded-xl bg-gr-strong-hover px-4 py-2 text-sm font-semibold text-gr-on-strong"
                  >
                    Mark as resolved
                  </ActionButton>

                </ActionForm>
              </article>
            ))}

          </div>
        )}

        <p className="text-xs leading-5 text-gr-muted">
          Resolving an assistance request does not
          confirm payment, alter an invoice or mark
          an order as delivered.
        </p>

      </div>
    </section>
  );
}

export default function CustomerOrdersLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <>
      <Suspense fallback={null}>
        <DeliveryAttentionPanel />
      </Suspense>

      {children}
    </>
  );
}