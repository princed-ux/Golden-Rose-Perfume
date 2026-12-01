import { createClient } from '@supabase/supabase-js';
import { revalidatePath } from 'next/cache';

import {
  employeeAdminClient,
  employeeEmailConfirmation,
  employeePublicAuthClient,
} from '@/src/lib/golden-rose/employee-admin';

import {
  verifyStaffToken,
} from '@/src/lib/golden-rose/staff';

import {
  callEdge,
} from '@/src/lib/golden-rose/edge';

import {
  getSupabaseConfig,
} from '@/src/lib/supabase/config';

import {
  validEmail,
  newPasswordError,
  resolveAuthOrigin,
} from '@/src/lib/customer/auth-policy';

import {
  normalizeWhatsAppNumber,
} from '@/src/lib/customer/bag';

import {
  isEmployeeRole,
} from '@/src/lib/golden-rose/employees';

import {
  UUID,
} from '@/src/lib/golden-rose/contracts';

export const runtime = 'nodejs';

type Payload = Record<string, unknown>;

type AdminClient = NonNullable<
  ReturnType<typeof employeeAdminClient>
>;

/* =========================================================
   DESKTOP ORIGINS AND RESPONSE SECURITY
   ========================================================= */

const allowedOrigins = new Set([
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
]);

if (
  process.env.NODE_ENV !== 'production' ||
  process.env.GR_ALLOW_DESKTOP_DEV_ORIGIN === 'true'
) {
  allowedOrigins.add('http://127.0.0.1:1420');
  allowedOrigins.add('http://localhost:1420');
}

function reply(
  request: Request,
  data: object,
  status = 200,
) {
  const origin = request.headers.get('origin');

  return Response.json(data, {
    status,

    headers: {
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      Vary: 'Origin',

      ...(origin && allowedOrigins.has(origin)
        ? {
            'Access-Control-Allow-Origin': origin,

            'Access-Control-Allow-Methods':
              'POST, OPTIONS',

            'Access-Control-Allow-Headers':
              'authorization, content-type',
          }
        : {}),
    },
  });
}

export function OPTIONS(request: Request) {
  const origin = request.headers.get('origin');

  return reply(
    request,
    {},
    origin && allowedOrigins.has(origin)
      ? 200
      : 403,
  );
}

class RequestError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

function object(value: unknown): value is Payload {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value)
  );
}

function field(payload: Payload, key: string) {
  const value = payload[key];

  return typeof value === 'string'
    ? value.trim()
    : '';
}

function bounded(
  payload: Payload,
  key: string,
  max: number,
  min = 0,
) {
  const value = field(payload, key);

  if (value.length < min || value.length > max) {
    throw new RequestError(
      `Check the ${key.replaceAll('_', ' ')} field.`,
    );
  }

  return value;
}

function identifier(payload: Payload, key = 'id') {
  const value = field(payload, key);

  if (!UUID.test(value)) {
    throw new RequestError(
      'Select a valid record.',
    );
  }

  return value;
}

function booleanField(
  payload: Payload,
  key: string,
) {
  if (typeof payload[key] !== 'boolean') {
    throw new RequestError(
      'Invalid settings selection.',
    );
  }

  return payload[key];
}

function check(
  error: { code?: string } | null,
  fallback = 'The operation could not be confirmed. Refresh the saved records.',
) {
  if (!error) return;

  if (error.code === '23505') {
    throw new RequestError(
      'A matching record already exists.',
      409,
    );
  }

  if (
    error.code === '42501' ||
    error.code === 'GR403'
  ) {
    throw new RequestError(
      'This operation is not authorized.',
      403,
    );
  }

  if (error.code === '22023') {
    throw new RequestError(
      'Check the supplied information.',
      422,
    );
  }

  throw new RequestError(fallback, 503);
}

function refreshWorkspace() {
  /*
   * Cache invalidation must not convert a confirmed
   * database write into an apparent failed mutation.
   */
  try {
    revalidatePath('/workspace/settings');
    revalidatePath('/workspace/staff');
    revalidatePath('/workspace/permissions');
    revalidatePath('/workspace/inventory');
    revalidatePath('/workspace/pos');
    revalidatePath('/');
    revalidatePath('/contact');
    revalidatePath('/about');
    revalidatePath('/checkout');
  } catch {
    console.error(
      '[Golden Rose desktop administration] Cache refresh failed.',
    );
  }
}

/* =========================================================
   SETTINGS DATA
   ========================================================= */

const profileFields = [
  'name',
  'phone',
  'email',
  'address',
  'description',
  'storefront_message',
  'delivery_note',
  'returns_note',
  'show_public_phone',
  'show_public_email',
  'bank_name',
  'bank_account_name',
  'bank_account_number',
  'updated_at',
].join(',');

async function loadSettings(
  db: AdminClient,
  ownerId: string,
) {
  const [
    profile,
    locations,
    contacts,
    socials,
  ] = await Promise.all([
    db
      .from('gr_business_profile')
      .select(profileFields)
      .eq('id', 1)
      .single(),

    db.rpc('gr_business_locations', {
      p_public: false,
    }),

    db.rpc('gr_owner_whatsapp_contacts', {
      p_actor_id: ownerId,
    }),

    db
      .from('gr_business_social_links')
      .select('id,platform,label,url,is_active')
      .order('created_at', {
        ascending: true,
      }),
  ]);

  check(profile.error);
  check(locations.error);
  check(contacts.error);
  check(socials.error);

  if (
    !profile.data ||
    !Array.isArray(locations.data) ||
    !Array.isArray(contacts.data?.numbers) ||
    !Array.isArray(socials.data)
  ) {
    throw new RequestError(
      'The settings service returned incomplete information.',
      503,
    );
  }

  return {
    profile: profile.data,
    locations: locations.data,
    contacts: contacts.data.numbers,
    socials: socials.data,
  };
}

/* =========================================================
   OPTIMISTIC PROFILE UPDATES

   Protect against another owner or browser session
   changing the same settings while an editor is open.
   ========================================================= */

async function updateProfile(
  db: AdminClient,
  ownerId: string,
  payload: Payload,
  action: string,
) {
  const expected = field(payload, 'updatedAt');

  if (
    !expected ||
    !Number.isFinite(Date.parse(expected))
  ) {
    throw new RequestError(
      'Refresh business settings before editing.',
      409,
    );
  }

  const changes: Payload = {};

  if (action === 'profile.save') {
    const email = bounded(payload, 'email', 254);

    if (email && !validEmail(email)) {
      throw new RequestError(
        'Enter a valid business email address.',
      );
    }

    Object.assign(changes, {
      name: bounded(payload, 'name', 120, 2),
      phone: bounded(payload, 'phone', 32),
      email,
      address: bounded(payload, 'address', 300),
      description: bounded(payload, 'description', 500),
    });

  } else if (action === 'storefront.save') {
    Object.assign(changes, {
      storefront_message:
        bounded(payload, 'storefront_message', 180),

      delivery_note:
        bounded(payload, 'delivery_note', 500),

      returns_note:
        bounded(payload, 'returns_note', 500),

      show_public_phone:
        booleanField(payload, 'show_public_phone'),

      show_public_email:
        booleanField(payload, 'show_public_email'),
    });

  } else if (action === 'bank.save') {
    const bankName =
      bounded(payload, 'bank_name', 100);

    const accountName =
      bounded(payload, 'bank_account_name', 150);

    const accountNumber =
      field(payload, 'bank_account_number');

    const clear =
      !bankName &&
      !accountName &&
      !accountNumber;

    if (
      !clear &&
      (
        bankName.length < 2 ||
        accountName.length < 2 ||
        !/^\d{10}$/.test(accountNumber)
      )
    ) {
      throw new RequestError(
        'Enter the bank name, account name and a valid ten-digit account number.',
      );
    }

    Object.assign(changes, {
      bank_name: bankName,
      bank_account_name: accountName,
      bank_account_number: accountNumber,
    });

  } else {
    throw new RequestError(
      'Unsupported profile operation.',
    );
  }

  const { data, error } = await db
    .from('gr_business_profile')
    .update({
      ...changes,
      updated_by: ownerId,
      updated_at: new Date().toISOString(),
    })
    .eq('id', 1)
    .eq('updated_at', expected)
    .select('id')
    .maybeSingle();

  check(error);

  if (!data) {
    throw new RequestError(
      'Business settings changed in another session. Reload before saving.',
      409,
    );
  }
}

/* =========================================================
   BRANCH AND LOCATION SETTINGS
   ========================================================= */

async function saveLocation(
  db: AdminClient,
  ownerId: string,
  payload: Payload,
) {
  const id = identifier(payload);

  const address =
    bounded(payload, 'address', 300);

  const city =
    bounded(payload, 'city', 100);

  const stateRegion =
    bounded(payload, 'state_region', 100);

  const country =
    bounded(payload, 'country', 100, 2);

  const phone =
    bounded(payload, 'phone', 32);

  const hours =
    bounded(payload, 'hours', 160);

  const isPublic =
    booleanField(payload, 'is_public');

  const locations = await db.rpc(
    'gr_business_locations',
    { p_public: false },
  );

  check(locations.error);

  const existing = Array.isArray(locations.data)
    ? locations.data.find(
        (item: Payload) => item.id === id,
      )
    : null;

  if (!existing) {
    throw new RequestError(
      'The location could not be found.',
      404,
    );
  }

  if (
    isPublic &&
    (
      existing.active !== true ||
      existing.type !== 'store' ||
      address.length < 4 ||
      city.length < 2
    )
  ) {
    throw new RequestError(
      'Only active retail stores with an address and city can be published.',
    );
  }

  const { error } = await db
    .from('gr_location_publication')
    .upsert(
      {
        location_id: id,
        address,
        city,
        state_region: stateRegion,
        country,
        phone,
        hours,
        is_public: isPublic,
        updated_by: ownerId,
        updated_at: new Date().toISOString(),
      },
      {
        onConflict: 'location_id',
      },
    );

  check(error);
}

async function createBusinessLocation(
  token: string,
  payload: Payload,
) {
  const name =
    bounded(payload, 'name', 150, 2);

  const code = field(payload, 'code');

  const type = field(payload, 'type');

  if (
    !/^[A-Za-z0-9_-]{2,32}$/.test(code) ||
    !['store', 'stockroom', 'warehouse'].includes(type)
  ) {
    throw new RequestError(
      'Choose a valid location code and location type.',
    );
  }

  await callEdge('inventory-admin', {
    token,
    body: {
      action: 'location.create',
      name,
      code,
      type,
    },
  });
}

/* =========================================================
   WHATSAPP CONTACTS
   ========================================================= */

async function saveWhatsApp(
  db: AdminClient,
  ownerId: string,
  payload: Payload,
) {
  const operation = field(payload, 'operation');

  if (
    ![
      'create',
      'edit',
      'set_primary',
      'enable',
      'disable',
    ].includes(operation)
  ) {
    throw new RequestError(
      'Unknown WhatsApp operation.',
    );
  }

  const id =
    operation === 'create'
      ? null
      : identifier(payload);

  const editing =
    operation === 'create' ||
    operation === 'edit';

  let label: string | null = null;
  let number: string | null = null;
  let purpose: string | null = null;

  if (editing) {
    label = bounded(payload, 'label', 80, 2);

    number = normalizeWhatsAppNumber(
      field(payload, 'number'),
    ) || null;

    purpose = field(payload, 'purpose');

    if (
      !number ||
      !['orders', 'support', 'branch'].includes(purpose)
    ) {
      throw new RequestError(
        'Enter a valid international WhatsApp number and purpose.',
      );
    }
  }

  const { error } = await db.rpc(
    'gr_owner_manage_whatsapp',
    {
      p_actor_id: ownerId,
      p_action: operation,
      p_id: id,
      p_label: label,
      p_phone_digits: number,
      p_purpose: purpose,
    },
  );

  check(error);
}

/* =========================================================
   SOCIAL MEDIA LINKS
   ========================================================= */

const socialPlatforms = [
  'instagram',
  'facebook',
  'tiktok',
  'x',
  'youtube',
  'linkedin',
  'website',
  'other',
];

function socialUrl(value: string) {
  try {
    const url = new URL(value);

    if (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      url.hostname.includes('.') &&
      value.length <= 500
    ) {
      return url.toString();
    }
  } catch {
    // Invalid URL.
  }

  throw new RequestError(
    'Enter a valid HTTPS social media address.',
  );
}

async function saveSocial(
  db: AdminClient,
  ownerId: string,
  payload: Payload,
) {
  const operation = field(payload, 'operation');

  if (
    ![
      'create',
      'edit',
      'enable',
      'disable',
      'delete',
    ].includes(operation)
  ) {
    throw new RequestError(
      'Unsupported social media operation.',
    );
  }

  const id =
    operation === 'create'
      ? null
      : identifier(payload);

  const audit = {
    updated_by: ownerId,
    updated_at: new Date().toISOString(),
  };

  if (
    operation === 'create' ||
    operation === 'edit'
  ) {
    const platform = field(payload, 'platform');

    if (!socialPlatforms.includes(platform)) {
      throw new RequestError(
        'Select a supported platform.',
      );
    }

    const entry = {
      platform,
      label: bounded(payload, 'label', 80, 2),
      url: socialUrl(field(payload, 'url')),
      ...audit,
    };

    if (operation === 'create') {
      const { error } = await db
        .from('gr_business_social_links')
        .insert(entry);

      check(error);

    } else {
      const { data, error } = await db
        .from('gr_business_social_links')
        .update(entry)
        .eq('id', id)
        .select('id')
        .maybeSingle();

      check(error);

      if (!data) {
        throw new RequestError(
          'The social link no longer exists.',
          404,
        );
      }
    }

  } else if (operation === 'delete') {
    const { data, error } = await db
      .from('gr_business_social_links')
      .delete()
      .eq('id', id)
      .select('id')
      .maybeSingle();

    check(error);

    if (!data) {
      throw new RequestError(
        'The social link no longer exists.',
        404,
      );
    }

  } else {
    const { data, error } = await db
      .from('gr_business_social_links')
      .update({
        ...audit,
        is_active: operation === 'enable',
      })
      .eq('id', id)
      .select('id')
      .maybeSingle();

    check(error);

    if (!data) {
      throw new RequestError(
        'The social link no longer exists.',
        404,
      );
    }
  }
}

/* =========================================================
   EMPLOYEE PASSWORD AND ACCOUNT SERVICES
   ========================================================= */

async function sendConfirmation(
  email: string,
) {
  const origin = resolveAuthOrigin(
    process.env.NEXT_PUBLIC_SITE_URL,
    null,
  );

  if (!origin) return false;

  try {
    const { error } = await employeePublicAuthClient()
      .auth.resend({
        type: 'signup',
        email,

        options: {
          emailRedirectTo:
            new URL('/staff/login', origin).href,
        },
      });

    return !error;

  } catch {
    return false;
  }
}

async function employeeAccount(
  db: AdminClient,
  ownerId: string,
  action: string,
  payload: Payload,
) {
  const rpc = (
    p_action: string,
    p_payload: Payload = {},
  ) =>
    db.rpc('gr_owner_employee_account', {
      p_owner: ownerId,
      p_action,
      p_payload,
    });

  const confirmation =
    await employeeEmailConfirmation();

  if (action === 'account.list') {
    const { data, error } = await rpc('list');

    check(error);

    if (!object(data)) {
      throw new RequestError(
        'Employee account states are unavailable.',
        503,
      );
    }

    return {
      states: data,
      confirmation,
    };
  }

  /*
   * Match the existing web credential-provisioning
   * security requirements. Never bypass verification
   * or password-enrollment controls.
   */

  if (confirmation !== 'required') {
    throw new RequestError(
      confirmation === 'disabled'
        ? 'Direct employee credential management requires work-email confirmation to be enabled in Supabase Auth. Use an invitation or review the staff account configuration.'
        : 'The server could not verify email-confirmation settings.',
      503,
    );
  }

  if (action === 'account.resend') {
    const id = identifier(payload);

    const { data, error } = await rpc(
      'confirmation',
      { id },
    );

    check(error);

    if (
      typeof data?.email !== 'string' ||
      !await sendConfirmation(data.email)
    ) {
      throw new RequestError(
        'Confirmation email delivery could not be requested.',
        503,
      );
    }

    return {
      message: 'Confirmation email requested.',
    };
  }

  /*
   * Passwords must not be trimmed, logged, returned
   * in API responses or written to local storage.
   */

  const password = payload.password;
  const confirmationValue = payload.confirmation;

  if (
    typeof password !== 'string' ||
    typeof confirmationValue !== 'string'
  ) {
    throw new RequestError(
      'Complete both password fields.',
    );
  }

  const passwordIssue = newPasswordError(
    password,
    confirmationValue,
  );

  if (passwordIssue) {
    throw new RequestError(passwordIssue);
  }

  if (action === 'account.create') {
    const email =
      bounded(payload, 'email', 254).toLowerCase();

    const fullName =
      bounded(payload, 'fullName', 120, 2);

    const username =
      field(payload, 'username').toLowerCase();

    const role = field(payload, 'role');

    const locationId =
      identifier(payload, 'locationId');

    if (
      !validEmail(email) ||
      !isEmployeeRole(role) ||
      (
        username &&
        !/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username)
      )
    ) {
      throw new RequestError(
        'Check the employee name, email, username and role.',
      );
    }

    const profile = {
      email,
      fullName,
      username,
      role,
      locationId,
    };

    const reserved = await rpc(
      'reserve',
      profile,
    );

    check(reserved.error);

    if (!UUID.test(reserved.data?.version ?? '')) {
      throw new RequestError(
        'The account reservation could not be verified.',
        503,
      );
    }

    const recovered =
      UUID.test(reserved.data?.userId ?? '');

    let userId: string | null =
      recovered
        ? reserved.data.userId
        : null;

    if (!userId) {
      const { data, error } =
        await db.auth.admin.createUser({
          email,
          password,
          email_confirm: false,

          app_metadata: {
            gr_staff_provision:
              reserved.data.version,
          },
        });

      if (error || !data.user) {
        throw new RequestError(
          'Account creation could not be confirmed. Check the employee directory and recover using the same work email.',
          503,
        );
      }

      userId = data.user.id;
    }

    const completed = await rpc(
      'complete_creation',
      {
        ...profile,
        id: userId,
      },
    );

    check(
      completed.error,
      'The Auth account may exist, but employee access could not be completed. Recover using the same work email.',
    );

    const confirmed =
      completed.data?.confirmed === true;

    const sent =
      !confirmed &&
      await sendConfirmation(email);

    return {
      message: [
        recovered
          ? 'Existing account request recovered. The previous temporary password remains in effect.'
          : 'Employee account created. The temporary password expires in 24 hours.',

        confirmed
          ? 'The work email is verified.'
          : sent
            ? 'Work-email confirmation requested.'
            : 'Email delivery was not confirmed. Use Resend confirmation.',

        'Password replacement is required at first sign-in.',
      ].join(' '),
    };
  }

  if (action === 'account.replace') {
    const id = identifier(payload);

    const started = await rpc(
      'begin_reset',
      { id },
    );

    check(started.error);

    const version = started.data?.version;

    if (!UUID.test(version ?? '')) {
      throw new RequestError(
        'The password replacement could not be verified.',
        503,
      );
    }

    const { error } =
      await db.auth.admin.updateUserById(
        id,
        {
          password,

          app_metadata: {
            gr_staff_reset: version,
          },
        },
      );

    if (error) {
      throw new RequestError(
        'Password replacement was not confirmed. Employee access remains blocked until the recovery operation completes.',
        503,
      );
    }

    const completed = await rpc(
      'complete_reset',
      { id, version },
    );

    check(
      completed.error,
      'The password may have changed, but account recovery remains incomplete. Review the account state before continuing.',
    );

    return {
      message:
        'Temporary password replaced. It expires in 24 hours and must be changed at the next eligible staff sign-in.',
    };
  }

  throw new RequestError(
    'Unsupported employee account operation.',
  );
}

/* =========================================================
   OWNER AUTHENTICATION AND REQUEST ROUTER
   ========================================================= */

export async function POST(request: Request) {
  const fail = (
    error: string,
    status = 400,
  ) => reply(request, { error }, status);

  const origin =
    request.headers.get('origin');

  if (origin && !allowedOrigins.has(origin)) {
    return fail(
      'This application origin is not permitted.',
      403,
    );
  }

  const authorization =
    request.headers.get('authorization');

  if (
    !authorization?.startsWith('Bearer ') ||
    authorization.length > 8192
  ) {
    return fail(
      'Sign in again.',
      401,
    );
  }

  if (
    Number(
      request.headers.get('content-length') ?? '0',
    ) > 32768
  ) {
    return fail(
      'Request is too large.',
      413,
    );
  }

  try {
    const raw = await request.text();

    if (
      new TextEncoder().encode(raw).length > 32768
    ) {
      return fail(
        'Request is too large.',
        413,
      );
    }

    let body: unknown;

    try {
      body = JSON.parse(raw);
    } catch {
      return fail('Invalid request.');
    }

    if (
      !object(body) ||
      typeof body.action !== 'string' ||
      !object(body.payload)
    ) {
      return fail('Invalid administration request.');
    }

    const action = body.action;
    const payload = body.payload;

    const token = authorization.slice(7);

    const { url, publishableKey } =
      getSupabaseConfig();

    const client = createClient(
      url,
      publishableKey,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },

        global: {
          headers: { authorization },
        },
      },
    );

    const [
      identity,
      role,
      passwordState,
      permissions,
    ] = await Promise.all([
      client.auth.getUser(token),

      verifyStaffToken(token),

      client.rpc('gr_employee_password_state'),

      client.rpc('gr_staff_permissions', {
        p_action: 'own_v2',
        p_payload: {},
      }),
    ]);

    const user = identity.data.user;

    if (
      identity.error ||
      !user ||
      !user.email_confirmed_at ||
      user.is_anonymous
    ) {
      return fail(
        'A verified owner account is required.',
        401,
      );
    }

    if (
      role !== 'owner' ||
      passwordState.error ||
      passwordState.data !== 'none' ||
      permissions.error ||
      permissions.data?.ok !== true ||
      permissions.data?.userId !== user.id ||
      permissions.data?.role !== 'owner'
    ) {
      return fail(
        'An active, authorized business owner session is required.',
        403,
      );
    }

    const db = employeeAdminClient();

    if (!db) {
      return fail(
        'The trusted web server administration key is not configured.',
        503,
      );
    }

    if (action === 'settings.load') {
      return reply(request, {
        ok: true,
        data: await loadSettings(db, user.id),
      });
    }

    if (
      [
        'profile.save',
        'storefront.save',
        'bank.save',
      ].includes(action)
    ) {
      await updateProfile(
        db,
        user.id,
        payload,
        action,
      );

    } else if (action === 'location.create') {
      await createBusinessLocation(token, payload);

    } else if (action === 'location.save') {
      await saveLocation(db, user.id, payload);

    } else if (action === 'whatsapp.save') {
      await saveWhatsApp(db, user.id, payload);

    } else if (action === 'social.save') {
      await saveSocial(db, user.id, payload);

    } else if (
      [
        'account.list',
        'account.create',
        'account.replace',
        'account.resend',
      ].includes(action)
    ) {
      const result = await employeeAccount(
        db,
        user.id,
        action,
        payload,
      );

      if (action !== 'account.list') {
        refreshWorkspace();
      }

      return reply(request, {
        ok: true,
        data: result,
      });

    } else {
      return fail(
        'Unsupported administration operation.',
      );
    }

    refreshWorkspace();

    return reply(request, {
      ok: true,
      data: {
        message:
          'Administration change confirmed.',
      },
    });

  } catch (error) {
    if (error instanceof RequestError) {
      return fail(
        error.message,
        error.status,
      );
    }

    /*
     * Never log request payloads, passwords,
     * authorization headers or administrator keys.
     */
    console.error(
      '[Golden Rose desktop administration] Operation failed.',
    );

    return fail(
      'The administration service could not confirm this operation. Refresh the records before retrying.',
      503,
    );
  }
}