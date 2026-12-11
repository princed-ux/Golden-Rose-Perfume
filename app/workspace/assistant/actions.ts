'use server';

import {
  getStaffAccess,
} from '@/src/lib/golden-rose/staff';

import {
  getSupabaseConfig,
} from '@/src/lib/supabase/config';

export type AmaraScope =
  | 'general'
  | 'finance'
  | 'inventory';

export type AmaraHistoryTurn = {
  question: string;
  answer: string;
};

export type AmaraAnswer = {
  ok: true;
  answer: string;
  source: string;
  scope: AmaraScope;
  asOf: string;
};

export type AmaraResult =
  | AmaraAnswer
  | {
      ok: false;
      message: string;
    };

const SCOPES = new Set([
  'general',
  'finance',
  'inventory',
]);

const PERIODS = new Set([
  1,
  7,
  30,
  365,
]);

const MAX_QUESTION_LENGTH = 1200;
const MAX_HISTORY_TURNS = 3;
const MAX_HISTORY_QUESTION_LENGTH = 300;
const MAX_HISTORY_ANSWER_LENGTH = 700;
const MAX_REQUEST_BYTES = 8192;

function failure(
  message: string,
): AmaraResult {
  return {
    ok: false,
    message,
  };
}

function record(
  value: unknown,
): value is Record<string, unknown> {
  return Boolean(
    value &&
    typeof value === 'object' &&
    !Array.isArray(value),
  );
}

/* =====================================================
   GOLDEN ROSE — CONVERSATION CONTEXT

   Conversation history is untrusted dialogue.

   Previous answers must never replace current
   verified business reports.

   These limits match the deployed Amara
   Edge Function conversation contract.
===================================================== */

function validateHistory(
  value: unknown,
): AmaraHistoryTurn[] {
  if (value === undefined) {
    return [];
  }

  if (
    !Array.isArray(value) ||
    value.length > MAX_HISTORY_TURNS
  ) {
    throw new Error(
      'Invalid conversation history.',
    );
  }

  return value.map(turn => {
    if (
      !record(turn) ||
      typeof turn.question !== 'string' ||
      typeof turn.answer !== 'string' ||
      !turn.question.trim() ||
      !turn.answer.trim() ||
      turn.question.length >
        MAX_HISTORY_QUESTION_LENGTH ||
      turn.answer.length >
        MAX_HISTORY_ANSWER_LENGTH
    ) {
      throw new Error(
        'Invalid conversation turn.',
      );
    }

    return {
      question: turn.question.trim(),
      answer: turn.answer.trim(),
    };
  });
}

/* =====================================================
   GOLDEN ROSE — LIVE OWNER AMARA

   Authentication and permission checks are repeated
   server-side.

   No privileged keys or staff access tokens are
   returned to the browser.

   Amara retains bounded contextual follow-ups,
   while retrieving current authorized business
   reports for every request.
===================================================== */

export async function askOwnerAmara(
  input: unknown,
): Promise<AmaraResult> {
  if (!record(input)) {
    return failure(
      'Invalid assistant request.',
    );
  }

  const question =
    typeof input.question === 'string'
      ? input.question.trim()
      : '';

  const scope = input.scope;
  const days = input.days;

  if (
    !question ||
    question.length > MAX_QUESTION_LENGTH
  ) {
    return failure(
      'Enter a question of up to 1,200 characters.',
    );
  }

  if (
    typeof scope !== 'string' ||
    !SCOPES.has(scope)
  ) {
    return failure(
      'Choose a valid assistant data source.',
    );
  }

  if (
    typeof days !== 'number' ||
    !PERIODS.has(days)
  ) {
    return failure(
      'Choose a valid reporting period.',
    );
  }

  let history: AmaraHistoryTurn[];

  try {
    history = validateHistory(
      input.history,
    );
  } catch {
    return failure(
      'Invalid conversation history. Start a new conversation.',
    );
  }

  const payload = JSON.stringify({
    question,
    scope,
    days,
    history,
  });

  const requestBytes =
    new TextEncoder().encode(
      payload,
    ).length;

  if (
    requestBytes > MAX_REQUEST_BYTES
  ) {
    return failure(
      'Conversation context is too large. Start a new conversation.',
    );
  }

  try {
    const staff =
      await getStaffAccess();

    if ('reason' in staff) {
      return failure(
        'Your owner session could not be verified. Sign in again.',
      );
    }

    if (staff.role !== 'owner') {
      return failure(
        'Live Amara is available only to business owners.',
      );
    }

    const {
      url,
      publishableKey,
    } = getSupabaseConfig();

    const endpoint = new URL(
      'functions/v1/amara',
      url.replace(/\/?$/, '/'),
    );

    const response = await fetch(
      endpoint,
      {
        method: 'POST',

        headers: {
          Authorization:
            `Bearer ${staff.token}`,

          apikey:
            publishableKey,

          Accept:
            'application/json',

          'Content-Type':
            'application/json',
        },

        body: payload,

        cache: 'no-store',

        redirect: 'error',

        signal:
          AbortSignal.timeout(
            35_000,
          ),
      },
    );

    const data: unknown =
      await response
        .json()
        .catch(() => null);

    if (response.status === 401) {
      return failure(
        'Your session expired. Sign in again.',
      );
    }

    if (response.status === 403) {
      return failure(
        'Your account is not authorized to access Amara.',
      );
    }

    if (response.status === 429) {
      return failure(
        'Too many requests. Try again shortly.',
      );
    }

    if (!response.ok) {
      if (
        record(data) &&
        typeof data.error === 'string'
      ) {
        if (
          data.error ===
          'Live Amara is not enabled. Ask the owner to configure the AI service.'
        ) {
          return failure(
            'Live Amara has not been enabled in the server configuration.',
          );
        }

        if (
          data.error ===
          'Amara is temporarily rate limited.'
        ) {
          return failure(
            'Amara is temporarily rate limited. Try again shortly.',
          );
        }

        if (
          data.error ===
          'Your financial report could not be verified.'
        ) {
          return failure(
            'Your financial report could not be verified. No financial figures have been generated.',
          );
        }

        if (
          data.error ===
          'Your inventory report could not be verified.'
        ) {
          return failure(
            'Your inventory report could not be verified. No inventory figures have been generated.',
          );
        }
      }

      return failure(
        'Amara could not complete your request. Try again.',
      );
    }

    if (
      !record(data) ||
      data.ok !== true ||
      typeof data.answer !== 'string' ||
      !data.answer.trim() ||
      data.answer.length > 12000 ||
      typeof data.source !== 'string' ||
      !data.source.trim() ||
      data.source.length > 1000 ||
      data.scope !== scope ||
      typeof data.asOf !== 'string' ||
      !Number.isFinite(
        Date.parse(data.asOf),
      )
    ) {
      return failure(
        'Amara returned an incomplete response.',
      );
    }

    /*
     * Reverify the owner before returning generated
     * business information.
     *
     * An employee whose access changed during the
     * request must not receive the resulting answer.
     */

    const current =
      await getStaffAccess();

    if (
      'reason' in current ||
      current.role !== 'owner' ||
      current.userId !== staff.userId
    ) {
      return failure(
        'Your owner session changed. Sign in again.',
      );
    }

    return {
      ok: true,

      answer: data.answer,

      source: data.source,

      scope:
        scope as AmaraScope,

      asOf: data.asOf,
    };

  } catch (error) {
    if (
      error instanceof Error &&
      (
        error.name === 'TimeoutError' ||
        error.name === 'AbortError'
      )
    ) {
      return failure(
        'Amara could not complete the request within the allowed time. Try a shorter question.',
      );
    }

    /*
     * Never expose internal errors, access tokens,
     * provider credentials or confidential reports.
     */

    return failure(
      'Unable to connect to live Amara. Try again.',
    );
  }
}