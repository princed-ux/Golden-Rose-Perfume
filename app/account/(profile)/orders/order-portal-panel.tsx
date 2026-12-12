'use client';

import {
  useState,
} from 'react';

import {
  Banknote,
  MessagesSquare,
} from 'lucide-react';

import {
  BrowserOrderConversation,
} from '@/src/components/order-conversation-browser';

import OrderPortalPanelCore
  from './order-portal-panel-core';

import '@/src/components/order-conversations.css';

/* =====================================================
   GOLDEN ROSE — CUSTOMER ORDER WORKSPACE

   The existing order portal remains responsible for:
   - Approved products
   - Original and revised quantities
   - Official invoice
   - Bank transfer instructions
   - Verified payments and receipts
   - Delivery confirmation
   - Order activity

   This wrapper adds the persistent conversation
   without replacing those implementations.
===================================================== */

type Props = {
  viewer: string;
  reference: string;
};

type View =
  | 'messages'
  | 'details';

export default function OrderPortalPanel(
  props: Props,
) {
  return (
    <CustomerOrderWorkspace
      key={`${props.viewer}:${props.reference}`}
      {...props}
    />
  );
}

function CustomerOrderWorkspace({
  viewer,
  reference,
}: Props) {
  const [view, setView] =
    useState<View>('messages');

  return (
    <div className="gr-msg-workspace">

      <nav
        className="gr-msg-panel gr-msg-actions"
        aria-label="Customer order sections"
      >

        <button
          type="button"
          aria-pressed={view === 'messages'}
          aria-controls="gr-order-messages"
          className={
            'gr-msg-button ' +
            (
              view === 'messages'
                ? 'gr-msg-button--primary'
                : ''
            )
          }
          onClick={() =>
            setView('messages')
          }
        >
          <MessagesSquare size={19} />

          Messages
        </button>

        <button
          type="button"
          aria-pressed={view === 'details'}
          aria-controls="gr-order-details"
          className={
            'gr-msg-button ' +
            (
              view === 'details'
                ? 'gr-msg-button--primary'
                : ''
            )
          }
          onClick={() =>
            setView('details')
          }
        >
          <Banknote size={19} />

          Order details and payment
        </button>

      </nav>

      {/*
       * Retain the conversation while switching tabs,
       * preserving drafts and uncertain submissions.
       *
       * Polling pauses while the conversation is hidden.
       */}

      <div
        id="gr-order-messages"
        hidden={view !== 'messages'}
        style={{
          display:
            view === 'messages'
              ? 'block'
              : 'none',
        }}
      >
        <BrowserOrderConversation
          viewer={viewer}
          reference={reference}
          enabled={view === 'messages'}
          onOrderDetails={() =>
            setView('details')
          }
        />
      </div>

      {/*
       * Use the original complete order implementation.
       * Mount only while viewing order details so that
       * unnecessary background polling is avoided.
       */}

      <div
        id="gr-order-details"
        hidden={view !== 'details'}
      >
        {view === 'details' && (
          <OrderPortalPanelCore
            viewer={viewer}
            reference={reference}
          />
        )}
      </div>

    </div>
  );
}