import 'server-only';

import {
  getSupabaseConfig,
} from '@/src/lib/supabase/config';

import {
  normalizeWhatsAppNumber,
} from './bag';

export interface CheckoutWhatsAppContact {
  id: string;
  label: string;
  number: string;
  purpose: string;
}

interface ContactResponse {
  ok?: unknown;
  primaryId?: unknown;
  numbers?: unknown;
}

interface RawContact {
  id?: unknown;
  label?: unknown;
  number?: unknown;
  purpose?: unknown;
  isPrimary?: unknown;
}

type ContactRegistry = {
  primaryId: string | null;
  contacts: CheckoutWhatsAppContact[];
};

export class CheckoutContactUnavailableError extends Error {
  constructor() {
    super(
      'Golden Rose WhatsApp settings are temporarily unavailable.',
    );

    this.name =
      'CheckoutContactUnavailableError';
  }
}

function parseContact(
  value: unknown,
): CheckoutWhatsAppContact | null {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    return null;
  }

  const item = value as RawContact;

  if (typeof item.id !== 'string') {
    return null;
  }

  const number = normalizeWhatsAppNumber(
    typeof item.number === 'string'
      ? item.number
      : undefined,
  );

  if (
    !number ||
    (
      item.purpose !== 'orders' &&
      item.purpose !== 'support' &&
      item.purpose !== 'branch'
    )
  ) {
    return null;
  }

  return {
    id: item.id,
    label:
      typeof item.label === 'string' &&
      item.label.trim()
        ? item.label.trim()
        : 'Golden Rose Perfume',
    number,
    purpose: item.purpose,
  };
}

async function loadContacts():
  Promise<ContactRegistry> {

  try {
    const {
      url,
      publishableKey,
    } = getSupabaseConfig();

    const endpoint = new URL(
      'functions/v1/store-contacts',
      url.replace(/\/?$/, '/'),
    );

    const response = await fetch(endpoint, {
      method: 'GET',

      headers: {
        apikey: publishableKey,
        Accept: 'application/json',
      },

      cache: 'no-store',
      redirect: 'error',

      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      throw new CheckoutContactUnavailableError();
    }

    const payload: unknown =
      await response.json();

    if (
      !payload ||
      typeof payload !== 'object' ||
      Array.isArray(payload)
    ) {
      throw new CheckoutContactUnavailableError();
    }

    const data = payload as ContactResponse;

    if (
      data.ok !== true ||
      !Array.isArray(data.numbers)
    ) {
      throw new CheckoutContactUnavailableError();
    }

    const contacts = data.numbers
      .map(parseContact)
      .filter(
        (item): item is CheckoutWhatsAppContact =>
          item !== null,
      );

    if (
      data.numbers.length > 0 &&
      contacts.length === 0
    ) {
      throw new CheckoutContactUnavailableError();
    }

    return {
      primaryId:
        typeof data.primaryId === 'string'
          ? data.primaryId
          : null,

      contacts,
    };

  } catch {
    throw new CheckoutContactUnavailableError();
  }
}

/*
 * Orders always go to an active ordering contact.
 *
 * The designated primary ordering number is preferred.
 * Support and branch-only contacts are never selected
 * automatically for customer checkout.
 */

export async function getCheckoutWhatsAppContact():
  Promise<CheckoutWhatsAppContact | null> {

  const {
    contacts,
    primaryId,
  } = await loadContacts();

  const ordering = contacts.filter(
    contact => contact.purpose === 'orders',
  );

  return (
    ordering.find(
      contact => contact.id === primaryId,
    ) ??
    ordering[0] ??
    null
  );
}

/*
 * Dedicated support contact.
 *
 * Consumers may choose an explicit ordering-team
 * fallback if no support contact has been configured.
 */

export async function getSupportWhatsAppContact():
  Promise<CheckoutWhatsAppContact | null> {

  const {
    contacts,
    primaryId,
  } = await loadContacts();

  const support = contacts.filter(
    contact => contact.purpose === 'support',
  );

  return (
    support.find(
      contact => contact.id === primaryId,
    ) ??
    support[0] ??
    null
  );
}

export async function getActiveWhatsAppContacts():
  Promise<CheckoutWhatsAppContact[]> {

  const { contacts } =
    await loadContacts();

  return contacts;
}