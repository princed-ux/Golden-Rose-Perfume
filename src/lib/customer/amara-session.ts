
import {
  useEffect,
  useRef,
  useState,
} from 'react';

import type {
  SupabaseClient,
} from '@supabase/supabase-js';

import {
  resolveOrderSiteOrigin,
} from './order-link';

/* =====================================================
   GOLDEN ROSE — SHARED AMARA CONVERSATION CONTROLLER
   Compatible with Next.js and Expo React Native.
===================================================== */

const PROJECT_URL =
  'https://eixbmsethgrtezhdmgsh.supabase.co';

/* =====================================================
   OFFICIAL PUBLIC WEBSITE

   Next.js:
     NEXT_PUBLIC_SITE_URL

   Expo:
     EXPO_PUBLIC_SITE_URL

   The previous deployment address is retained only
   for fallback and migration of saved source links.
===================================================== */

const LEGACY_WEBSITE =
  'https://golden-rose-perfume.vercel.app';

const WEBSITE =
  resolveOrderSiteOrigin(
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||

    process.env.EXPO_PUBLIC_SITE_URL?.trim(),
  );

const ENDPOINT =
  `${PROJECT_URL}/functions/v1/amara-customer-preview`;

const IMAGE_PREFIX =
  `${PROJECT_URL}/storage/v1/object/public/golden-rose-products/`;

const HISTORY_TABLE = 'gr_amara_conversations';

const MEMORY_TABLE = 'gr_amara_customer_preferences';

const PAGE_SIZE = 30;

const UUID =
  /^[0-9a-f]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

const STYLES = [
  'woody',
  'floral',
  'fresh',
  'sweet',
  'fruity',
  'musk',
  'amber',
] as const;

export type ScentStyle =
  typeof STYLES[number];

export type AmaraState = {
  style: ScentStyle | null;
  budgetMinor: number | null;
  budgetMinMinor: number | null;
  occasion: string | null;
  pending: boolean;
  exclusion: boolean;
};

export type AmaraProduct = {
  id: string;
  slug: string;
  name: string;
  reason: string;
  imageUrl: string | null;
  priceMinor: number | null;
};

export type AmaraMessage = {
  id: number;
  role: 'customer' | 'amara';
  text: string;
  recommendations: AmaraProduct[];
  sources: string[];
  retryable?: boolean;
};

export type AmaraSummary = {
  id: string;
  title: string;
  revision: number;
  created_at: string;
  updated_at: string;
};

type Conversation = AmaraSummary & {
  user_id: string;
  messages: AmaraMessage[];
  conversation_state: AmaraState;
};

type Answer = {
  answer: string;
  route: string;
  mode: string;
  state: AmaraState;
  recommendations: AmaraProduct[];
  sources: string[];
};

type Scope = {
  client: SupabaseClient;
  userId: string;
  publishableKey: string;
};

function emptyState(
  style: ScentStyle | null = null,
): AmaraState {
  return {
    style,
    budgetMinor: null,
    budgetMinMinor: null,
    occasion: null,
    pending: false,
    exclusion: false,
  };
}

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
): number | null {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0
  ) ? value : null;
}

function scent(
  value: unknown,
): ScentStyle | null {
  return STYLES.some(
    style => style === value,
  ) ? value as ScentStyle : null;
}

function parseState(
  value: unknown,
): AmaraState {
  if (!record(value)) {
    return emptyState();
  }

  const minimum =
    money(value.budgetMinMinor);

  const maximum =
    money(value.budgetMinor);

  return {
    style: scent(value.style),

    budgetMinor: maximum,

    budgetMinMinor:
      minimum !== null &&
      maximum !== null &&
      minimum > maximum
        ? null
        : minimum,

    occasion:
      typeof value.occasion === 'string' &&
      [
        'work',
        'evening',
        'gift',
        'everyday',
      ].includes(value.occasion)
        ? value.occasion
        : null,

    pending: value.pending === true,

    exclusion: value.exclusion === true,
  };
}

function safeImage(
  value: unknown,
): string | null {
  if (
    typeof value !== 'string' ||
    !value.startsWith(IMAGE_PREFIX) ||
    value.length > 1500
  ) {
    return null;
  }

  try {
    const path = decodeURIComponent(
      value.slice(IMAGE_PREFIX.length),
    );

    if (
      !path ||
      path.includes('\\') ||
      path.includes('?') ||
      path.includes('#') ||
      path.split('/').some(
        part =>
          !part ||
          part === '.' ||
          part === '..',
      )
    ) {
      return null;
    }

    return value;
  } catch {
    return null;
  }
}

function parseProducts(
  value: unknown,
): AmaraProduct[] {
  if (!Array.isArray(value)) return [];

  const result: AmaraProduct[] = [];

  const seen = new Set<string>();

  for (const item of value) {
    if (
      !record(item) ||
      typeof item.id !== 'string' ||
      !UUID.test(item.id) ||
      seen.has(item.id) ||
      typeof item.name !== 'string' ||
      typeof item.reason !== 'string'
    ) {
      continue;
    }

    seen.add(item.id);

    const slug =
      typeof item.slug === 'string' &&
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/i
        .test(item.slug) &&
      item.slug.length <= 240
        ? item.slug
        : item.id;

    result.push({
      id: item.id,
      slug,

      name: item.name.slice(0, 180),

      reason: item.reason.slice(0, 500),

      imageUrl: safeImage(item.imageUrl),

      priceMinor:
        item.currency === undefined ||
        item.currency === 'NGN'
          ? money(item.priceMinor)
          : null,
    });

    if (result.length === 4) break;
  }

  return result;
}

/* =====================================================
   TRUSTED PUBLIC WEBSITE SOURCES

   Never accept arbitrary model-generated links.

   Both the official domain and the previous
   deployment origin are accepted only for approved
   public website routes.

   Legacy source URLs are normalized to the
   configured permanent domain without changing
   the underlying saved conversation.

   Query strings, fragments, lookalike domains,
   external websites and private workspace routes
   remain excluded.
===================================================== */

export function parseSources(
  value: unknown,
): string[] {
  if (!Array.isArray(value)) return [];

  const allowed =
    new Map<string, string>();

  const paths = [
    '',
    '/shop',
    '/about',
    '/contact',
    '/faq',
  ];

  for (const path of paths) {
    const canonical =
      WEBSITE + path;

    allowed.set(
      canonical,

      canonical,
    );

    allowed.set(
      LEGACY_WEBSITE + path,

      canonical,
    );
  }

  /*
   * Both root URL forms are accepted and normalized.
   */

  allowed.set(
    WEBSITE + '/',

    WEBSITE,
  );

  allowed.set(
    LEGACY_WEBSITE + '/',

    WEBSITE,
  );

  const result =
    new Set<string>();

  for (const source of value) {
    if (typeof source !== 'string') {
      continue;
    }

    const canonical =
      allowed.get(source);

    if (canonical) {
      result.add(canonical);
    }

    if (result.size === 5) {
      break;
    }
  }

  return Array.from(result);
}

function parseAnswer(
  value: unknown,
): Answer {
  if (
    !record(value) ||
    value.ok !== true ||
    typeof value.answer !== 'string' ||
    !value.answer.trim() ||
    value.answer.length > 5000 ||
    !record(value.state) ||
    !Array.isArray(value.recommendations)
  ) {
    throw new Error(
      'Unable to verify the assistant response.',
    );
  }

  return {
    answer: value.answer,

    route:
      typeof value.route === 'string'
        ? value.route
        : 'answer',

    mode:
      typeof value.mode === 'string'
        ? value.mode
        : 'unknown',

    state: parseState(value.state),

    recommendations:
      parseProducts(value.recommendations),

    sources:
      parseSources(value.sources),
  };
}

function parseSummary(
  value: unknown,
): AmaraSummary {
  if (
    !record(value) ||
    typeof value.id !== 'string' ||
    !UUID.test(value.id) ||
    typeof value.title !== 'string' ||
    typeof value.revision !== 'number' ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 1 ||
    typeof value.created_at !== 'string' ||
    typeof value.updated_at !== 'string'
  ) {
    throw new Error(
      'Unable to verify conversation information.',
    );
  }

  return {
    id: value.id,
    title: value.title,
    revision: value.revision,
    created_at: value.created_at,
    updated_at: value.updated_at,
  };
}

function parseConversation(
  value: unknown,
  userId: string,
): Conversation {
  if (
    !record(value) ||
    value.user_id !== userId ||
    !Array.isArray(value.messages)
  ) {
    throw new Error(
      'Conversation ownership could not be verified.',
    );
  }

  let previous = 0;

  const messages: AmaraMessage[] =
    value.messages.map(item => {
      if (
        !record(item) ||
        typeof item.id !== 'number' ||
        !Number.isSafeInteger(item.id) ||
        item.id <= previous ||
        (
          item.role !== 'customer' &&
          item.role !== 'amara'
        ) ||
        typeof item.text !== 'string' ||
        !item.text.trim() ||
        item.text.length > 5000
      ) {
        throw new Error(
          'Invalid saved message.',
        );
      }

      previous = item.id;

      return {
        id: item.id,
        role: item.role,
        text: item.text,

        recommendations:
          item.role === 'amara'
            ? parseProducts(item.recommendations)
            : [],

        sources:
          item.role === 'amara'
            ? parseSources(item.sources)
            : [],

        retryable:
          item.role === 'amara' &&
          item.retryable === true,
      };
    });

  return {
    ...parseSummary(value),

    user_id: userId,

    messages,

    conversation_state:
      parseState(value.conversation_state),
  };
}

/* =====================================================
   DATABASE AND AUTHENTICATION
===================================================== */

async function bounded<T>(
  operation: (
    signal: AbortSignal,
  ) => PromiseLike<T>,
): Promise<T> {
  const controller =
    new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    15000,
  );

  try {
    return await operation(controller.signal);
  } finally {
    clearTimeout(timeout);
  }
}

async function sessionFor(
  scope: Scope,
) {
  const result =
    await scope.client.auth.getSession();

  const session = result.data.session;

  if (
    result.error ||
    !session ||
    session.user.id !== scope.userId ||
    session.user.is_anonymous ||
    !session.user.email_confirmed_at
  ) {
    throw new Error(
      'Please sign in with your verified customer account.',
    );
  }

  return session;
}

async function readHistory(
  scope: Scope,
  offset = 0,
) {
  await sessionFor(scope);

  const result = await bounded(signal =>
    scope.client
      .from(HISTORY_TABLE)
      .select(
        'id,title,revision,created_at,updated_at',
      )
      .eq('user_id', scope.userId)
      .order('updated_at', {
        ascending: false,
      })
      .order('id', {
        ascending: false,
      })
      .range(offset, offset + PAGE_SIZE)
      .abortSignal(signal),
  );

  if (result.error) {
    throw new Error(
      'Your saved conversations could not be loaded.',
    );
  }

  const data = result.data ?? [];

  return {
    rows:
      data.slice(0, PAGE_SIZE)
        .map(parseSummary),

    nextOffset:
      data.length > PAGE_SIZE
        ? offset + PAGE_SIZE
        : null,
  };
}

async function readConversation(
  scope: Scope,
  id: string,
) {
  await sessionFor(scope);

  if (!UUID.test(id)) {
    throw new Error(
      'Invalid conversation identifier.',
    );
  }

  const result = await bounded(signal =>
    scope.client
      .from(HISTORY_TABLE)
      .select('*')
      .eq('user_id', scope.userId)
      .eq('id', id)
      .abortSignal(signal)
      .single(),
  );

  if (result.error || !result.data) {
    throw new Error(
      'This conversation could not be opened.',
    );
  }

  return parseConversation(
    result.data,
    scope.userId,
  );
}

async function readPreference(
  scope: Scope,
) {
  await sessionFor(scope);

  const result = await bounded(signal =>
    scope.client
      .from(MEMORY_TABLE)
      .select('preferred_style')
      .eq('user_id', scope.userId)
      .abortSignal(signal)
      .maybeSingle(),
  );

  if (result.error) {
    throw new Error(
      'Saved preferences could not be loaded.',
    );
  }

  return scent(
    result.data?.preferred_style,
  );
}

async function writePreference(
  scope: Scope,
  style: ScentStyle,
) {
  await sessionFor(scope);

  const values = {
    preferred_style: style,

    updated_at:
      new Date().toISOString(),
  };

  const update = () =>
    bounded(signal =>
      scope.client
        .from(MEMORY_TABLE)
        .update(values)
        .eq('user_id', scope.userId)
        .select('user_id')
        .abortSignal(signal)
        .maybeSingle(),
    );

  const first = await update();

  if (first.error) {
    throw new Error(
      'Unable to remember this preference.',
    );
  }

  if (first.data) return;

  const inserted = await bounded(signal =>
    scope.client
      .from(MEMORY_TABLE)
      .insert({
        user_id: scope.userId,
        ...values,
      })
      .abortSignal(signal),
  );

  if (!inserted.error) return;

  if (inserted.error.code === '23505') {
    const retry = await update();

    if (!retry.error && retry.data) {
      return;
    }
  }

  throw new Error(
    'Unable to save your scent preference.',
  );
}

async function persistConversation(
  scope: Scope,
  previous: Conversation | null,
  messages: AmaraMessage[],
  state: AmaraState,
): Promise<Conversation> {
  await sessionFor(scope);

  // Never silently discard older messages.
  // A new conversation can be started when needed.

  if (
    JSON.stringify(messages).length > 450000
  ) {
    throw new Error(
      'This conversation is very long. Start a new chat to continue. Your previous messages are saved.',
    );
  }

  if (!previous) {
    const firstQuestion = messages.find(
      item => item.role === 'customer',
    );

    if (!firstQuestion) {
      throw new Error(
        'A customer message is required.',
      );
    }

    const result = await bounded(signal =>
      scope.client
        .from(HISTORY_TABLE)
        .insert({
          user_id: scope.userId,

          title: firstQuestion.text
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 120),

          messages,

          conversation_state: state,
          revision: 1,
        })
        .select('*')
        .abortSignal(signal)
        .single(),
    );

    if (result.error || !result.data) {
      throw new Error(
        'Your conversation could not be saved. Check History before retrying.',
      );
    }

    return parseConversation(
      result.data,
      scope.userId,
    );
  }

  const result = await bounded(signal =>
    scope.client
      .from(HISTORY_TABLE)
      .update({
        messages,

        conversation_state: state,

        revision: previous.revision + 1,

        updated_at:
          new Date().toISOString(),
      })
      .eq('user_id', scope.userId)
      .eq('id', previous.id)
      .eq('revision', previous.revision)
      .select('*')
      .abortSignal(signal)
      .maybeSingle(),
  );

  if (result.error) {
    throw new Error(
      'Unable to save this conversation. Reopen it from History before continuing.',
    );
  }

  if (!result.data) {
    throw new Error(
      'This conversation changed on another device. Reopen it from History.',
    );
  }

  return parseConversation(
    result.data,
    scope.userId,
  );
}

/* =====================================================
   SHARED AI GATEWAY
===================================================== */

async function requestAmara(
  scope: Scope,
  question: string,
  conversation: Conversation,
  signal: AbortSignal,
) {
  if (
    !/^sb_publishable_[A-Za-z0-9_-]+$/
      .test(scope.publishableKey)
  ) {
    throw new Error(
      'Amara connection is not configured.',
    );
  }

  const session = await sessionFor(scope);

  if (signal.aborted) {
    throw new Error(
      'The request was cancelled.',
    );
  }

  const response = await fetch(
    ENDPOINT,
    {
      method: 'POST',

      headers: {
        apikey: scope.publishableKey,

        Authorization:
          `Bearer ${session.access_token}`,

        'Content-Type': 'application/json',
      },

      body: JSON.stringify({
        question,
        conversationId: conversation.id,
        revision: conversation.revision,
        state: conversation.conversation_state,
      }),

      signal,
    },
  );

  const body: unknown =
    await response.json()
      .catch(() => null);

  if (!response.ok) {
    if (response.status === 429) {
      throw new Error(
        'Too many rapid requests. Please retry in one minute.',
      );
    }

    if (response.status === 401) {
      throw new Error(
        'Your session needs refreshing. Please sign in again.',
      );
    }

    if (response.status === 403) {
      throw new Error(
        'Your account is not authorized to access customer Amara.',
      );
    }

    throw new Error(
      'Amara could not complete that response. Your question is saved.',
    );
  }

  return parseAnswer(body);
}

function message(
  previous: AmaraMessage[],
  role: AmaraMessage['role'],
  text: string,
  recommendations: AmaraProduct[] = [],
  sources: string[] = [],
  retryable = false,
): AmaraMessage {
  const last =
    previous[previous.length - 1];

  return {
    id: last ? last.id + 1 : 1,
    role,
    text,
    recommendations,
    sources,
    retryable,
  };
}

function problem(
  error: unknown,
) {
  return error instanceof Error
    ? error.message
    : 'Unable to complete this operation.';
}

/* =====================================================
   SHARED CONVERSATION HOOK
===================================================== */

export function useAmaraSession(
  client: SupabaseClient,
  userId: string,
  publishableKey: string,
) {
  const scope: Scope = {
    client,
    userId,
    publishableKey,
  };

  const current =
    useRef<Conversation | null>(null);

  const preferences =
    useRef<AmaraState>(emptyState());

  const remembered =
    useRef<ScentStyle | null>(null);

  const generation = useRef(0);

  const lock = useRef(false);

  const request =
    useRef<AbortController | null>(null);

  const [history, setHistory] =
    useState<AmaraSummary[]>([]);

  const [nextOffset, setNextOffset] =
    useState<number | null>(null);

  const [active, setActive] =
    useState<Conversation | null>(null);

  const [state, setState] =
    useState<AmaraState>(emptyState());

  const [preferredStyle, setPreferredStyle] =
    useState<ScentStyle | null>(null);

  const [loading, setLoading] =
    useState(true);

  const [busy, setBusy] =
    useState(false);

  const [error, setError] =
    useState('');

  const [memoryWarning, setMemoryWarning] =
    useState('');

  const [ready, setReady] =
    useState(false);

  const [viewScope, setViewScope] =
    useState(scope);

  const ownView =
    viewScope.client === client &&
    viewScope.userId === userId &&
    viewScope.publishableKey === publishableKey;

  function assign(
    conversation: Conversation | null,
    style = remembered.current,
  ) {
    current.current = conversation;

    preferences.current = conversation
      ? conversation.conversation_state
      : emptyState(style);

    setActive(conversation);

    setState(preferences.current);
  }

  useEffect(() => {
    const id = ++generation.current;

    const initialScope: Scope = {
      client,
      userId,
      publishableKey,
    };

    lock.current = true;
    current.current = null;
    remembered.current = null;

    preferences.current = emptyState();

    const valid = () =>
      generation.current === id;

    async function restore() {
      await Promise.resolve();
      if (!valid()) return;

      setViewScope(initialScope);
      setHistory([]);
      setNextOffset(null);
      setActive(null);
      setState(emptyState());
      setPreferredStyle(null);
      setLoading(true);
      setBusy(false);
      setReady(false);
      setError('');
      setMemoryWarning('');

      try {
        const results =
          await Promise.allSettled([
            readHistory(initialScope),

            readPreference(initialScope),
          ]);

        if (!valid()) return;

        const [saved, memory] = results;

        if (memory.status === 'fulfilled') {
          remembered.current = memory.value;

          setPreferredStyle(memory.value);
        } else {
          setMemoryWarning(
            'Saved preferences could not be loaded.',
          );
        }

        if (saved.status === 'rejected') {
          throw saved.reason;
        }

        setHistory(saved.value.rows);

        setNextOffset(
          saved.value.nextOffset,
        );

        const latest =
          saved.value.rows[0];

        const conversation = latest
          ? await readConversation(
              initialScope,
              latest.id,
            )
          : null;

        if (!valid()) return;

        current.current = conversation;

        preferences.current = conversation
          ? conversation.conversation_state
          : emptyState(remembered.current);

        setActive(conversation);

        setState(preferences.current);

        setReady(true);

      } catch (issue) {
        if (valid()) {
          setError(problem(issue));
        }
      } finally {
        if (valid()) {
          lock.current = false;
          setLoading(false);
        }
      }
    }

    void restore();

    return () => {
      generation.current = id + 1;

      request.current?.abort();

      request.current = null;

      lock.current = false;
    };
  }, [
    client,
    userId,
    publishableKey,
  ]);

  async function run<T>(
    operation: (
      valid: () => boolean,
    ) => Promise<T>,
  ): Promise<T | undefined> {
    if (!ownView || lock.current) return;

    lock.current = true;

    const id = generation.current;

    const valid = () =>
      generation.current === id;

    setBusy(true);
    setError('');

    try {
      return await operation(valid);

    } catch (issue) {
      if (valid()) {
        setError(problem(issue));
      }

      return undefined;

    } finally {
      if (valid()) {
        lock.current = false;
        setBusy(false);
      }
    }
  }

  function rememberSummary(
    conversation: Conversation,
  ) {
    const summary =
      parseSummary(conversation);

    setHistory(items => [
      summary,

      ...items.filter(
        item => item.id !== summary.id,
      ),
    ]);
  }

  async function refreshHistory() {
    await run(async valid => {
      const result =
        await readHistory(scope);

      if (!valid()) return;

      setHistory(result.rows);

      setNextOffset(result.nextOffset);

      if (!ready) {
        const first = result.rows[0];

        const conversation = first
          ? await readConversation(
              scope,
              first.id,
            )
          : null;

        if (!valid()) return;

        assign(conversation);
        setReady(true);
      }
    });
  }

  async function loadMore() {
    if (nextOffset === null) return;

    const offset = nextOffset;

    await run(async valid => {
      const result =
        await readHistory(scope, offset);

      if (!valid()) return;

      setHistory(items =>
        Array.from(
          new Map(
            [...items, ...result.rows]
              .map(item => [item.id, item]),
          ).values(),
        ),
      );

      setNextOffset(result.nextOffset);
    });
  }

  async function openConversation(
    id: string,
  ) {
    await run(async valid => {
      const conversation =
        await readConversation(scope, id);

      if (!valid()) return;

      assign(conversation);
      setReady(true);
    });
  }

  function newConversation() {
    if (
      !ownView ||
      lock.current ||
      !ready
    ) {
      return;
    }

    // Starting a new chat never deletes old chats.

    assign(null);

    setError('');
  }

  async function deleteConversation(
    id: string,
  ) {
    if (!UUID.test(id)) return;

    await run(async valid => {
      await sessionFor(scope);

      const result = await bounded(signal =>
        client
          .from(HISTORY_TABLE)
          .delete()
          .eq('user_id', userId)
          .eq('id', id)
          .select('id')
          .abortSignal(signal)
          .maybeSingle(),
      );

      if (result.error || !result.data) {
        throw new Error(
          'Unable to delete this conversation.',
        );
      }

      if (!valid()) return;

      setHistory(items =>
        items.filter(item => item.id !== id),
      );

      if (current.current?.id === id) {
        assign(null);
      }
    });
  }

  async function forgetPreference() {
    await run(async valid => {
      await sessionFor(scope);

      const result = await bounded(signal =>
        client
          .from(MEMORY_TABLE)
          .delete()
          .eq('user_id', userId)
          .abortSignal(signal),
      );

      if (result.error) {
        throw new Error(
          'Unable to clear your saved preference.',
        );
      }

      if (!valid()) return;

      remembered.current = null;

      setPreferredStyle(null);

      setMemoryWarning('');

      if (!current.current) {
        assign(null, null);
      }
    });
  }

  async function rememberPreference() {
    const style = preferences.current.style;

    if (!style || preferences.current.exclusion) {
      return;
    }

    await run(async valid => {
      await writePreference(scope, style);

      if (!valid()) return;

      remembered.current = style;

      setPreferredStyle(style);

      setMemoryWarning('');
    });
  }

  async function send(
    input: string,
    retry = false,
  ): Promise<boolean> {
    const question = input.trim();

    if (
      !ready ||
      question.length < 1 ||
      question.length > 500
    ) {
      setError(
        'Enter a message between 1 and 500 characters.',
      );

      return false;
    }

    let accepted = false;

    await run(async valid => {
      const previous = current.current;

      let messages =
        previous?.messages ?? [];

      if (retry) {
        const last =
          messages[messages.length - 1];

        if (
          last?.role === 'amara' &&
          last.retryable
        ) {
          messages = messages.slice(0, -1);
        }

        const unanswered =
          messages[messages.length - 1];

        if (
          unanswered?.role !== 'customer' ||
          unanswered.text !== question
        ) {
          throw new Error(
            'There is no pending question to retry.',
          );
        }
      } else {
        messages = [
          ...messages,

          message(
            messages,
            'customer',
            question,
          ),
        ];
      }

      // Save the question BEFORE contacting the AI.
      // A failed inference cannot erase it.

      const saved =
        await persistConversation(
          scope,
          previous,
          messages,
          preferences.current,
        );

      if (!valid()) return;

      accepted = true;

      assign(saved);

      rememberSummary(saved);

      const controller =
        new AbortController();

      request.current = controller;

      const timeout = setTimeout(
        () => controller.abort(),
        40000,
      );

      try {
        const answer =
          await requestAmara(
            scope,
            question,
            saved,
            controller.signal,
          );

        if (
          !valid() ||
          controller.signal.aborted
        ) {
          return;
        }

        await sessionFor(scope);

        if (!valid()) return;

        const reply = message(
          messages,
          'amara',
          answer.answer,
          answer.recommendations,
          answer.sources,
          answer.route === 'catalogue_unavailable',
        );

        const completed =
          await persistConversation(
            scope,
            saved,
            [...messages, reply],
            answer.state,
          );

        if (!valid()) return;

        assign(completed);

        rememberSummary(completed);

        // Remember explicitly expressed preferences.
        // Do not permanently save incidental budgets.

        const explicitPreference =
          /\b(i prefer|i like|i love|my favou?rite|remember my|remember that)\b/i
            .test(question);

        if (
          explicitPreference &&
          answer.state.style &&
          !answer.state.exclusion
        ) {
          try {
            await writePreference(
              scope,
              answer.state.style,
            );

            if (valid()) {
              remembered.current =
                answer.state.style;

              setPreferredStyle(
                answer.state.style,
              );

              setMemoryWarning('');
            }
          } catch {
            if (valid()) {
              setMemoryWarning(
                'Your conversation is saved, but the preference could not be remembered.',
              );
            }
          }
        }

      } finally {
        clearTimeout(timeout);

        if (request.current === controller) {
          request.current = null;
        }
      }
    });

    return accepted;
  }

  const messages =
    ownView ? active?.messages ?? [] : [];

  const last =
    messages[messages.length - 1];

  const preceding =
    messages[messages.length - 2];

  const retryQuestion =
    last?.role === 'customer'
      ? last.text
      : last?.retryable &&
        preceding?.role === 'customer'
        ? preceding.text
        : null;

  return {
    active: ownView ? active : null,
    messages,
    history: ownView ? history : [],
    state: ownView ? state : emptyState(),
    preferredStyle: ownView ? preferredStyle : null,

    loading: !ownView || loading,
    busy: ownView && busy,
    ready: ownView && ready,
    error: ownView ? error : '',
    memoryWarning: ownView ? memoryWarning : '',

    hasMore: ownView && nextOffset !== null,

    retryQuestion,

    send,

    retry: () =>
      retryQuestion
        ? send(retryQuestion, true)
        : Promise.resolve(false),

    newConversation,
    openConversation,
    deleteConversation,
    refreshHistory,
    loadMore,
    rememberPreference,
    forgetPreference,
  };
}

export function formatAmaraPrice(
  minor: number,
) {
  return new Intl.NumberFormat(
    'en-NG',
    {
      style: 'currency',
      currency: 'NGN',
      maximumFractionDigits: 2,
    },
  ).format(minor / 100);
}
