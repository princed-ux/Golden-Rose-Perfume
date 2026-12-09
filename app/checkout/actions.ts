
'use server';

import { findCatalogProducts } from '@/src/lib/golden-rose/edge';
import { UUID } from '@/src/lib/golden-rose/contracts';
import { createClient } from '@/src/lib/supabase/server';

import {
  normalizeWhatsAppNumber,
  MAX_BAG_LINES,
  MAX_QUANTITY,
  parseBag,
  resolveBag,
  type BagItem,
} from '@/src/lib/customer/bag';

import {
  buildOrderRequestMessage,
  resolveOrderSiteOrigin,
} from '@/src/lib/customer/order-link';

import { validEmail } from '@/src/lib/customer/auth-policy';

import {
  getCheckoutWhatsAppContact,
} from '@/src/lib/customer/whatsapp-contacts';

const REFERENCE = /^GR-WA-[0-9]{7,18}$/;

type CheckoutResult =
  | {
      error: string;
      href?: never;
      reference?: never;
      totalMinor?: never;
    }
  | {
      href: string;
      reference: string;
      totalMinor: number;
      error?: never;
    };

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value.trim() : '';
}

/*
 * Validate the actual database response using the
 * shared UUID contract.
 *
 * The previous locally defined UUID expression
 * incorrectly required an additional four-digit group.
 */
function savedBagItem(value: unknown): value is BagItem {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const item = value as Partial<BagItem>;

  return (
    typeof item.variantId === 'string' &&
    UUID.test(item.variantId) &&
    typeof item.name === 'string' &&
    item.name.length > 0 &&
    typeof item.slug === 'string' &&
    Number.isSafeInteger(item.quantity) &&
    (item.quantity ?? 0) >= 1 &&
    (item.quantity ?? 0) <= MAX_QUANTITY &&
    Number.isSafeInteger(item.priceMinor) &&
    (item.priceMinor ?? -1) >= 0 &&
    (
      item.sizeMl === null ||
      (
        typeof item.sizeMl === 'number' &&
        Number.isFinite(item.sizeMl)
      )
    ) &&
    (
      item.sku === null ||
      typeof item.sku === 'string'
    )
  );
}

function orderHref(
  number: string,
  reference: string,
  origin: string,
) {
  const phone = normalizeWhatsAppNumber(number);

  if (!phone || !REFERENCE.test(reference)) {
    return null;
  }

  return (
    'https://wa.me/' +
    phone +
    '?text=' +
    encodeURIComponent(
      buildOrderRequestMessage(reference, origin),
    )
  );
}

/*
 * Preparing checkout saves an order enquiry.
 *
 * It does not charge the customer, confirm payment,
 * reserve inventory or mark WhatsApp as sent.
 *
 * The owner reviews the enquiry and confirms the
 * final invoice using the existing order workflow.
 */
export async function prepareCheckout(
  form: FormData,
): Promise<CheckoutResult> {
  const lines = parseBag(
    text(form, 'bag'),
    MAX_BAG_LINES + 1,
  );

  if (!lines.length) {
    return {
      error: 'Add a fragrance to your bag first.',
    };
  }

  if (lines.length > MAX_BAG_LINES) {
    return {
      error:
        'Reduce the number of fragrances in your bag before continuing.',
    };
  }

  /*
   * Preserve idempotency. The client retains this
   * identifier when retrying the same order request.
   */
  const requestKey = text(form, 'requestKey');

  if (!UUID.test(requestKey)) {
    return {
      error:
        'The order request could not be initialized. Please open checkout again.',
    };
  }

  const contact = {
    name: text(form, 'name'),
    phone: text(form, 'phone'),
    email: text(form, 'email'),
    delivery: text(form, 'delivery'),
  };

  const phoneDigits = contact.phone.replace(/\D/g, '');

  if (
    !contact.name ||
    contact.name.length > 120 ||
    !/^\+?[\d ()-]{7,30}$/.test(contact.phone) ||
    phoneDigits.length < 7 ||
    phoneDigits.length > 15 ||
    (contact.email && !validEmail(contact.email)) ||
    contact.delivery.length > 240
  ) {
    return {
      error:
        'Check your name, phone number, email and delivery details.',
    };
  }

  /*
   * Obtain the owner's configured WhatsApp contact.
   * Never substitute the customer's phone number.
   */
  let destination;

  try {
    destination = await getCheckoutWhatsAppContact();
  } catch {
    return {
      error:
        'Golden Rose WhatsApp checkout is temporarily unavailable. Please try again.',
    };
  }

  if (
    !destination ||
    !normalizeWhatsAppNumber(destination.number)
  ) {
    return {
      error:
        'The store has not configured an active WhatsApp checkout contact.',
    };
  }

  /*
   * Fetch current prices and inventory from the
   * server-side catalogue, never from submitted prices.
   */
  let resolved: ReturnType<typeof resolveBag>;

  try {
    const products = await findCatalogProducts(
      lines.map(line => line.variantId),
      true,
    );

    resolved = resolveBag(lines, products);

    const variants = new Map(
      products.flatMap(product =>
        product.variants.map(
          variant => [variant.id, variant] as const,
        ),
      ),
    );

    if (resolved.unavailable.length) {
      return {
        error:
          'An item is no longer available. Review your shopping bag before continuing.',
      };
    }

    for (const line of lines) {
      const variant = variants.get(line.variantId);

      const available = (
        variant as (
          typeof variant & {
            availableQuantity?: unknown;
          }
        )
      )?.availableQuantity;

      if (
        typeof available !== 'number' ||
        !Number.isSafeInteger(available) ||
        available < 0
      ) {
        return {
          error:
            'Current inventory could not be confirmed. Your shopping bag is saved.',
        };
      }

      if (line.quantity > available) {
        const product = resolved.items.find(
          item => item.variantId === line.variantId,
        );

        return {
          error:
            `${product?.name ?? 'A selected fragrance'}: ` +
            `only ${available} currently available. ` +
            'Reduce the requested quantity before continuing.',
        };
      }
    }
  } catch {
    return {
      error:
        'Current prices and availability could not be checked. Please retry.',
    };
  }

  if (resolved.totalMinor === null) {
    return {
      error:
        'The estimated total could not be calculated. Reduce the bag quantity.',
    };
  }

  let origin: string;

  try {
    origin = resolveOrderSiteOrigin(
      process.env.NEXT_PUBLIC_SITE_URL ||
      'https://goldenroseperfume.com.ng',
    );
  } catch {
    return {
      error:
        'The Golden Rose order-link address is not configured correctly.',
    };
  }

  /*
   * Save the order using the existing database RPC.
   *
   * Database inventory validation remains necessary
   * because stock can change after the catalogue read.
   */
  try {
    const client = await createClient();

    const { data, error } = await client.rpc(
      'gr_whatsapp_enquiry_create',
      {
        p_payload: {
          ...contact,
          requestKey,
          items: lines,
        },
      },
    );

    if (error) {
      switch (error.code) {
        case 'PGRST202':
        case '42883':
          return {
            error:
              'Order services are temporarily unavailable. Please contact Golden Rose.',
          };

        case '23514':
          return {
            error:
              'Available stock has changed. Review the quantities in your bag before continuing.',
          };

        case '28000':
          return {
            error:
              'Your account session has expired. Sign in again before preparing your order.',
          };

        case 'P0001':
          return {
            error:
              'This contact has reached the enquiry limit. Please contact the store directly.',
          };

        case '23505':
          return {
            error:
              'This order reference has already been used. Check your existing orders before trying again.',
          };

        case '22023':
          return {
            error:
              'Your selection or contact details changed. Review the bag and retry.',
          };

        default:
          console.error(
            '[Golden Rose checkout] enquiry rejected',
            { code: error.code ?? 'unknown' },
          );

          return {
            error:
              'Your enquiry could not be recorded. Nothing has been charged. Please retry.',
          };
      }
    }

    const saved = data as {
      reference?: unknown;
      totalMinor?: unknown;
      status?: unknown;
      items?: unknown;
    } | null;

    /*
     * Do not open WhatsApp unless the database
     * confirms a valid saved order.
     */
    if (
      !saved ||
      typeof saved.reference !== 'string' ||
      !REFERENCE.test(saved.reference) ||
      saved.status !== 'prepared' ||
      typeof saved.totalMinor !== 'number' ||
      !Number.isSafeInteger(saved.totalMinor) ||
      saved.totalMinor < 0 ||
      !Array.isArray(saved.items) ||
      saved.items.length !== lines.length ||
      !saved.items.every(savedBagItem)
    ) {
      return {
        error:
          'The enquiry response could not be verified. Check My Orders before trying again.',
      };
    }

    const requested = new Map(
      lines.map(line => [
        line.variantId,
        line.quantity,
      ]),
    );

    const seen = new Set<string>();
    let total = 0;

    for (const item of saved.items) {
      if (
        seen.has(item.variantId) ||
        requested.get(item.variantId) !== item.quantity
      ) {
        return {
          error:
            'The saved order differs from your bag. Check My Orders before retrying.',
        };
      }

      seen.add(item.variantId);
      total += item.priceMinor * item.quantity;
    }

    if (
      !Number.isSafeInteger(total) ||
      total !== saved.totalMinor
    ) {
      return {
        error:
          'The saved order total could not be verified.',
      };
    }

    const href = orderHref(
      destination.number,
      saved.reference,
      origin,
    );

    if (!href) {
      return {
        error:
          `Order ${saved.reference} was saved, but its WhatsApp link could not be generated.`,
      };
    }

    return {
      href,
      reference: saved.reference,
      totalMinor: saved.totalMinor,
    };

  } catch (error) {
    console.error(
      '[Golden Rose checkout] service failure',
      {
        type:
          error instanceof Error
            ? error.name
            : 'unknown',
      },
    );

    return {
      error:
        'Could not reach order enquiries. No payment was made. Your shopping bag is saved.',
    };
  }
}
