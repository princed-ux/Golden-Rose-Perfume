export const CONVERSATION_REFERENCE =
  /^GR-WA-\d{7,18}$/;

export const CONVERSATION_UUID =
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export const RECEIPT_LIMIT = 1048576;

export type ConversationRole =
  | 'customer'
  | 'owner';

export type ConversationAction =
  | 'list'
  | 'get'
  | 'send'
  | 'evidence'
  | 'read'
  | 'review'
  | 'receipt';

export type ConversationRequest = (
  action: ConversationAction,
  reference: string | null,
  payload?: Record<string, unknown>,
) => Promise<unknown>;

export type EvidenceState =
  | 'submitted'
  | 'reviewed'
  | 'clarification';

export type ReceiptImage = {
  mime: 'image/jpeg' | 'image/png';
  base64: string;
};

export type ConversationMessage = {
  id: string;
  sender: ConversationRole;
  kind: 'message' | 'payment_evidence';
  body: string;
  created_at: string;
  read_at: string | null;
  payment_reference: string | null;
  amount_minor: number | null;
  transfer_date: string | null;
  evidence_state: EvidenceState | null;
  reviewed_at: string | null;
  has_receipt: boolean;
};

export const stageLabels = {
  prepared: 'Order received',
  contacted: 'Under review',
  confirmed: 'Order approved',
  cancelled: 'Order cancelled',
  awaiting_payment: 'Invoice ready',
  partially_paid: 'Partial payment verified',
  paid: 'Payment verified',
  preparing: 'Preparing order',
  dispatched: 'Dispatched',
  delivered: 'Delivered',
  invoice_voided: 'Invoice cancelled',
} as const;

export type ConversationStage =
  keyof typeof stageLabels;

export type ConversationThread = {
  reference: string;
  stage: ConversationStage;
  balanceMinor: number | null;

  events: {
    stage: ConversationStage;
    at: string;
  }[];

  messages: ConversationMessage[];

  nextBefore: string | null;
};

export type InboxItem = {
  reference: string;
  customer_name: string;
  unread: number;
  pending_evidence: number;
  needs_help: boolean;
  last_activity: string;
};

function record(
  v: unknown,
): v is Record<string, unknown> {
  return (
    v !== null &&
    typeof v === 'object' &&
    !Array.isArray(v)
  );
}

function integer(
  v: unknown,
): v is number {
  return (
    typeof v === 'number' &&
    Number.isSafeInteger(v) &&
    v >= 0 &&
    v <= 9000000000000000
  );
}

function date(
  v: unknown,
): v is string {
  return (
    typeof v === 'string' &&
    Number.isFinite(Date.parse(v))
  );
}

function stage(
  v: unknown,
): v is ConversationStage {
  return (
    typeof v === 'string' &&
    Object.prototype.hasOwnProperty.call(
      stageLabels,
      v,
    )
  );
}

function invalid(): never {
  throw new Error(
    'Golden Rose returned an invalid conversation response.',
  );
}

export class ConversationError extends Error {
  constructor(
    message: string,
    public readonly definitive: boolean,
  ) {
    super(message);
    this.name = 'ConversationError';
  }
}

/* =====================================================
   MESSAGE VALIDATION
===================================================== */

export function parseMessage(
  v: unknown,
): ConversationMessage {
  if (
    !record(v) ||
    typeof v.id !== 'string' ||
    !CONVERSATION_UUID.test(v.id) ||
    (v.sender !== 'customer' &&
      v.sender !== 'owner') ||
    (v.kind !== 'message' &&
      v.kind !== 'payment_evidence') ||
    typeof v.body !== 'string' ||
    !v.body.trim() ||
    v.body.length > 1500 ||
    !date(v.created_at) ||
    !(v.read_at === null || date(v.read_at)) ||
    !(v.reviewed_at === null ||
      date(v.reviewed_at)) ||
    typeof v.has_receipt !== 'boolean'
  ) {
    return invalid();
  }

  if (v.kind === 'payment_evidence') {
    if (
      v.sender !== 'customer' ||
      typeof v.payment_reference !== 'string' ||
      v.payment_reference.length < 3 ||
      v.payment_reference.length > 100 ||
      !integer(v.amount_minor) ||
      v.amount_minor === 0 ||
      typeof v.transfer_date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(
        v.transfer_date,
      ) ||
      !date(v.transfer_date) ||
      ![
        'submitted',
        'reviewed',
        'clarification',
      ].includes(String(v.evidence_state))
    ) {
      return invalid();
    }
  } else if (
    v.payment_reference !== null ||
    v.amount_minor !== null ||
    v.transfer_date !== null ||
    v.evidence_state !== null ||
    v.reviewed_at !== null ||
    v.has_receipt
  ) {
    return invalid();
  }

  return {
    id: v.id,
    sender: v.sender,
    kind: v.kind,
    body: v.body,
    created_at: v.created_at,
    read_at: v.read_at,
    reviewed_at: v.reviewed_at,
    has_receipt: v.has_receipt,

    payment_reference:
      v.payment_reference as string | null,

    amount_minor:
      v.amount_minor as number | null,

    transfer_date:
      v.transfer_date as string | null,

    evidence_state:
      v.evidence_state as EvidenceState | null,
  };
}

/* =====================================================
   CONVERSATION HISTORY
===================================================== */

export function parseThread(
  v: unknown,
  reference: string,
): ConversationThread {
  if (
    !record(v) ||
    v.ok !== true ||
    v.reference !== reference ||
    !CONVERSATION_REFERENCE.test(reference) ||
    !stage(v.stage) ||
    !(
      v.balanceMinor === null ||
      integer(v.balanceMinor)
    ) ||
    !Array.isArray(v.events) ||
    v.events.length > 20 ||
    !Array.isArray(v.messages) ||
    v.messages.length > 51
  ) {
    return invalid();
  }

  const events = v.events.map(event => {
    if (
      !record(event) ||
      !stage(event.stage) ||
      !date(event.at)
    ) {
      return invalid();
    }

    return {
      stage: event.stage,
      at: event.at,
    };
  });

  const rows =
    v.messages.map(parseMessage);

  if (
    new Set(rows.map(m => m.id)).size !==
      rows.length
  ) {
    return invalid();
  }

  const messages =
    rows.slice(0, 50).reverse();

  return {
    reference,
    stage: v.stage,
    balanceMinor: v.balanceMinor,
    events,
    messages,

    nextBefore:
      rows.length > 50
        ? messages[0].id
        : null,
  };
}

/* =====================================================
   OWNER INBOX
===================================================== */

export function parseInbox(
  v: unknown,
): {
  items: InboxItem[];
  hasMore: boolean;
} {
  if (
    !record(v) ||
    v.ok !== true ||
    !Array.isArray(v.items) ||
    v.items.length > 21
  ) {
    return invalid();
  }

  const rows = v.items.map(row => {
    if (
      !record(row) ||
      typeof row.reference !== 'string' ||
      !CONVERSATION_REFERENCE.test(
        row.reference,
      ) ||
      typeof row.customer_name !== 'string' ||
      !row.customer_name.trim() ||
      row.customer_name.length > 120 ||
      !integer(row.unread) ||
      !integer(row.pending_evidence) ||
      typeof row.needs_help !== 'boolean' ||
      !date(row.last_activity)
    ) {
      return invalid();
    }

    return {
      reference: row.reference,

      customer_name: row.customer_name,

      unread: row.unread,

      pending_evidence:
        row.pending_evidence,

      needs_help: row.needs_help,

      last_activity:
        row.last_activity,
    };
  });

  return {
    items: rows.slice(0, 20),

    hasMore: rows.length > 20,
  };
}

/* =====================================================
   PRIVATE RECEIPT IMAGES
===================================================== */

export function receiptImage(
  base64: unknown,
): ReceiptImage {
  if (
    typeof base64 !== 'string' ||
    base64.length > 1398104 ||
    base64.length < 12 ||
    base64.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)
  ) {
    return invalid();
  }

  if (base64.startsWith('iVBORw0KGgo')) {
    return {
      mime: 'image/png',
      base64,
    };
  }

  if (base64.startsWith('/9j/')) {
    return {
      mime: 'image/jpeg',
      base64,
    };
  }

  throw new Error(
    'Choose a JPEG or PNG receipt image, no larger than 1 MB.',
  );
}

export function parseReceipt(
  v: unknown,
): ReceiptImage {
  if (!record(v) || v.ok !== true) {
    return invalid();
  }

  const image = receiptImage(v.base64);

  if (image.mime !== v.mime) {
    return invalid();
  }

  return image;
}

export function requireAck(
  v: unknown,
  id?: string,
): void {
  if (
    !record(v) ||
    v.ok !== true ||
    (id !== undefined && v.id !== id)
  ) {
    return invalid();
  }
}

/* =====================================================
   INTEGER MONEY AND LOCAL DATE HELPERS
===================================================== */

export function parseAmount(
  value: string,
): number {
  const match =
    /^(0|[1-9]\d{0,12})(?:\.(\d{1,2}))?$/
      .exec(value.trim());

  if (!match) {
    throw new Error(
      'Enter a valid naira amount, using up to two decimal places.',
    );
  }

  const minor =
    Number(match[1]) * 100 +
    Number(
      (match[2] ?? '').padEnd(2, '0'),
    );

  if (!integer(minor) || minor === 0) {
    throw new Error(
      'Enter a positive payment amount.',
    );
  }

  return minor;
}

export function todayLagos(): string {
  const parts = new Intl.DateTimeFormat(
    'en-CA',
    {
      timeZone: 'Africa/Lagos',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    },
  ).formatToParts(new Date());

  return ['year', 'month', 'day']
    .map(
      type =>
        parts.find(
          p => p.type === type,
        )?.value ?? '',
    )
    .join('-');
}

export function conversationMoney(
  minor: number,
): string {
  return new Intl.NumberFormat(
    'en-NG',
    {
      style: 'currency',
      currency: 'NGN',
    },
  ).format(minor / 100);
}

export function conversationDate(
  value: string,
): string {
  return new Intl.DateTimeFormat(
    'en-NG',
    {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Africa/Lagos',
    },
  ).format(new Date(value));
}

export function acceptsEvidence(
  thread: ConversationThread | null,
): boolean {
  return (
    !!thread &&
    [
      'awaiting_payment',
      'partially_paid',
    ].includes(thread.stage) &&
    (thread.balanceMinor ?? 0) > 0
  );
}

/* =====================================================
   AUTOMATED ORDER ASSISTANCE

   These messages are derived from verified order
   stages. No AI-generated bank details or payment
   confirmations are permitted.
===================================================== */

export function automatedOrderText(
  thread: ConversationThread,
): string {
  switch (thread.stage) {
    case 'prepared':
      return 'Your order request is recorded. The store will review product availability.';

    case 'contacted':
      return 'Golden Rose is reviewing your request.';

    case 'confirmed':
      return 'Your order has been approved. Please check your delivery details. Payment instructions appear after the invoice is issued.';

    case 'awaiting_payment':
    case 'partially_paid':
      return 'Your invoice is ready. Open Order details and payment for the official receiving account and outstanding balance. If you have transferred money, submit your evidence here.';

    case 'paid':
      return 'Your payment has been independently verified. Golden Rose will prepare your order.';

    case 'preparing':
      return 'Golden Rose is preparing your order.';

    case 'dispatched':
      return 'Your order has been dispatched.';

    case 'delivered':
      return 'Your order has been delivered. Thank you for shopping with Golden Rose.';

    case 'cancelled':
    case 'invoice_voided':
      return 'This order or invoice has been cancelled. Do not send payment.';
  }
}

/* =====================================================
   SHARED AUTHENTICATED TRANSPORT

   The credential is pinned to the expected account.
   Server authorization is independently enforced
   by gr_order_conversation.
===================================================== */

export function createConversationTransport(
  config: {
    url: string;

    publishableKey: string;

    viewer: string;

    role: ConversationRole;

    session: () => Promise<{
      userId: string;
      token: string;
    } | null>;
  },
): ConversationRequest {
  return async (
    action,
    reference,
    payload = {},
  ) => {
    const url = new URL(config.url);

    if (
      url.origin !==
        'https://eixbmsethgrtezhdmgsh.supabase.co' ||
      url.pathname !== '/' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !/^sb_publishable_[A-Za-z0-9_-]+$/.test(
        config.publishableKey,
      ) ||
      !CONVERSATION_UUID.test(config.viewer) ||
      (
        action !== 'list' &&
        (
          !reference ||
          !CONVERSATION_REFERENCE.test(reference)
        )
      )
    ) {
      throw new ConversationError(
        'The conversation service is not configured.',
        true,
      );
    }

    const before = await config.session();

    if (
      !before ||
      before.userId !== config.viewer ||
      !before.token
    ) {
      throw new ConversationError(
        'Your account changed. Sign in again.',
        true,
      );
    }

    const controller =
      new AbortController();

    const timer = setTimeout(
      () => controller.abort(),
      20000,
    );

    try {
      const response = await fetch(
        `${url.origin}/rest/v1/rpc/gr_order_conversation`,
        {
          method: 'POST',

          credentials: 'omit',

          redirect: 'error',

          signal: controller.signal,

          headers: {
            apikey: config.publishableKey,

            Authorization:
              `Bearer ${before.token}`,

            'Content-Type':
              'application/json',

            Accept: 'application/json',
          },

          body: JSON.stringify({
            p_role: config.role,

            p_action: action,

            p_reference: reference,

            p_payload: payload,
          }),
        },
      );

      const data: unknown =
        await response.json().catch(
          () => null,
        );

      if (!response.ok) {
        const code =
          record(data) ? data.code : null;

        throw new ConversationError(
          response.status === 401 ||
          response.status === 403 ||
          code === '42501'
            ? 'This conversation is not available to your account.'
            : code === '23505'
              ? 'This transfer reference is already recorded. Refresh the conversation.'
              : code === '22023' ||
                  code === '40001'
                ? 'The request was rejected. Check the latest order and try again.'
                : 'Golden Rose could not confirm this request. Please retry.',

          [
            400,
            401,
            403,
            404,
            409,
            422,
            429,
          ].includes(response.status),
        );
      }

      const after = await config.session();

      if (
        !after ||
        after.userId !== config.viewer
      ) {
        throw new ConversationError(
          'Your account changed. Sign in again.',
          false,
        );
      }

      return data;

    } finally {
      clearTimeout(timer);
    }
  };
}