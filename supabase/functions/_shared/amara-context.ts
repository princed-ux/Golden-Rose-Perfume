
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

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

function serviceKey(): string | undefined {
  const legacy = Deno.env
    .get('SUPABASE_SERVICE_ROLE_KEY')
    ?.trim();

  if (legacy) {
    return legacy;
  }

  try {
    const value: unknown = JSON.parse(
      Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}',
    );

    if (
      isRecord(value) &&
      typeof value.default === 'string' &&
      value.default.trim()
    ) {
      return value.default.trim();
    }
  } catch {
    // Fail closed when the service configuration is unavailable.
  }

  return undefined;
}

export async function ownedAmaraContext(
  url: string,
  key: string,
  authorization: string,
  body: Record<string, unknown>,
  question: string,
): Promise<Context | null> {

  /*
   * Check every request, including older clients that
   * send no conversation reference.
   */

  if (
    !authorization.startsWith('Bearer ') ||
    authorization.length > 8192
  ) {
    throw new Error('Assistant access denied');
  }

  const caller = createClient(url, key, {
    global: {
      headers: {
        Authorization: authorization,
      },
    },
    auth: authOptions,
  });

  const {
    data: identity,
    error: identityError,
  } = await caller.auth.getUser(
    authorization.slice(7),
  );

  const user = identity?.user;

  if (
    identityError ||
    !user?.email_confirmed_at ||
    user.is_anonymous ||
    !uuid.test(user.id)
  ) {
    throw new Error('Assistant access denied');
  }

  /*
   * Use a server-only client to verify whether the
   * authenticated identity is entitled to use Amara.
   */

  const secret = serviceKey();

  if (!secret) {
    throw new Error('Assistant access unavailable');
  }

  const admin = createClient(url, secret, {
    auth: authOptions,
  });

  const {
    data: allowed,
    error: accessError,
  } = await admin
    .rpc('gr_amara_customer_access', {
      p_user_id: user.id,
    })
    .abortSignal(
      AbortSignal.timeout(3500),
    );

  if (
    accessError ||
    allowed !== true
  ) {
    throw new Error('Assistant access denied');
  }

  /*
   * Backward compatibility is permitted only after
   * the identity and role checks have succeeded.
   */

  if (
    body.conversationId === undefined &&
    body.revision === undefined
  ) {
    return null;
  }

  if (
    typeof body.conversationId !== 'string' ||
    !uuid.test(body.conversationId) ||
    typeof body.revision !== 'number' ||
    !Number.isInteger(body.revision) ||
    body.revision < 1 ||
    body.revision > 2147483647
  ) {
    throw new Error('Invalid conversation reference');
  }

  /*
   * Read conversation history using the caller's own
   * authorization, never using the service-role client.
   */

  const {
    data,
    error,
  } = await caller
    .rpc('gr_amara_conversation_context', {
      p_conversation_id: body.conversationId,
      p_revision: body.revision,
    })
    .abortSignal(
      AbortSignal.timeout(3500),
    );

  if (
    error ||
    !isRecord(data) ||
    !Array.isArray(data.messages)
  ) {
    throw new Error('Conversation unavailable');
  }

  const messages = data.messages
    .slice(-10)
    .flatMap(
      (item: unknown): Message[] =>
        isRecord(item) &&
        (
          item.role === 'customer' ||
          item.role === 'amara'
        ) &&
        typeof item.text === 'string' &&
        item.text.trim()
          ? [
              {
                role: item.role,
                text: item.text.slice(0, 600),
              },
            ]
          : [],
    );

  const latest = messages.pop();

  if (
    latest?.role !== 'customer' ||
    latest.text.trim() !== question
  ) {
    throw new Error('Conversation changed');
  }

  return {
    messages,

    state: isRecord(data.state)
      ? data.state
      : {},

    preferredStyle:
      typeof data.preferredStyle === 'string'
        ? data.preferredStyle.slice(0, 80)
        : null,
  };
}
