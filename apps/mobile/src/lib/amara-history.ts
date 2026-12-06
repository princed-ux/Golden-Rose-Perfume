import type {
  SupabaseClient,
} from '@supabase/supabase-js';

/* =====================================================
   GOLDEN ROSE PERFUME
   PERSISTENT AMARA CONVERSATION SERVICE
===================================================== */

const TABLE =
  'gr_amara_conversations';

const PROJECT_URL =
  'https://eixbmsethgrtezhdmgsh.supabase.co';

const WEBSITE =
  'https://golden-rose-perfume.vercel.app';

const IMAGE_PREFIX =
  `${PROJECT_URL}/storage/v1/object/public/golden-rose-products/`;

const UUID =
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const PAGE_SIZE = 30;

const DATABASE_TIMEOUT = 15000;

const SCENT_STYLES = [
  'woody',
  'floral',
  'fresh',
  'sweet',
  'fruity',
  'musk',
  'amber',
] as const;

export type ScentStyle =
  typeof SCENT_STYLES[number];

export type AmaraState = {
  style: ScentStyle | null;
  budgetMinor: number | null;
  pending: boolean;
  exclusion: boolean;
};

export type AmaraRecommendation = {
  id: string;
  name: string;
  reason: string;
  imageUrl: string | null;
  priceMinor: number | null;
};

export type AmaraMessage = {
  id: number;
  role: 'customer' | 'amara';
  text: string;
  recommendations: AmaraRecommendation[];
  sources: string[];
  retryable?: boolean;
};

export type AmaraSummary = {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  revision: number;
};

export type AmaraConversation =
  AmaraSummary & {
    user_id: string;
    messages: AmaraMessage[];
    conversation_state: AmaraState;
  };

export type AmaraHistoryPage = {
  conversations: AmaraSummary[];
  nextOffset: number | null;
};

export type AmaraAnswer = {
  answer: string;
  route: string;
  mode: string;
  state: AmaraState;
  recommendations: AmaraRecommendation[];
  sources: string[];
};

export const EMPTY_AMARA_STATE:
  AmaraState = {
    style: null,
    budgetMinor: null,
    pending: false,
    exclusion: false,
  };

/* =====================================================
   SAFE DATA VALIDATION
===================================================== */

function record(
  value: unknown,
): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value)
  );
}

function money(
  value: unknown,
): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function validId(
  value: unknown,
): value is string {
  return (
    typeof value === 'string' &&
    UUID.test(value)
  );
}

function validDate(
  value: unknown,
): value is string {
  return (
    typeof value === 'string' &&
    Number.isFinite(Date.parse(value))
  );
}

function validStyle(
  value: unknown,
): value is ScentStyle {
  return SCENT_STYLES.some(
    style => style === value,
  );
}

function validImage(
  value: unknown,
): value is string {
  if (
    typeof value !== 'string' ||
    !value.startsWith(IMAGE_PREFIX) ||
    value.length > 1500
  ) {
    return false;
  }

  try {
    const decoded = decodeURIComponent(
      value.slice(IMAGE_PREFIX.length),
    );

    return (
      decoded.length > 0 &&
      !decoded.includes('\\') &&
      !decoded.includes('..') &&
      !decoded.includes('?') &&
      !decoded.includes('#')
    );
  } catch {
    return false;
  }
}

export function parseAmaraState(
  value: unknown,
): AmaraState {
  if (!record(value)) {
    throw new Error(
      'Invalid conversation preferences.',
    );
  }

  if (
    value.budgetMinor !== null &&
    value.budgetMinor !== undefined &&
    !money(value.budgetMinor)
  ) {
    throw new Error(
      'Invalid conversation budget.',
    );
  }

  return {
    style: validStyle(value.style)
      ? value.style
      : null,

    budgetMinor: money(value.budgetMinor)
      ? value.budgetMinor
      : null,

    pending: value.pending === true,

    exclusion: value.exclusion === true,
  };
}

function parseRecommendations(
  value: unknown,
): AmaraRecommendation[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const results: AmaraRecommendation[] = [];

  const seen = new Set<string>();

  for (const item of value) {
    if (
      !record(item) ||
      !validId(item.id) ||
      seen.has(item.id) ||
      typeof item.name !== 'string' ||
      typeof item.reason !== 'string'
    ) {
      continue;
    }

    seen.add(item.id);

    results.push({
      id: item.id,

      name: item.name.slice(0, 180),

      reason: item.reason.slice(0, 500),

      imageUrl: validImage(item.imageUrl)
        ? item.imageUrl
        : null,

      priceMinor: money(item.priceMinor)
        ? item.priceMinor
        : null,
    });

    if (results.length === 4) break;
  }

  return results;
}

function parseSources(
  value: unknown,
): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return Array.from(
    new Set(
      value.filter(
        (source): source is string =>
          typeof source === 'string' &&
          source.length <= 1000 &&
          (
            source === WEBSITE ||
            source.startsWith(`${WEBSITE}/`)
          ),
      ),
    ),
  ).slice(0, 5);
}

function parseMessages(
  value: unknown,
): AmaraMessage[] {
  if (!Array.isArray(value)) {
    throw new Error(
      'Invalid saved conversation.',
    );
  }

  const result: AmaraMessage[] = [];

  let previousId = 0;

  for (const item of value) {
    if (
      !record(item) ||
      typeof item.id !== 'number' ||
      !Number.isSafeInteger(item.id) ||
      item.id <= previousId ||
      (
        item.role !== 'customer' &&
        item.role !== 'amara'
      ) ||
      typeof item.text !== 'string' ||
      !item.text.trim() ||
      item.text.length > 5000
    ) {
      throw new Error(
        'A saved conversation contains invalid messages.',
      );
    }

    previousId = item.id;

    result.push({
      id: item.id,

      role: item.role,

      text: item.text,

      recommendations:
        item.role === 'amara'
          ? parseRecommendations(
              item.recommendations,
            )
          : [],

      sources:
        item.role === 'amara'
          ? parseSources(item.sources)
          : [],

      retryable:
        item.role === 'amara' &&
        item.retryable === true,
    });
  }

  return result;
}

function parseSummary(
  value: unknown,
): AmaraSummary {
  if (
    !record(value) ||
    !validId(value.id) ||
    typeof value.title !== 'string' ||
    !validDate(value.created_at) ||
    !validDate(value.updated_at) ||
    typeof value.revision !== 'number' ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 1
  ) {
    throw new Error(
      'Invalid conversation record.',
    );
  }

  return {
    id: value.id,

    title: value.title,

    created_at: value.created_at,

    updated_at: value.updated_at,

    revision: value.revision,
  };
}

function parseConversation(
  value: unknown,
  userId: string,
): AmaraConversation {
  if (
    !record(value) ||
    value.user_id !== userId
  ) {
    throw new Error(
      'Unable to verify conversation ownership.',
    );
  }

  return {
    ...parseSummary(value),

    user_id: userId,

    messages:
      parseMessages(value.messages),

    conversation_state:
      parseAmaraState(
        value.conversation_state,
      ),
  };
}

/* =====================================================
   SERVER RESPONSE CONTRACT
===================================================== */

export function parseAmaraAnswer(
  value: unknown,
): AmaraAnswer {
  if (
    !record(value) ||
    value.ok !== true ||
    typeof value.answer !== 'string' ||
    !value.answer.trim() ||
    value.answer.length > 5000 ||
    !Array.isArray(value.recommendations)
  ) {
    throw new Error(
      'Unable to verify Amara’s response.',
    );
  }

  return {
    answer: value.answer,

    route: typeof value.route === 'string'
      ? value.route
      : 'answer',

    mode: typeof value.mode === 'string'
      ? value.mode
      : 'unknown',

    state: parseAmaraState(value.state),

    recommendations:
      parseRecommendations(
        value.recommendations.filter(
          item =>
            record(item) &&
            item.currency === 'NGN',
        ).concat(
          value.recommendations.filter(
            item =>
              record(item) &&
              item.currency === undefined,
          ).map(item => ({
            ...item,
            priceMinor: null,
          })),
        ),
      ),

    sources: parseSources(value.sources),
  };
}

/* =====================================================
   BOUNDED DATABASE REQUESTS
===================================================== */

async function databaseRequest<T>(
  operation: (
    signal: AbortSignal,
  ) => PromiseLike<T>,
): Promise<T> {
  const controller =
    new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    DATABASE_TIMEOUT,
  );

  try {
    return await operation(
      controller.signal,
    );
  } finally {
    clearTimeout(timeout);
  }
}

async function verifyCustomer(
  client: SupabaseClient,
  userId: string,
) {
  if (!validId(userId)) {
    throw new Error(
      'Invalid customer identity.',
    );
  }

  const result =
    await client.auth.getSession();

  const user =
    result.data.session?.user;

  if (
    result.error ||
    !user ||
    user.id !== userId ||
    user.is_anonymous ||
    !user.email_confirmed_at
  ) {
    throw new Error(
      'Please sign in with your verified customer account.',
    );
  }
}

/* =====================================================
   LIST SAVED CONVERSATIONS
===================================================== */

export async function listAmaraConversations(
  client: SupabaseClient,

  userId: string,

  offset = 0,
): Promise<AmaraHistoryPage> {
  await verifyCustomer(client, userId);

  if (
    !Number.isSafeInteger(offset) ||
    offset < 0
  ) {
    throw new Error(
      'Invalid history page.',
    );
  }

  const result =
    await databaseRequest(signal =>
      client
        .from(TABLE)
        .select(
          'id,title,created_at,updated_at,revision',
        )
        .eq('user_id', userId)
        .order('updated_at', {
          ascending: false,
        })
        .order('id', {
          ascending: false,
        })
        .range(
          offset,
          offset + PAGE_SIZE,
        )
        .abortSignal(signal),
    );

  if (result.error) {
    throw new Error(
      'Unable to load your Amara history.',
    );
  }

  const rows = result.data ?? [];

  return {
    conversations:
      rows.slice(0, PAGE_SIZE)
        .map(parseSummary),

    nextOffset:
      rows.length > PAGE_SIZE
        ? offset + PAGE_SIZE
        : null,
  };
}

/* =====================================================
   OPEN AN EXISTING CONVERSATION
===================================================== */

export async function loadAmaraConversation(
  client: SupabaseClient,

  userId: string,

  conversationId: string,
): Promise<AmaraConversation> {
  await verifyCustomer(client, userId);

  if (!validId(conversationId)) {
    throw new Error(
      'Invalid conversation identifier.',
    );
  }

  const result =
    await databaseRequest(signal =>
      client
        .from(TABLE)
        .select('*')
        .eq('user_id', userId)
        .eq('id', conversationId)
        .single()
        .abortSignal(signal),
    );

  if (result.error || !result.data) {
    throw new Error(
      'Unable to open this conversation.',
    );
  }

  return parseConversation(
    result.data,
    userId,
  );
}

/* =====================================================
   CREATE A NEW CONVERSATION
===================================================== */

export async function createAmaraConversation(
  client: SupabaseClient,

  userId: string,

  messages: AmaraMessage[],

  state: AmaraState,
): Promise<AmaraConversation> {
  await verifyCustomer(client, userId);

  const verifiedMessages =
    parseMessages(messages);

  const verifiedState =
    parseAmaraState(state);

  const firstQuestion =
    verifiedMessages.find(
      message =>
        message.role === 'customer',
    );

  if (!firstQuestion) {
    throw new Error(
      'A conversation requires a customer message.',
    );
  }

  const title =
    firstQuestion.text
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120);

  const result =
    await databaseRequest(signal =>
      client
        .from(TABLE)
        .insert({
          user_id: userId,

          title,

          messages: verifiedMessages,

          conversation_state:
            verifiedState,

          revision: 1,
        })
        .select('*')
        .single()
        .abortSignal(signal),
    );

  if (result.error || !result.data) {
    throw new Error(
      'Unable to save your new conversation.',
    );
  }

  return parseConversation(
    result.data,
    userId,
  );
}

/* =====================================================
   UPDATE WITHOUT OVERWRITING ANOTHER DEVICE
===================================================== */

export async function saveAmaraConversation(
  client: SupabaseClient,

  userId: string,

  conversation: AmaraConversation,

  messages: AmaraMessage[],

  state: AmaraState,
): Promise<AmaraConversation> {
  await verifyCustomer(client, userId);

  if (
    conversation.user_id !== userId ||
    !validId(conversation.id)
  ) {
    throw new Error(
      'Invalid conversation ownership.',
    );
  }

  const verifiedMessages =
    parseMessages(messages);

  const verifiedState =
    parseAmaraState(state);

  const result =
    await databaseRequest(signal =>
      client
        .from(TABLE)
        .update({
          messages:
            verifiedMessages,

          conversation_state:
            verifiedState,

          revision:
            conversation.revision + 1,

          updated_at:
            new Date().toISOString(),
        })
        .eq('user_id', userId)
        .eq('id', conversation.id)
        .eq(
          'revision',
          conversation.revision,
        )
        .select('*')
        .maybeSingle()
        .abortSignal(signal),
    );

  if (result.error) {
    throw new Error(
      'Conversation could not be saved. Reload it before continuing.',
    );
  }

  if (!result.data) {
    throw new Error(
      'This conversation was updated elsewhere. Reopen it to continue safely.',
    );
  }

  return parseConversation(
    result.data,
    userId,
  );
}

/* =====================================================
   DELETE ONLY THE CUSTOMER'S OWN CONVERSATION
===================================================== */

export async function deleteAmaraConversation(
  client: SupabaseClient,

  userId: string,

  conversationId: string,
): Promise<void> {
  await verifyCustomer(client, userId);

  if (!validId(conversationId)) {
    throw new Error(
      'Invalid conversation identifier.',
    );
  }

  const result =
    await databaseRequest(signal =>
      client
        .from(TABLE)
        .delete()
        .eq('user_id', userId)
        .eq('id', conversationId)
        .select('id')
        .maybeSingle()
        .abortSignal(signal),
    );

  if (
    result.error ||
    !result.data
  ) {
    throw new Error(
      'Unable to delete this conversation.',
    );
  }
}

/* =====================================================
   BUILD THE NEXT PERSISTENT MESSAGE
===================================================== */

export function createAmaraMessage(
  messages: AmaraMessage[],

  role: AmaraMessage['role'],

  text: string,

  recommendations:
    AmaraRecommendation[] = [],

  sources: string[] = [],

  retryable = false,
): AmaraMessage {
  const last =
    messages[messages.length - 1];

  return {
    id: last ? last.id + 1 : 1,

    role,

    text,

    recommendations,

    sources,

    retryable,
  };
}