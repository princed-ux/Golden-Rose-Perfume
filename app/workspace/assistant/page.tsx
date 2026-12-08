
import type { Metadata } from 'next';

import { Suspense } from 'react';

import { notFound } from 'next/navigation';

import {
  requireStaff,
} from '@/src/lib/golden-rose/staff';

import {
  loadMyPermissions,
} from '../permissions/actions';

import AssistantClient from './assistant-client';

export const metadata: Metadata = {
  title: 'Amara | Golden Rose Perfume',

  description:
    'Private business intelligence and operational assistance for Golden Rose owners.',

  robots: {
    index: false,
    follow: false,
  },

  referrer: 'no-referrer',
};

async function AuthorizedAssistant() {
  const staff = await requireStaff();

  if (staff.role !== 'owner') {
    notFound();
  }

  const permissions =
    await loadMyPermissions();

  if (
    !permissions.ok ||
    permissions.data.userId !== staff.userId ||
    permissions.data.role !== 'owner' ||
    permissions.data.assistantAllowed !== true
  ) {
    return (
      <section
        role="alert"
        className="rounded-2xl border border-gr-border bg-gr-surface p-6"
      >
        <h1 className="text-xl font-semibold">
          Amara access unavailable
        </h1>

        <p className="mt-3 text-sm leading-6 text-gr-muted">
          Your owner assistant permissions could not
          be verified. Refresh your session and try
          again.
        </p>
      </section>
    );
  }

  return (
    <AssistantClient
      key={staff.userId}
      ownerName={staff.displayName}
    />
  );
}

export default function AssistantPage() {
  return (
    <Suspense
      fallback={
        <p
          className="p-6 text-sm text-gr-muted"
          role="status"
        >
          Verifying Amara access…
        </p>
      }
    >
      <AuthorizedAssistant />
    </Suspense>
  );
}