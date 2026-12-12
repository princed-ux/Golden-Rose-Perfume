'use client';

import {
  useMemo,
} from 'react';

import Link from 'next/link';

import {
  ArrowUpRight,
} from 'lucide-react';

import {
  createClient,
} from '@/src/lib/supabase/client';

import {
  getSupabaseConfig,
} from '@/src/lib/supabase/config';

import {
  createConversationTransport,
  type ConversationRole,
} from '@/src/domain/order-conversation';

import {
  OrderConversation,
  OrderConversationInbox,
} from './order-conversations';

function useConversationRequest(
  viewer: string,
  role: ConversationRole,
) {
  return useMemo(() => {
    const client = createClient();

    const config =
      getSupabaseConfig();

    return createConversationTransport({
      ...config,

      viewer,
      role,

      session: async () => {
        const {
          data,
          error,
        } = await client.auth.getSession();

        if (
          error ||
          !data.session ||
          data.session.user.is_anonymous
        ) {
          return null;
        }

        return {
          userId:
            data.session.user.id,

          token:
            data.session.access_token,
        };
      },
    });
  }, [
    viewer,
    role,
  ]);
}

/* =====================================================
   CUSTOMER CONVERSATION
===================================================== */

export function BrowserOrderConversation({
  viewer,
  reference,
  enabled = true,
  onOrderDetails,
}: {
  viewer: string;
  reference: string;
  enabled?: boolean;
  onOrderDetails?: () => void;
}) {
  const request =
    useConversationRequest(
      viewer,
      'customer',
    );

  return (
    <OrderConversation
      key={`${viewer}:${reference}`}
      reference={reference}
      role="customer"
      request={request}
      enabled={enabled}
      onOrderDetails={onOrderDetails}
    />
  );
}

/* =====================================================
   AUTHENTICATED OWNER INBOX
===================================================== */

export function BrowserConversationInbox({
  viewer,
}: {
  viewer: string;
}) {
  const request =
    useConversationRequest(
      viewer,
      'owner',
    );

  return (
    <OrderConversationInbox
      key={viewer}
      request={request}
      renderOrderLink={reference => (
        <Link
          href={
            '/workspace/customer-orders/' +
            encodeURIComponent(reference)
          }
          className="gr-msg-button"
        >
          Open order management
          <ArrowUpRight size={16} />
        </Link>
      )}
    />
  );
}