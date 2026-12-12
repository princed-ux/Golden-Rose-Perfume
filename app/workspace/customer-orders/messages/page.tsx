import type {
  Metadata,
} from 'next';

import {
  Suspense,
} from 'react';

import {
  notFound,
} from 'next/navigation';

import {
  requireStaff,
} from '@/src/lib/golden-rose/staff';

import {
  BrowserConversationInbox,
} from '@/src/components/order-conversation-browser';

export const metadata: Metadata = {
  title: 'Customer Messages — Golden Rose Perfume',
};

/* =====================================================
   OWNER PRIVATE CONVERSATIONS

   The server page requires owner access.
   Every message, receipt and review operation
   independently enforces database authorization.
===================================================== */

async function OwnerMessages() {
  const staff =
    await requireStaff();

  if (staff.role !== 'owner') {
    notFound();
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6">

      <BrowserConversationInbox
        key={staff.userId}
        viewer={staff.userId}
      />

    </div>
  );
}

export default function CustomerMessagesPage() {
  return (
    <Suspense
      fallback={
        <div
          role="status"
          className="p-6 text-sm"
        >
          Loading customer conversations…
        </div>
      }
    >
      <OwnerMessages />
    </Suspense>
  );
}