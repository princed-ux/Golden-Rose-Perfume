export const ORDER_REFERENCE = /^GR-WA-\d{7,18}$/;

export const ORDER_STAGES = [
  'prepared',
  'contacted',
  'confirmed',
  'cancelled',
  'awaiting_payment',
  'partially_paid',
  'paid',
  'preparing',
  'dispatched',
  'delivered',
  'invoice_voided',
] as const;

export type OrderStage = typeof ORDER_STAGES[number];

export const ORDER_LABELS: Record<OrderStage, string> = {
  prepared: 'Order received',
  contacted: 'Under review',
  confirmed: 'Order approved',
  cancelled: 'Order cancelled',
  awaiting_payment: 'Awaiting payment',
  partially_paid: 'Partial payment verified',
  paid: 'Payment verified',
  preparing: 'Preparing your order',
  dispatched: 'Order dispatched',
  delivered: 'Order delivered',
  invoice_voided: 'Invoice cancelled',
};

export type DeliveryResponse = 'confirmed' | 'needs_help';

export type PortalLine = {
  variantId: string;
  name: string;
  quantity: number;
  priceMinor: number;
  sizeMl: number | null;
};

export type PaymentInstructions = {
  bankName: string;
  accountName: string;
  accountNumber: string;
  reference: string;
};

export type PortalReceipt = {
  number: string;
  amountMinor: number;
  recordedAt: string;
};

export type PortalInvoice = {
  number: string;
  state: 'issued' | 'voided';
  issuedAt: string;
  totalMinor: number;
  paidMinor: number;
  balanceMinor: number | null;
  receipts: PortalReceipt[];
};

export type PortalEvent = {
  stage: OrderStage;
  at: string;
};

export type OrderPortal = {
  reference: string;
  stage: OrderStage;
  revision: number | null;
  originalItems: PortalLine[];
  originalTotalMinor: number;
  items: PortalLine[];
  totalMinor: number;
  delivery: string;
  invoice: PortalInvoice | null;
  events: PortalEvent[];
  paymentInstructions: PaymentInstructions | null;
  deliveryResponse: {
    response: DeliveryResponse;
    needsAttention: boolean;
    updatedAt: string;
  } | null;
};

export function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value);
}

export function validMoney(
  value: unknown,
): value is number {
  return typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= 9_000_000_000_000_000;
}

function validDate(
  value: unknown,
): value is string {
  return typeof value === 'string' &&
    Number.isFinite(Date.parse(value));
}

function validStage(
  value: unknown,
): value is OrderStage {
  return ORDER_STAGES.some(stage => stage === value);
}

function text(
  value: unknown,
  max: number,
): value is string {
  return typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= max;
}

function positiveInteger(
  value: unknown,
): value is number {
  return typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value > 0;
}

function invalid(): never {
  throw new Error(
    'The store returned order information that could not be verified. Refresh before continuing.',
  );
}

export function parsePortalLines(
  value: unknown,
): PortalLine[] {
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > 50
  ) {
    return invalid();
  }

  const seen = new Set<string>();

  return value.map(item => {
    if (
      !isRecord(item) ||
      typeof item.variantId !== 'string' ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(item.variantId) ||
      seen.has(item.variantId) ||
      !text(item.name, 500) ||
      !positiveInteger(item.quantity) ||
      item.quantity > 100 ||
      !validMoney(item.priceMinor) ||
      !(
        item.sizeMl === null ||
        (
          typeof item.sizeMl === 'number' &&
          Number.isFinite(item.sizeMl) &&
          item.sizeMl > 0
        )
      ) ||
      !validMoney(item.priceMinor * item.quantity)
    ) {
      return invalid();
    }

    seen.add(item.variantId);

    return {
      variantId: item.variantId,
      name: item.name,
      quantity: item.quantity,
      priceMinor: item.priceMinor,
      sizeMl: item.sizeMl,
    };
  });
}

export function parsePaymentInstructions(
  value: unknown,
  reference: string,
): PaymentInstructions | null {
  if (value === null || value === undefined) {
    return null;
  }

  if (
    !isRecord(value) ||
    !text(value.bankName, 100) ||
    !text(value.accountName, 150) ||
    typeof value.accountNumber !== 'string' ||
    !/^\d{10}$/.test(value.accountNumber) ||
    value.reference !== reference
  ) {
    return invalid();
  }

  return {
    bankName: value.bankName,
    accountName: value.accountName,
    accountNumber: value.accountNumber,
    reference,
  };
}

function parseInvoice(
  value: unknown,
): PortalInvoice | null {
  if (value === null) return null;

  if (
    !isRecord(value) ||
    typeof value.number !== 'string' ||
    !/^[0-9]{1,19}$/.test(value.number) ||
    !/[1-9]/.test(value.number) ||
    (
      value.state !== 'issued' &&
      value.state !== 'voided'
    ) ||
    !validDate(value.issuedAt) ||
    !validMoney(value.totalMinor) ||
    !validMoney(value.paidMinor) ||
    !Array.isArray(value.receipts)
  ) {
    return invalid();
  }

  const balance = value.balanceMinor;

  if (
    value.state === 'issued' &&
    (
      !validMoney(balance) ||
      balance !== Math.max(
        value.totalMinor - value.paidMinor,
        0,
      )
    )
  ) {
    return invalid();
  }

  if (
    value.state === 'voided' &&
    balance !== null
  ) {
    return invalid();
  }

  const seen = new Set<string>();

  const receipts = value.receipts.map(receipt => {
    if (
      !isRecord(receipt) ||
      typeof receipt.number !== 'string' ||
      !/^\d{1,19}$/.test(receipt.number) ||
      seen.has(receipt.number) ||
      !validMoney(receipt.amountMinor) ||
      receipt.amountMinor <= 0 ||
      !validDate(receipt.recordedAt)
    ) {
      return invalid();
    }

    seen.add(receipt.number);

    return {
      number: receipt.number,
      amountMinor: receipt.amountMinor,
      recordedAt: receipt.recordedAt,
    };
  });

  return {
    number: value.number,
    state: value.state,
    issuedAt: value.issuedAt,
    totalMinor: value.totalMinor,
    paidMinor: value.paidMinor,
    balanceMinor: balance as number | null,
    receipts,
  };
}

function subtotal(items: PortalLine[]) {
  const result = items.reduce(
    (sum, item) =>
      sum + item.quantity * item.priceMinor,
    0,
  );

  if (!validMoney(result)) {
    return invalid();
  }

  return result;
}

export function canConfirmDelivery(
  order: OrderPortal,
): boolean {
  return order.revision !== null &&
    Boolean(order.delivery.trim()) &&
    [
      'confirmed',
      'awaiting_payment',
      'partially_paid',
      'paid',
    ].includes(order.stage);
}

export function awaitingPayment(
  order: OrderPortal,
): boolean {
  return order.stage !== 'cancelled' &&
    order.stage !== 'invoice_voided' &&
    order.invoice?.state === 'issued' &&
    order.invoice.balanceMinor !== null &&
    order.invoice.balanceMinor > 0;
}

export function parseOrderPortal(
  value: unknown,
  reference: string,
): OrderPortal {
  if (
    !isRecord(value) ||
    !ORDER_REFERENCE.test(reference) ||
    value.reference !== reference ||
    !validStage(value.stage) ||
    !(
      value.revision === null ||
      positiveInteger(value.revision)
    ) ||
    !validMoney(value.originalTotalMinor) ||
    !validMoney(value.totalMinor) ||
    typeof value.delivery !== 'string' ||
    value.delivery.length > 240 ||
    !Array.isArray(value.events) ||
    value.events.length > ORDER_STAGES.length
  ) {
    return invalid();
  }

  const originalItems = parsePortalLines(
    value.originalItems,
  );

  const items = parsePortalLines(value.items);

  if (
    subtotal(originalItems) !== value.originalTotalMinor ||
    subtotal(items) !== value.totalMinor
  ) {
    return invalid();
  }

  const originals = new Map(
    originalItems.map(item => [
      item.variantId,
      item,
    ]),
  );

  if (
    items.some(item =>
      !originals.has(item.variantId) ||
      item.quantity >
        originals.get(item.variantId)!.quantity,
    )
  ) {
    return invalid();
  }

  const invoice = parseInvoice(value.invoice);

  const events = value.events.map(event => {
    if (
      !isRecord(event) ||
      !validStage(event.stage) ||
      !validDate(event.at)
    ) {
      return invalid();
    }

    return {
      stage: event.stage,
      at: event.at,
    };
  });

  let deliveryResponse:
    OrderPortal['deliveryResponse'] = null;

  if (value.deliveryResponse !== null) {
    const response = value.deliveryResponse;

    if (
      !isRecord(response) ||
      (
        response.response !== 'confirmed' &&
        response.response !== 'needs_help'
      ) ||
      typeof response.needsAttention !== 'boolean' ||
      !validDate(response.updatedAt)
    ) {
      return invalid();
    }

    deliveryResponse = {
      response: response.response,
      needsAttention: response.needsAttention,
      updatedAt: response.updatedAt,
    };
  }

  const order: OrderPortal = {
    reference,
    stage: value.stage,
    revision: value.revision,
    originalItems,
    originalTotalMinor: value.originalTotalMinor,
    items,
    totalMinor: value.totalMinor,
    delivery: value.delivery,
    invoice,
    events,
    deliveryResponse,
    paymentInstructions: null,
  };

  if (awaitingPayment(order)) {
    order.paymentInstructions =
      parsePaymentInstructions(
        value.paymentInstructions,
        reference,
      );
  }

  return order;
}

export function orderChanges(order: OrderPortal) {
  const approved = new Map(
    order.items.map(item => [
      item.variantId,
      item,
    ]),
  );

  return order.originalItems.flatMap(original => {
    const current = approved.get(
      original.variantId,
    );

    const remaining = current?.quantity ?? 0;

    const removed = original.quantity - remaining;

    const priceChanged = Boolean(
      current &&
      current.priceMinor !== original.priceMinor,
    );

    if (removed === 0 && !priceChanged) {
      return [];
    }

    return [{
      name: original.name,
      variantId: original.variantId,
      requested: original.quantity,
      approved: remaining,
      removed,
      oldPriceMinor: original.priceMinor,
      newPriceMinor:
        current?.priceMinor ?? null,
      priceChanged,
    }];
  });
}

export function portalMoney(minor: number) {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
  }).format(minor / 100);
}

export function portalDate(value: string) {
  if (!validDate(value)) {
    return 'Date unavailable';
  }

  return new Intl.DateTimeFormat('en-NG', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Lagos',
  }).format(new Date(value));
}