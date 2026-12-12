import type {
  ReactNode,
} from 'react';

import Link from 'next/link';

import {
  ClipboardList,
  MessagesSquare,
} from 'lucide-react';

import CustomerOrdersLayoutCore
  from './layout-core';

/* =====================================================
   GOLDEN ROSE — OWNER CUSTOMER ORDER WORKSPACE

   Preserve existing delivery exceptions, order
   management, review forms and invoice operations.

   Add direct access to the private conversation inbox.
===================================================== */

export default function CustomerOrdersLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <>

      <nav
        aria-label="Customer order services"
        className="mx-auto flex w-full max-w-7xl flex-wrap gap-3 px-4 pt-5"
      >

        <Link
          href="/workspace/customer-orders"
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-gr-border bg-gr-surface px-4 py-3 text-sm font-semibold"
        >
          <ClipboardList
            size={19}
            aria-hidden="true"
          />

          Customer Orders
        </Link>

        <Link
          href="/workspace/customer-orders/messages"
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-gr-border bg-gr-surface px-4 py-3 text-sm font-semibold"
        >
          <MessagesSquare
            size={19}
            aria-hidden="true"
          />

          Customer Messages
        </Link>

      </nav>

      <CustomerOrdersLayoutCore>
        {children}
      </CustomerOrdersLayoutCore>

    </>
  );
}