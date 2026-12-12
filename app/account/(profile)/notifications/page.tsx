import type { Metadata } from 'next';

import { Suspense } from 'react';

import {
  CustomerAccountShell,
} from '@/src/components/customer-account-shell';

import {
  requireCustomer,
} from '@/src/lib/customer/session';

import NotificationsClient from './notifications-client';

export const metadata: Metadata = {
  title: 'Notifications — Golden Rose Perfume',
  robots: {
    index: false,
    follow: false,
  },
};

async function CustomerNotifications() {
  const customer =
    await requireCustomer();

  return (
    <CustomerAccountShell
      active="notifications"
      name={customer.name}
    >
      <div className="grc-page min-w-0">

        <header className="grc-page__heading">
          <p className="grc-eyebrow">
            STAY CONNECTED
          </p>

          <h1>Notifications.</h1>

          <p>
            Your order updates, private messages,
            fragrance discoveries and Golden Rose
            announcements, all in one place.
          </p>
        </header>

        <NotificationsClient
          key={customer.id}
          viewer={customer.id}
        />

      </div>
    </CustomerAccountShell>
  );
}

export default function NotificationsPage() {
  return (
    <Suspense
      fallback={
        <p className="grc-loading" role="status">
          Loading notifications…
        </p>
      }
    >
      <CustomerNotifications />
    </Suspense>
  );
}