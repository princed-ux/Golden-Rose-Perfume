
import {
  createClient,
} from 'npm:@supabase/supabase-js@2.119.0';

/* =========================================================
   GOLDEN ROSE PERFUME
   AMARA — AUTHORIZED CONVERSATION CONTEXT

   This module protects both customer AI gateways.

   Every request must pass:
   - Authentication
   - Verified account validation
   - Employee access restrictions
   - Conversation ownership validation
   - Conversation revision validation

   Older clients without conversation references
   must still pass the same access restrictions.
========================================================= */

type Message = {
  role: 'customer' | 'amara';

  text: string;
};

type Context = {
  messages: Message[];

  state: Record<string, unknown> & {
    style?: unknown;
  };

  preferredStyle: string | null;
};

const uuid =
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const isRecord = (
  value: unknown,
): value is Record<string, unknown> =>
  Boolean(
    value &&

    typeof value === 'object' &&

    !Array.isArray(value),
  );

const authOptions = {
  persistSession: false,

  autoRefreshToken: false,

  detectSessionInUrl: false,
};

/* =========================================================
   EXPLICIT AUTHORIZATION ERRORS

   Preserve compatibility with the deployed version
   of the Amara customer-preview gateway.
========================================================= */

export class AmaraAccessError extends Error {
  constructor(
    readonly status: 401 | 403 | 503,

    message: string,
  ) {
    super(message);

    this.name = 'AmaraAccessError';
  }
}

/* =========================================================
   SERVER-ONLY SUPABASE CREDENTIAL

   Never return this credential to a client.
========================================================= */

function serviceKey(): string | undefined {
  const legacy =
    Deno.env
      .get('SUPABASE_SERVICE_ROLE_KEY')
      ?.trim();

  if (legacy) {
    return legacy;
  }

  try {
    const value: unknown =
      JSON.parse(
        Deno.env.get('SUPABASE_SECRET_KEYS') ??
        '{}',
      );

    if (
      isRecord(value) &&

      typeof value.default === 'string' &&

      value.default.trim()
    ) {
      return value.default.trim();
    }

  } catch {
    /*
     * Fail closed when the service configuration
     * is unavailable.
     */
  }

  return undefined;
}

/* =========================================================
   AUTHENTICATED AND OWNED CONVERSATION CONTEXT
========================================================= */

export async function ownedAmaraContext(
  url: string,

  key: string,

  authorization: string,

  body: Record<string, unknown>,

  question: string,
): Promise<Context | null> {

  /* =====================================================
     VALIDATE AUTHORIZATION HEADER
  ===================================================== */

  if (
    !authorization.startsWith('Bearer ') ||

    authorization.length > 8192
  ) {
    throw new AmaraAccessError(
      401,

      'Sign in with a verified account.',
    );
  }

  /* =====================================================
     CALLER-SCOPED SUPABASE CLIENT
  ===================================================== */

  const caller =
    createClient(
      url,

      key,

      {
        global: {
          headers: {
            Authorization:
              authorization,
          },
        },

        auth:
          authOptions,
      },
    );

  const {
    data: identity,

    error: identityError,
  } =
    await caller.auth.getUser(
      authorization.slice(7),
    );

  const user =
    identity?.user;

  /* =====================================================
     VERIFY THE AUTHENTICATED ACCOUNT
  ===================================================== */

  if (
    identityError ||

    !user?.email_confirmed_at ||

    user.is_anonymous ||

    !uuid.test(user.id)
  ) {
    throw new AmaraAccessError(
      401,

      'Sign in with a verified account.',
    );
  }

  /* =====================================================
     VERIFY CUSTOMER ASSISTANT ACCESS

     The privileged client is used exclusively to
     check the authenticated identity's entitlement.
  ===================================================== */

  const secret =
    serviceKey();

  if (!secret) {
    throw new AmaraAccessError(
      503,

      'Assistant access unavailable.',
    );
  }

  const admin =
    createClient(
      url,

      secret,

      {
        auth:
          authOptions,
      },
    );

  const {
    data: allowed,

    error: accessError,
  } =
    await admin
      .rpc(
        'gr_amara_customer_access',

        {
          p_user_id:
            user.id,
        },
      )
      .abortSignal(
        AbortSignal.timeout(3500),
      );

  /* =====================================================
     DATABASE SERVICE FAILURE
  ===================================================== */

  if (accessError) {
    throw new AmaraAccessError(
      503,

      'Assistant access unavailable.',
    );
  }

  /* =====================================================
     UNAUTHORIZED EMPLOYEE ACCOUNT
  ===================================================== */

  if (allowed !== true) {
    throw new AmaraAccessError(
      403,

      'Your work account cannot access customer Amara.',
    );
  }

  /* =====================================================
     LEGACY CLIENT COMPATIBILITY

     This return is intentionally placed AFTER
     authentication and employee-access checks.

     Omitting the conversation reference cannot
     bypass the authorization policy.
  ===================================================== */

  if (
    body.conversationId === undefined &&

    body.revision === undefined
  ) {
    return null;
  }

  /* =====================================================
     VALIDATE CONVERSATION REFERENCE AND REVISION
  ===================================================== */

  if (
    typeof body.conversationId !== 'string' ||

    !uuid.test(body.conversationId) ||

    typeof body.revision !== 'number' ||

    !Number.isInteger(body.revision) ||

    body.revision < 1 ||

    body.revision > 2147483647
  ) {
    throw new Error(
      'Invalid conversation reference',
    );
  }

  /* =====================================================
     LOAD CUSTOMER-OWNED CONVERSATION CONTEXT

     Use the authenticated caller's authorization.

     Never use the service-role client to retrieve
     a customer's private conversation history.
  ===================================================== */

  const {
    data,

    error,
  } =
    await caller
      .rpc(
        'gr_amara_conversation_context',

        {
          p_conversation_id:
            body.conversationId,

          p_revision:
            body.revision,
        },
      )
      .abortSignal(
        AbortSignal.timeout(3500),
      );

  if (
    error ||

    !isRecord(data) ||

    !Array.isArray(data.messages)
  ) {
    throw new Error(
      'Conversation unavailable',
    );
  }

  /* =====================================================
     VALIDATED AND BOUNDED MESSAGE HISTORY
  ===================================================== */

  const messages =
    data.messages
      .slice(-10)
      .flatMap(
        (
          item: unknown,
        ): Message[] =>

          isRecord(item) &&

          (
            item.role === 'customer' ||

            item.role === 'amara'
          ) &&

          typeof item.text === 'string' &&

          item.text.trim()

            ? [
                {
                  role:
                    item.role,

                  text:
                    item.text.slice(
                      0,
                      600,
                    ),
                },
              ]

            : [],
      );

  /* =====================================================
     VERIFY THE CURRENT CUSTOMER QUESTION

     The latest saved customer message must match
     the question submitted to the gateway.
  ===================================================== */

  const latest =
    messages.pop();

  if (
    latest?.role !== 'customer' ||

    latest.text.trim() !== question
  ) {
    throw new Error(
      'Conversation changed',
    );
  }

  /* =====================================================
     RETURN AUTHORITATIVE CONTEXT
  ===================================================== */

  return {
    messages,

    state:
      isRecord(data.state)

        ? data.state

        : {},

    preferredStyle:
      typeof data.preferredStyle === 'string'

        ? data.preferredStyle.slice(
            0,
            80,
          )

        : null,
  };
}
