import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  ConversationError,
  parseThread,
  parseReceipt,
  requireAck,
  type ConversationMessage,
  type ConversationRequest,
  type ConversationRole,
  type ConversationThread,
  type EvidenceState,
} from './order-conversation';

type PendingRequest = {
  action: 'send' | 'evidence';
  payload: Record<string, unknown>;
  id: string;
};

function describeError(
  error: unknown,
): string {
  return error instanceof Error
    ? error.message
    : 'Golden Rose could not confirm this operation.';
}

function mergeMessages(
  ...groups: ConversationMessage[][]
): ConversationMessage[] {
  const messages =
    new Map<string, ConversationMessage>();

  for (const group of groups) {
    for (const message of group) {
      messages.set(
        message.id,
        message,
      );
    }
  }

  return Array.from(
    messages.values(),
  ).sort(
    (a, b) =>
      a.created_at.localeCompare(
        b.created_at,
      ) ||
      a.id.localeCompare(b.id),
  );
}

/* =====================================================
   GOLDEN ROSE — CONVERSATION CONTROLLER

   Shared by web, desktop and mobile.

   Requests are scoped to the signed-in account
   and the current customer order reference.

   Callers mount this controller with a key
   containing both identities.

   Responsibilities:
   - Authenticated conversation retrieval
   - Automatic message refresh
   - Earlier message pagination
   - Read receipt reconciliation
   - Idempotent message submission
   - Private payment evidence
   - Owner evidence review
   - Authorized receipt retrieval
   - Stale response protection
   - Component lifecycle cleanup
===================================================== */

export function useOrderConversation(
  request: ConversationRequest,
  reference: string,
  role: ConversationRole,
  enabled = true,
) {
  const [thread, setThread] =
    useState<ConversationThread | null>(
      null,
    );

  const [archive, setArchive] =
    useState<ConversationMessage[]>(
      [],
    );

  const [olderCursor, setOlderCursor] =
    useState<string | null | undefined>(
      undefined,
    );

  const [loadError, setLoadError] =
    useState('');

  const [operationError, setOperationError] =
    useState('');

  const [busy, setBusy] =
    useState(false);

  const [pending, setPending] =
    useState<PendingRequest | null>(
      null,
    );

  const pendingRef =
    useRef<PendingRequest | null>(
      null,
    );

  const mounted =
    useRef(true);

  const lock =
    useRef(false);

  const sequence =
    useRef(0);

  /* ===================================================
     COMPONENT LIFECYCLE

     Prevent an old request from updating a
     conversation that has already been closed.
  =================================================== */

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;

      sequence.current += 1;
    };
  }, []);

  /* ===================================================
     LOAD THE LATEST CONVERSATION
  =================================================== */

  const refresh = useCallback(async () => {
    if (
      !enabled ||
      !mounted.current ||
      lock.current
    ) {
      return;
    }

    const current =
      ++sequence.current;

    try {
      const result =
        await request(
          'get',
          reference,
        );

      const next =
        parseThread(
          result,
          reference,
        );

      if (
        !mounted.current ||
        current !== sequence.current
      ) {
        return;
      }

      setThread(next);

      setLoadError('');

      const latest =
        next.messages[
          next.messages.length - 1
        ];

      const hasUnread =
        next.messages.some(
          message =>
            message.sender !== role &&
            message.read_at === null,
        );

      if (
        latest &&
        hasUnread &&
        mounted.current &&
        current === sequence.current
      ) {
        /*
         * Record read status only after the
         * authorized conversation has loaded.
         */

        await request(
          'read',
          reference,
          {
            id: latest.id,
          },
        ).catch(() => {
          /*
           * A failed read marker must not discard
           * successfully retrieved messages.
           *
           * The next refresh reconciles it.
           */
        });
      }

    } catch (error) {
      if (
        !mounted.current ||
        current !== sequence.current
      ) {
        return;
      }

      /*
       * Do not continue presenting potentially
       * stale private information when account
       * access can no longer be verified.
       */

      setThread(null);

      setArchive([]);

      setOlderCursor(undefined);

      setLoadError(
        describeError(error),
      );
    }
  }, [
    request,
    reference,
    role,
    enabled,
  ]);

  /* ===================================================
     AUTOMATIC CONVERSATION SYNCHRONIZATION

     Schedule the initial network refresh outside
     the synchronous React effect execution.

     This avoids the set-state-in-effect lint
     violation without delaying the initial request
     by the regular polling interval.

     Both timers are cancelled during cleanup.
  =================================================== */

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const initialRefresh =
      setTimeout(() => {
        void refresh();
      }, 0);

    const interval =
      setInterval(() => {
        void refresh();
      }, 10000);

    return () => {
      clearTimeout(initialRefresh);

      clearInterval(interval);

      /*
       * Invalidate responses from the previous
       * polling lifecycle.
       */

      sequence.current += 1;
    };
  }, [
    enabled,
    refresh,
  ]);

  /* ===================================================
     PAGINATED MESSAGE HISTORY
  =================================================== */

  const before =
    olderCursor === undefined
      ? thread?.nextBefore ?? null
      : olderCursor;

  async function loadOlder() {
    if (
      !before ||
      !thread ||
      lock.current ||
      !enabled ||
      !mounted.current
    ) {
      return;
    }

    lock.current = true;

    sequence.current += 1;

    setBusy(true);

    setOperationError('');

    try {
      const result =
        await request(
          'get',
          reference,
          {
            before,
          },
        );

      const page =
        parseThread(
          result,
          reference,
        );

      if (!mounted.current) {
        return;
      }

      setArchive(previous =>
        mergeMessages(
          previous,
          thread.messages,
          page.messages,
        ),
      );

      setOlderCursor(
        page.nextBefore,
      );

    } catch (error) {
      if (mounted.current) {
        setOperationError(
          describeError(error),
        );
      }

    } finally {
      lock.current = false;

      if (mounted.current) {
        setBusy(false);
      }
    }
  }

  /* ===================================================
     IDEMPOTENT MESSAGE AND EVIDENCE SUBMISSION

     Keep the exact request identifier and payload
     when a network failure leaves the outcome
     uncertain.

     Retrying must not produce duplicate messages
     or duplicate payment evidence.
  =================================================== */

  async function execute(
    draft: PendingRequest,
  ): Promise<boolean> {
    if (
      lock.current ||
      !enabled ||
      !mounted.current
    ) {
      return false;
    }

    lock.current = true;

    sequence.current += 1;

    pendingRef.current =
      draft;

    setPending(draft);

    setBusy(true);

    setOperationError('');

    let confirmed = false;

    try {
      const result =
        await request(
          draft.action,
          reference,
          draft.payload,
        );

      requireAck(
        result,
        draft.id,
      );

      pendingRef.current =
        null;

      if (mounted.current) {
        setPending(null);
      }

      confirmed = true;

    } catch (error) {
      /*
       * A definitive rejection permits the
       * customer to correct their input.
       *
       * An uncertain outcome retains the
       * original identifier and exact payload.
       */

      if (
        error instanceof ConversationError &&
        error.definitive
      ) {
        pendingRef.current =
          null;

        if (mounted.current) {
          setPending(null);
        }
      }

      if (mounted.current) {
        setOperationError(
          pendingRef.current

            ? 'Delivery could not be confirmed. Retry the same submission to prevent duplicates.'

            : describeError(error),
        );
      }

    } finally {
      lock.current = false;

      if (mounted.current) {
        setBusy(false);
      }
    }

    if (mounted.current) {
      await refresh();
    }

    return confirmed;
  }

  /* ===================================================
     START A NEW SUBMISSION
  =================================================== */

  async function submit(
    action: 'send' | 'evidence',

    id: string,

    payload: Record<string, unknown>,
  ): Promise<boolean> {
    if (
      pendingRef.current ||
      lock.current ||
      !enabled ||
      !mounted.current
    ) {
      return false;
    }

    return execute({
      action,

      id,

      payload: {
        ...payload,

        id,
      },
    });
  }

  /* ===================================================
     RETRY AN UNCERTAIN SUBMISSION

     Never generate a replacement identifier here.
     The original database idempotency protection
     must remain effective across retries.
  =================================================== */

  async function retry(): Promise<boolean> {
    const draft =
      pendingRef.current;

    if (
      !draft ||
      lock.current ||
      !enabled ||
      !mounted.current
    ) {
      return false;
    }

    return execute(draft);
  }

  /* ===================================================
     OWNER EVIDENCE REVIEW

     Reviewing a transfer receipt does not record
     a payment, settle an invoice, alter inventory
     or authorize fulfilment.

     Actual payment confirmation remains the
     responsibility of the existing billing system.
  =================================================== */

  async function review(
    id: string,

    expectedState: EvidenceState,

    state: 'reviewed' | 'clarification',
  ): Promise<boolean> {
    if (
      role !== 'owner' ||
      lock.current ||
      pendingRef.current ||
      !enabled ||
      !mounted.current
    ) {
      return false;
    }

    lock.current = true;

    sequence.current += 1;

    setBusy(true);

    setOperationError('');

    let confirmed = false;

    try {
      const result =
        await request(
          'review',

          reference,

          {
            id,

            expectedState,

            state,
          },
        );

      requireAck(result);

      confirmed = true;

    } catch (error) {
      if (mounted.current) {
        setOperationError(
          describeError(error),
        );
      }

    } finally {
      lock.current = false;

      if (mounted.current) {
        setBusy(false);
      }
    }

    if (mounted.current) {
      await refresh();
    }

    return confirmed;
  }

  /* ===================================================
     AUTHORIZED PRIVATE RECEIPT RETRIEVAL

     Receipt image data is retrieved only when
     an authorized customer or owner explicitly
     requests the attachment.

     Receipt images are not embedded in the
     normal conversation history response.
  =================================================== */

  async function readReceipt(
    id: string,
  ) {
    if (
      lock.current ||
      !enabled ||
      !mounted.current
    ) {
      return null;
    }

    lock.current = true;

    sequence.current += 1;

    setBusy(true);

    setOperationError('');

    try {
      const result =
        await request(
          'receipt',

          reference,

          {
            id,
          },
        );

      if (!mounted.current) {
        return null;
      }

      return parseReceipt(
        result,
      );

    } catch (error) {
      if (mounted.current) {
        setOperationError(
          describeError(error),
        );
      }

      return null;

    } finally {
      lock.current = false;

      if (mounted.current) {
        setBusy(false);
      }
    }
  }

  /* ===================================================
     MERGE CURRENT AND EARLIER MESSAGES

     Latest message records take precedence over
     older copies, including updated read markers
     and evidence review states.
  =================================================== */

  const messages =
    thread

      ? mergeMessages(
          archive,
          thread.messages,
        )

      : [];

  /* ===================================================
     PUBLIC CONTROLLER CONTRACT

     Preserve compatibility with the existing web,
     desktop and native mobile conversation screens.
  =================================================== */

  return {
    thread,

    messages,

    hasOlder:
      Boolean(before),

    loadError,

    operationError,

    busy,

    pending,

    refresh,

    loadOlder,

    submit,

    retry,

    review,

    readReceipt,
  };
}