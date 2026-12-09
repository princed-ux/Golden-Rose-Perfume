
'use server';

import {
  findCatalogProducts,
} from '@/src/lib/golden-rose/edge';

import {
  UUID,
} from '@/src/lib/golden-rose/contracts';

import {
  createClient,
} from '@/src/lib/supabase/server';

import {
  normalizeWhatsAppNumber,
  MAX_BAG_LINES,
  parseBag,
  resolveBag,
  type BagItem,
} from '@/src/lib/customer/bag';

import {
  buildOrderRequestMessage,
  resolveOrderSiteOrigin,
} from '@/src/lib/customer/order-link';

import {
  validEmail,
} from '@/src/lib/customer/auth-policy';

import {
  getCheckoutWhatsAppContact,
} from '@/src/lib/customer/whatsapp-contacts';

/* =========================================================
   GOLDEN ROSE PERFUME
   WHATSAPP CHECKOUT

   Use the existing shared UUID validator.

   Preserve order idempotency, server-side pricing,
   publication checks and enquiry verification.

   Stock is independently enforced inside Supabase.
========================================================= */

const REFERENCE =
  /^GR-WA-[0-9]{7,18}$/;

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

/* =========================================================
   READ SAFE FORM VALUES
========================================================= */

function text(
  form: FormData,
  key: string,
): string {
  const value =
    form.get(key);

  return typeof value === 'string'
    ? value.trim()
    : '';
}

/* =========================================================
   VALIDATE DATABASE-SAVED ORDER ITEMS
========================================================= */

function savedBagItem(
  value: unknown,
): value is BagItem {
  if (
    !value ||
    typeof value !== 'object'
  ) {
    return false;
  }

  const item =
    value as Partial<BagItem>;

  return (
    typeof item.variantId === 'string' &&

    UUID.test(item.variantId) &&

    typeof item.name === 'string' &&

    item.name.length > 0 &&

    typeof item.slug === 'string' &&

    Number.isSafeInteger(
      item.quantity,
    ) &&

    (item.quantity ?? 0) >= 1 &&

    (item.quantity ?? 0) <= 20 &&

    Number.isSafeInteger(
      item.priceMinor,
    ) &&

    (item.priceMinor ?? -1) >= 0 &&

    (
      item.sizeMl === null ||

      (
        typeof item.sizeMl === 'number' &&

        Number.isFinite(
          item.sizeMl,
        )
      )
    ) &&

    (
      item.sku === null ||

      typeof item.sku === 'string'
    )
  );
}

/* =========================================================
   GENERATE THE WHATSAPP MANAGEMENT LINK
========================================================= */

function orderHref(
  number: string,

  reference: string,

  origin: string,
) {
  const phone =
    normalizeWhatsAppNumber(
      number,
    );

  if (
    !phone ||
    !REFERENCE.test(reference)
  ) {
    return null;
  }

  return (
    'https://wa.me/' +

    phone +

    '?text=' +

    encodeURIComponent(

      buildOrderRequestMessage(
        reference,
        origin,
      ),

    )
  );
}

/* =========================================================
   PREPARE CUSTOMER ORDER ENQUIRY

   This action:

   1. Validates the shopping bag.
   2. Validates the existing request identifier.
   3. Validates customer contact information.
   4. Retrieves the configured WhatsApp contact.
   5. Retrieves current product prices.
   6. Saves the order using the existing database RPC.
   7. Verifies the saved database response.
   8. Returns the management link.

   This does not charge the customer or deduct stock.
========================================================= */

export async function prepareCheckout(
  form: FormData,
): Promise<CheckoutResult> {

  /* =====================================================
     SHOPPING BAG VALIDATION
  ===================================================== */

  const lines =
    parseBag(

      text(form, 'bag'),

      MAX_BAG_LINES + 1,

    );

  if (!lines.length) {
    return {
      error:
        'Add a fragrance to your bag first.',
    };
  }

  if (
    lines.length > MAX_BAG_LINES
  ) {
    return {
      error:
        'Reduce the number of fragrances in your bag before continuing.',
    };
  }

  /* =====================================================
     ORDER REQUEST IDENTIFIER

     FIX: Standard UUIDs have the correct five-group
     structure. Reuse the existing shared validator.

     Never generate a replacement identifier on every
     server retry. That would weaken idempotency.
  ===================================================== */

  const requestKey =
    text(form, 'requestKey');

  if (
    !UUID.test(requestKey)
  ) {
    return {
      error:
        'The order request could not be initialized. Reload checkout and try again.',
    };
  }

  /* =====================================================
     CUSTOMER CONTACT INFORMATION
  ===================================================== */

  const contact = {

    name:
      text(form, 'name'),

    phone:
      text(form, 'phone'),

    email:
      text(form, 'email'),

    delivery:
      text(form, 'delivery'),

  };

  const phoneDigits =
    contact.phone.replace(
      /\D/g,
      '',
    );

  if (

    !contact.name ||

    contact.name.length > 120 ||

    !/^\+?[\d ()-]{7,30}$/
      .test(contact.phone) ||

    phoneDigits.length < 7 ||

    phoneDigits.length > 15 ||

    (
      contact.email &&

      !validEmail(
        contact.email,
      )
    ) ||

    contact.delivery.length > 240

  ) {
    return {
      error:
        'Check your name, phone number, email and delivery details.',
    };
  }

  /* =====================================================
     STORE WHATSAPP CONTACT
  ===================================================== */

  let destination;

  try {

    destination =
      await getCheckoutWhatsAppContact();

  } catch {

    return {
      error:
        'Golden Rose WhatsApp checkout is temporarily unavailable. Please try again.',
    };

  }

  if (

    !destination ||

    !normalizeWhatsAppNumber(
      destination.number,
    )

  ) {

    return {
      error:
        'The store has not configured an active WhatsApp checkout contact.',
    };

  }

  /* =====================================================
     CURRENT CATALOGUE PRICES
  ===================================================== */

  let resolved:
    ReturnType<typeof resolveBag>;

  try {

    const products =
      await findCatalogProducts(

        lines.map(
          line => line.variantId,
        ),

        true,

      );

    resolved =
      resolveBag(
        lines,
        products,
      );

  } catch {

    return {
      error:
        'Current prices could not be checked. Please retry.',
    };

  }

  if (
    resolved.unavailable.length
  ) {

    return {
      error:
        'An item is no longer available. Review your shopping bag before continuing.',
    };

  }

  if (
    resolved.totalMinor === null
  ) {

    return {
      error:
        'The estimated total could not be calculated. Reduce the bag quantity.',
    };

  }

  /* =====================================================
     OFFICIAL WEBSITE ADDRESS
  ===================================================== */

  let origin: string;

  try {

    origin =
      resolveOrderSiteOrigin(

        process.env.NEXT_PUBLIC_SITE_URL ||

        'https://goldenroseperfume.com.ng',

      );

  } catch {

    return {
      error:
        'The Golden Rose order-link address is not configured correctly.',
    };

  }

  /* =====================================================
     AUTHORITATIVE DATABASE ORDER CREATION
  ===================================================== */

  try {

    const client =
      await createClient();

    const {
      data,
      error,
    } =
      await client.rpc(

        'gr_whatsapp_enquiry_create',

        {

          p_payload: {

            ...contact,

            requestKey,

            items: lines,

          },

        },

      );

    /* ===================================================
       SAFE DATABASE ERROR HANDLING
    =================================================== */

    if (error) {

      if (

        [
          'PGRST202',
          '42883',
        ].includes(
          error.code ?? '',
        )

      ) {

        return {
          error:
            'Order services are temporarily unavailable. Please contact Golden Rose.',
        };

      }

      /* STOCK LIMIT VIOLATION */

      if (
        error.code === '23514'
      ) {

        return {
          error:
            'Some fragrances no longer have enough stock for your requested quantity. Return to your bag, reduce the quantity and try again.',
        };

      }

      /* REAL AUTHENTICATION EXPIRATION */

      if (
        error.code === '28000'
      ) {

        return {
          error:
            'Your account session has expired. Sign in again before preparing your order.',
        };

      }

      /* EXISTING CONTACT RATE LIMIT */

      if (
        error.code === 'P0001'
      ) {

        return {
          error:
            'This contact has reached the enquiry limit. Please contact the store directly.',
        };

      }

      /* IDEMPOTENCY CONFLICT */

      if (
        error.code === '23505'
      ) {

        return {
          error:
            'This order reference has already been used. Check your existing orders before starting a new request.',
        };

      }

      /* INVALID OR CHANGED PRODUCT DETAILS */

      if (
        error.code === '22023'
      ) {

        return {
          error:
            'Your selection or contact details changed. Review the bag and retry.',
        };

      }

      console.error(
        '[Golden Rose checkout] enquiry creation failed',
        {
          code:
            error.code ?? 'unknown',
        },
      );

      return {
        error:
          'Your enquiry could not be recorded. Nothing has been charged. Please retry.',
      };

    }

    /* ===================================================
       VALIDATE THE SAVED ORDER RESPONSE
    =================================================== */

    const saved =
      data as {

        reference?: unknown;

        totalMinor?: unknown;

        status?: unknown;

        items?: unknown;

      } | null;

    if (

      !saved ||

      typeof saved.reference !== 'string' ||

      !REFERENCE.test(
        saved.reference,
      ) ||

      saved.status !== 'prepared' ||

      !Number.isSafeInteger(
        saved.totalMinor,
      ) ||

      typeof saved.totalMinor !== 'number' ||

      saved.totalMinor < 0 ||

      !Array.isArray(
        saved.items,
      ) ||

      saved.items.length !== lines.length ||

      !saved.items.every(
        savedBagItem,
      )

    ) {

      return {
        error:
          'The enquiry response could not be verified. Check My Orders before trying again.',
      };

    }

    /* ===================================================
       VERIFY EACH SAVED VARIANT AND QUANTITY
    =================================================== */

    const requested =
      new Map(

        lines.map(
          line => [
            line.variantId,
            line.quantity,
          ],
        ),

      );

    const seen =
      new Set<string>();

    let total = 0;

    for (
      const item of saved.items
    ) {

      if (

        seen.has(
          item.variantId,
        ) ||

        requested.get(
          item.variantId,
        ) !== item.quantity

      ) {

        return {
          error:
            'The saved order differs from your bag. Check My Orders before retrying.',
        };

      }

      seen.add(
        item.variantId,
      );

      total +=

        item.priceMinor *

        item.quantity;

    }

    /* ===================================================
       VERIFY EXACT SAVED TOTAL
    =================================================== */

    if (

      !Number.isSafeInteger(total) ||

      total !== saved.totalMinor

    ) {

      return {
        error:
          'The saved total could not be verified.',
      };

    }

    /* ===================================================
       GENERATE FINAL WHATSAPP ORDER LINK
    =================================================== */

    const href =
      orderHref(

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

    /* ===================================================
       SUCCESSFUL ORDER ENQUIRY
    =================================================== */

    return {

      href,

      reference:
        saved.reference,

      totalMinor:
        saved.totalMinor,

    };

  } catch (error) {

    console.error(

      '[Golden Rose checkout] service exception',

      {

        type:
          error instanceof Error
            ? error.name
            : 'unknown',

      },

    );

    return {
      error:
        'Could not reach order enquiries. No payment was made. Check your connection and retry.',
    };

  }

}
