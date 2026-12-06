import { useQuery } from '@tanstack/react-query';
import { getCustomerClient } from './customer-auth';

const ENDPOINT =
  'https://eixbmsethgrtezhdmgsh.supabase.co';

const UUID =
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export const MAX_SAVED_ADDRESSES = 8;
export const MAX_ADDRESS_LENGTH = 240;
export const MAX_ADDRESS_LABEL = 40;

export type DeliveryAddress = {
  id: string;
  label: string;
  details: string;
};

export type DeliveryProfile = {
  phone: string;
  addresses: DeliveryAddress[];
  defaultAddressId: string | null;
  revision: number;
};

export class DeliveryConflictError extends Error {
  constructor() {
    super(
      'Your delivery details were changed elsewhere. Reload your saved information before editing again.',
    );

    this.name = 'DeliveryConflictError';
  }
}

/* =====================================================
   GOLDEN ROSE — CUSTOMER DELIVERY SERVICE
===================================================== */

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value)
  );
}

export function cleanDeliveryText(value: string) {
  return value.replace(/\s+/g, ' ').trim();
}

export function validDeliveryPhone(value: string) {
  const phone = value.trim();

  if (!phone) return true;

  const digits = phone.replace(/\D/g, '');

  return (
    phone.length <= 30 &&
    /^\+?[0-9 ()-]{7,30}$/.test(phone) &&
    digits.length >= 7 &&
    digits.length <= 15
  );
}

export function normalizeAddress(
  address: DeliveryAddress,
): DeliveryAddress {
  const label = cleanDeliveryText(address.label);
  const details = cleanDeliveryText(address.details);

  if (!UUID.test(address.id)) {
    throw new Error('Invalid delivery address reference.');
  }

  if (!label || label.length > MAX_ADDRESS_LABEL) {
    throw new Error('Enter a valid address label.');
  }

  if (!details || details.length > MAX_ADDRESS_LENGTH) {
    throw new Error(
      `Enter delivery information within ${MAX_ADDRESS_LENGTH} characters.`,
    );
  }

  return {
    id: address.id.toLowerCase(),
    label,
    details,
  };
}

function validateProfile(
  value: unknown,
): DeliveryProfile {
  if (
    !isRecord(value) ||
    typeof value.phone !== 'string' ||
    !validDeliveryPhone(value.phone) ||
    !Array.isArray(value.addresses) ||
    value.addresses.length > MAX_SAVED_ADDRESSES ||
    typeof value.revision !== 'number' ||
    !Number.isInteger(value.revision) ||
    value.revision < 0
  ) {
    throw new Error(
      'The store returned invalid delivery information.',
    );
  }

  const addresses = value.addresses.map(
    (address: unknown) => {
      if (
        !isRecord(address) ||
        typeof address.id !== 'string' ||
        typeof address.label !== 'string' ||
        typeof address.details !== 'string'
      ) {
        throw new Error('Invalid saved delivery address.');
      }

      return normalizeAddress({
        id: address.id,
        label: address.label,
        details: address.details,
      });
    },
  );

  const ids = new Set(
    addresses.map(address => address.id),
  );

  if (ids.size !== addresses.length) {
    throw new Error(
      'Repeated delivery address references.',
    );
  }

  const defaultAddressId =
    typeof value.defaultAddressId === 'string'
      ? value.defaultAddressId.toLowerCase()
      : null;

  if (
    value.defaultAddressId !== null &&
    typeof value.defaultAddressId !== 'string'
  ) {
    throw new Error(
      'Invalid preferred delivery address.',
    );
  }

  if (
    addresses.length > 0
      ? !defaultAddressId || !ids.has(defaultAddressId)
      : defaultAddressId !== null
  ) {
    throw new Error(
      'Invalid preferred delivery address.',
    );
  }

  return {
    phone: value.phone.trim(),
    addresses,
    defaultAddressId,
    revision: value.revision,
  };
}

export function preferredDeliveryAddress(
  profile: DeliveryProfile | null | undefined,
) {
  if (!profile) return null;

  return (
    profile.addresses.find(
      address =>
        address.id === profile.defaultAddressId,
    ) ?? null
  );
}

/* =====================================================
   VERIFY CUSTOMER SESSION
===================================================== */

async function sessionForCustomer(viewer: string) {
  const client = getCustomerClient();

  const { data, error } =
    await client.auth.getSession();

  const session = data.session;

  if (
    error ||
    !session ||
    session.user.id !== viewer ||
    session.user.is_anonymous
  ) {
    throw new Error(
      'Your account changed. Please sign in again.',
    );
  }

  return session;
}

/* =====================================================
   PRIVATE DELIVERY API
===================================================== */

async function deliveryRequest(
  viewer: string,
  action: 'get' | 'save',
  input: DeliveryProfile | Record<string, never> = {},
  signal?: AbortSignal,
): Promise<DeliveryProfile> {
  const url =
    process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();

  const key =
    process.env
      .EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
      ?.trim();

  if (
    url !== ENDPOINT ||
    !key?.startsWith('sb_publishable_')
  ) {
    throw new Error(
      'The delivery service is not configured.',
    );
  }

  const session =
    await sessionForCustomer(viewer);

  const controller = new AbortController();

  const abort = () => controller.abort();

  if (signal?.aborted) {
    abort();
  } else {
    signal?.addEventListener(
      'abort',
      abort,
      { once: true },
    );
  }

  const timeout = setTimeout(abort, 15_000);

  try {
    const response = await fetch(
      `${ENDPOINT}/rest/v1/rpc/gr_customer_delivery`,
      {
        method: 'POST',
        signal: controller.signal,

        headers: {
          apikey: key,
          Authorization:
            `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },

        body: JSON.stringify({
          p_action: action,
          p_input: input,
        }),
      },
    );

    const result: unknown =
      await response.json().catch(() => null);

    if (!response.ok) {
      if (
        isRecord(result) &&
        result.code === '40001'
      ) {
        throw new DeliveryConflictError();
      }

      if (
        response.status === 401 ||
        response.status === 403 ||
        (
          isRecord(result) &&
          result.code === '42501'
        )
      ) {
        throw new Error(
          'Sign in with a verified customer account to manage delivery details.',
        );
      }

      if (
        isRecord(result) &&
        result.code === '22023'
      ) {
        throw new Error(
          'Please check your phone number and saved addresses.',
        );
      }

      throw new Error(
        'Delivery details are temporarily unavailable.',
      );
    }

    // Do not return another account's information if
    // the customer switched accounts during the request.
    await sessionForCustomer(viewer);

    return validateProfile(result);
  } catch (issue) {
    if (controller.signal.aborted) {
      throw new Error(
        'The delivery request was cancelled or timed out.',
      );
    }

    throw issue;
  } finally {
    clearTimeout(timeout);

    signal?.removeEventListener(
      'abort',
      abort,
    );
  }
}

/* =====================================================
   READ AND SAVE CUSTOMER DELIVERY INFORMATION
===================================================== */

export function loadCustomerDelivery(
  viewer: string,
  signal?: AbortSignal,
) {
  return deliveryRequest(
    viewer,
    'get',
    {},
    signal,
  );
}

export function saveCustomerDelivery(
  viewer: string,
  profile: DeliveryProfile,
  signal?: AbortSignal,
) {
  const normalized = validateProfile(profile);

  return deliveryRequest(
    viewer,
    'save',
    normalized,
    signal,
  );
}

/* =====================================================
   ACCOUNT-SCOPED DELIVERY CACHE
===================================================== */

export const customerDeliveryKey = (
  viewer: string | null,
) => [
  'customer-delivery-profile',
  viewer ?? 'guest',
] as const;

export function useCustomerDelivery(
  viewer: string | null,
  ready = true,
) {
  return useQuery({
    queryKey: customerDeliveryKey(viewer),

    enabled: ready && viewer !== null,

    staleTime: 15_000,

    // Avoid retaining inactive private address caches.
    gcTime: 0,

    retry: 1,

    queryFn: ({ signal }) => {
      if (!viewer) {
        throw new Error('Customer sign-in is required.');
      }

      return loadCustomerDelivery(
        viewer,
        signal,
      );
    },
  });
}