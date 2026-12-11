'use client';

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';

import {
  ArrowUp,
  BarChart3,
  Boxes,
  Bot,
  LoaderCircle,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  Trash2,
  RotateCcw,
} from 'lucide-react';

import {
  askOwnerAmara,
  type AmaraScope,
  type AmaraResult,
  type AmaraHistoryTurn,
} from './actions';

/* =====================================================
   GOLDEN ROSE INTELLIGENCE — AMARA

   Owner-only conversational business assistant.

   Supports:
   - General business assistance
   - Live inventory analysis
   - Financial reporting
   - Contextual follow-up questions
   - Reporting period isolation
   - Failed question recovery
   - Conversation clearing
   - Request concurrency protection
   - Responsive desktop and mobile layouts
===================================================== */

type Exchange = {
  id: number;
  question: string;
  scope: AmaraScope;
  days: number;
  result?: AmaraResult;
};

const MAX_QUESTION_LENGTH = 1200;
const MAX_VISIBLE_EXCHANGES = 20;
const MAX_HISTORY_TURNS = 3;
const MAX_HISTORY_QUESTION_LENGTH = 300;
const MAX_HISTORY_ANSWER_LENGTH = 700;
const MAX_CONTEXT_BYTES = 8000;

const SOURCES = [
  {
    id: 'general',
    label: 'Business assistant',
    Icon: MessageCircle,

    questions: [
      'How should I review a WhatsApp order before requesting payment?',
      'How can I manage my staff permissions?',
      'Explain how invoice payment verification works.',
      'Explain how physical stocktaking and inventory adjustment approvals work.',
      'How should I reconcile cashier shifts?',
      'Explain the returns and refund approval process.',
    ],
  },

  {
    id: 'inventory',
    label: 'Inventory analysis',
    Icon: Boxes,

    questions: [
      'Summarize my current recorded inventory.',
      'What is the difference between reserved and available stock?',
      'Are there missing inventory balances or costs?',
      'How can I identify products that need replenishment?',
    ],
  },

  {
    id: 'finance',
    label: 'Financial analysis',
    Icon: BarChart3,

    questions: [
      'Summarize my completed POS sales.',
      'Explain my outstanding invoice balances.',
      'Compare my recorded expenses and purchasing commitments.',
      'What are the limitations of my current financial reports?',
    ],
  },
] as const;

const card =
  'rounded-2xl border border-gr-border bg-gr-surface p-4 sm:p-6';

const control =
  'rounded-xl border border-gr-border bg-gr-surface-alt px-4 py-3 text-sm text-gr-text';

function formatTimestamp(
  value: string,
) {
  const date = new Date(value);

  if (
    !Number.isFinite(
      date.getTime(),
    )
  ) {
    return 'Time unavailable';
  }

  return new Intl.DateTimeFormat(
    'en-NG',
    {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Africa/Lagos',
    },
  ).format(date);
}

function sourceLabel(
  scope: AmaraScope,
) {
  return (
    SOURCES.find(
      item => item.id === scope,
    )?.label ?? scope
  );
}

function periodLabel(
  days: number,
) {
  switch (days) {
    case 1:
      return 'Today';

    case 7:
      return 'Last 7 days';

    case 30:
      return 'Last 30 days';

    case 365:
      return 'Last 365 days';

    default:
      return `${days} days`;
  }
}

/* =====================================================
   CONVERSATION CONTEXT

   Previous answers are supplied as bounded dialogue,
   not as authoritative business information.

   Only successful exchanges from the matching
   data source and reporting period are retained.

   The deployed server independently validates
   every conversation turn.
===================================================== */

function buildHistory(
  messages: Exchange[],
  scope: AmaraScope,
  days: number,
  question: string,
): AmaraHistoryTurn[] {
  const history: AmaraHistoryTurn[] = [];

  for (
    let index = messages.length - 1;
    index >= 0 &&
    history.length < MAX_HISTORY_TURNS;
    index--
  ) {
    const message = messages[index];

    if (
      message.scope !== scope ||
      message.days !== days
    ) {
      break;
    }

    if (!message.result?.ok) {
      continue;
    }

    const turn: AmaraHistoryTurn = {
      question:
        message.question.slice(
          0,
          MAX_HISTORY_QUESTION_LENGTH,
        ).trim(),

      answer:
        message.result.answer.slice(
          0,
          MAX_HISTORY_ANSWER_LENGTH,
        ).trim(),
    };

    if (
      !turn.question ||
      !turn.answer
    ) {
      continue;
    }

    const candidate = [
      turn,
      ...history,
    ];

    const payload = JSON.stringify({
      question,
      scope,
      days,
      history: candidate,
    });

    const bytes =
      new TextEncoder().encode(
        payload,
      ).length;

    if (bytes > MAX_CONTEXT_BYTES) {
      break;
    }

    history.unshift(turn);
  }

  return history;
}

/* =====================================================
   MAIN ASSISTANT
===================================================== */

export default function AssistantClient({
  ownerName,
}: {
  ownerName: string;
}) {
  const [scope, setScope] =
    useState<AmaraScope>(
      'general',
    );

  const [days, setDays] =
    useState(30);

  const [question, setQuestion] =
    useState('');

  const [messages, setMessages] =
    useState<Exchange[]>([]);

  const [busy, setBusy] =
    useState(false);

  const sequence =
    useRef(0);

  const generation =
    useRef(0);

  const inFlight =
    useRef(false);

  const bottom =
    useRef<HTMLDivElement>(null);

  const input =
    useRef<HTMLTextAreaElement>(null);

  /*
   * Invalidate unfinished requests when the
   * component is unmounted.
   */

  useEffect(() => {
    generation.current += 1;

    return () => {
      generation.current += 1;
      inFlight.current = false;
    };
  }, []);

  /*
   * Keep the latest conversation exchange visible.
   */

  useEffect(() => {
    if (messages.length) {
      bottom.current?.scrollIntoView({
        behavior: 'auto',
        block: 'nearest',
      });
    }
  }, [messages]);

  /*
   * Return focus to the question field after
   * each completed request.
   */

  useEffect(() => {
    if (!busy && messages.length) {
      input.current?.focus();
    }
  }, [
    busy,
    messages.length,
  ]);

  const activeSource =
    SOURCES.find(
      item => item.id === scope,
    ) ?? SOURCES[0];

  /* ===================================================
     SEND QUESTION
  =================================================== */

  async function ask(
    suppliedQuestion?: string,
  ) {
    const value =
      (
        suppliedQuestion ??
        question
      ).trim();

    if (
      !value ||
      value.length > MAX_QUESTION_LENGTH ||
      inFlight.current
    ) {
      return;
    }

    const id =
      ++sequence.current;

    const currentGeneration =
      generation.current;

    const requestedScope =
      scope;

    const requestedDays =
      days;

    const history =
      buildHistory(
        messages,
        requestedScope,
        requestedDays,
        value,
      );

    /*
     * Lock synchronously to prevent duplicate
     * submissions before React renders.
     */

    inFlight.current = true;

    setBusy(true);
    setQuestion('');

    setMessages(previous => [
      ...previous.slice(
        -(MAX_VISIBLE_EXCHANGES - 1),
      ),

      {
        id,
        question: value,
        scope: requestedScope,
        days: requestedDays,
      },
    ]);

    try {
      const result =
        await askOwnerAmara({
          question: value,
          scope: requestedScope,
          days: requestedDays,
          history,
        });

      /*
       * Ignore responses belonging to a previous
       * conversation or an unmounted component.
       */

      if (
        generation.current ===
        currentGeneration
      ) {
        setMessages(previous =>
          previous.map(message =>
            message.id === id
              ? {
                  ...message,
                  result,
                }
              : message,
          ),
        );
      }

    } catch {
      if (
        generation.current ===
        currentGeneration
      ) {
        setMessages(previous =>
          previous.map(message =>
            message.id === id
              ? {
                  ...message,

                  result: {
                    ok: false,

                    message:
                      'The assistant could not complete your request. Restore your question and try again.',
                  },
                }
              : message,
          ),
        );
      }

    } finally {
      if (
        generation.current ===
        currentGeneration
      ) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }

  function submit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    void ask();
  }

  /* ===================================================
     CONVERSATION MANAGEMENT
  =================================================== */

  function clearConversation() {
    if (inFlight.current) {
      return;
    }

    generation.current += 1;
    sequence.current = 0;

    setMessages([]);
    setQuestion('');

    input.current?.focus();
  }

  function restoreQuestion(
    message: Exchange,
  ) {
    if (inFlight.current) {
      return;
    }

    setScope(message.scope);
    setDays(message.days);
    setQuestion(message.question);

    input.current?.focus();
  }

  function selectSource(
    nextScope: AmaraScope,
  ) {
    if (inFlight.current) {
      return;
    }

    setScope(nextScope);
  }

  function selectPeriod(
    nextDays: number,
  ) {
    if (
      inFlight.current ||
      ![1, 7, 30, 365].includes(
        nextDays,
      )
    ) {
      return;
    }

    setDays(nextDays);
  }

  /* ===================================================
     USER INTERFACE
  =================================================== */

  return (
    <div className="mx-auto grid w-full min-w-0 max-w-6xl gap-5">

      {/* =================================================
          ASSISTANT HEADER
      ================================================= */}

      <header className={card}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">

            <div className="grid size-14 shrink-0 place-items-center rounded-2xl border border-gr-border bg-gr-surface-alt">
              <Sparkles size={26} />
            </div>

            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-gr-muted">
                Golden Rose Intelligence
              </p>

              <h1 className="mt-1 text-2xl font-semibold sm:text-3xl">
                Amara
              </h1>

              <p className="mt-1 text-sm text-gr-muted">
                Your business assistant
              </p>
            </div>

          </div>

          <span className="inline-flex items-center gap-2 rounded-full border border-gr-border px-3 py-2 text-xs">
            <ShieldCheck size={16} />

            Owner access
          </span>
        </div>

        <p className="mt-5 text-sm leading-6 text-gr-muted">
          Welcome
          {ownerName
            ? `, ${ownerName}`
            : ''}.

          {' '}

          Ask Amara about your business operations,
          inventory and recorded financial information.
          Continue with related follow-up questions
          without having to repeat your previous request.
        </p>
      </header>

      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">

        {/* ===============================================
            LEFT SIDEBAR
        =============================================== */}

        <aside className="grid min-w-0 gap-4">

          {/* DATA SOURCE */}

          <section className={card}>
            <h2 className="mb-4 font-semibold">
              Data source
            </h2>

            <div className="grid gap-2">
              {SOURCES.map(source => (
                <button
                  key={source.id}
                  type="button"
                  disabled={busy}
                  aria-pressed={
                    scope === source.id
                  }
                  onClick={() =>
                    selectSource(
                      source.id,
                    )
                  }
                  className={[
                    control,

                    'flex items-center gap-3 text-left',

                    scope === source.id
                      ? 'ring-2 ring-current'
                      : '',

                    busy
                      ? 'cursor-not-allowed opacity-60'
                      : '',
                  ].join(' ')}
                >
                  <source.Icon
                    size={18}
                    className="shrink-0"
                  />

                  <span>
                    {source.label}
                  </span>
                </button>
              ))}
            </div>

            {scope === 'finance' && (
              <label className="mt-5 grid gap-2 text-sm">

                Reporting period

                <select
                  className={control}
                  disabled={busy}
                  value={days}
                  onChange={event =>
                    selectPeriod(
                      Number(
                        event.target.value,
                      ),
                    )
                  }
                >
                  <option value={1}>
                    Today
                  </option>

                  <option value={7}>
                    Last 7 days
                  </option>

                  <option value={30}>
                    Last 30 days
                  </option>

                  <option value={365}>
                    Last 365 days
                  </option>
                </select>
              </label>
            )}

            <p className="mt-4 text-xs leading-5 text-gr-muted">
              Follow-up context is limited to recent
              questions from the matching data source
              and reporting period.

              Current business reports are retrieved
              independently for each new request.
            </p>
          </section>

          {/* SUGGESTED QUESTIONS */}

          <section className={card}>
            <h2 className="mb-3 font-semibold">
              Suggested questions
            </h2>

            <div className="grid gap-2">
              {activeSource.questions.map(item => (
                <button
                  key={item}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    void ask(item);
                  }}
                  className={[
                    control,

                    'text-left leading-5',

                    busy
                      ? 'cursor-not-allowed opacity-60'
                      : '',
                  ].join(' ')}
                >
                  {item}
                </button>
              ))}
            </div>
          </section>

          {/* BUSINESS PRIVACY */}

          <section className={card}>
            <div className="flex items-center gap-2">
              <ShieldCheck size={18} />

              <h2 className="font-semibold">
                Business privacy
              </h2>
            </div>

            <p className="mt-3 text-xs leading-6 text-gr-muted">
              Amara has read-only access to approved
              aggregate reports.

              It cannot change inventory, issue invoices,
              approve refunds or confirm payments.
            </p>

            <p className="mt-2 text-xs leading-6 text-gr-muted">
              Do not enter passwords, customer personal
              information, payment credentials or
              confidential account details.
            </p>

            <p className="mt-2 text-xs leading-6 text-gr-muted">
              Recent conversation context is retained
              within this page session and supplied
              with related follow-up requests.

              It is not a permanent conversation archive.
            </p>

            <p className="mt-2 text-xs leading-6 text-gr-muted">
              Operational Amara is available exclusively
              to authorized business owners.
            </p>
          </section>

        </aside>

        {/* ===============================================
            MAIN CONVERSATION PANEL
        =============================================== */}

        <section className={`${card} grid min-w-0 gap-4`}>

          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-gr-border pb-4">

            <div>
              <h2 className="font-semibold">
                Live assistant
              </h2>

              <p className="mt-1 text-xs text-gr-muted">
                {activeSource.label}

                {scope === 'finance'
                  ? ` · ${periodLabel(days)}`
                  : ''}
              </p>
            </div>

            <button
              type="button"
              disabled={
                busy ||
                !messages.length
              }
              onClick={
                clearConversation
              }
              className={`${control} inline-flex items-center gap-2 disabled:cursor-not-allowed disabled:opacity-50`}
            >
              <Trash2 size={16} />

              New conversation
            </button>

          </header>

          {/* CONVERSATION HISTORY */}

          <div
            role="log"
            aria-label="Amara conversation"
            aria-live="polite"
            aria-relevant="additions text"
            className="grid min-h-[300px] max-h-[60vh] min-w-0 content-start gap-5 overflow-y-auto overscroll-contain py-2"
          >

            {/* EMPTY CONVERSATION */}

            {!messages.length && (
              <div className="grid place-items-center gap-4 px-4 py-12 text-center">

                <Bot size={42} />

                <h3 className="text-xl font-semibold">
                  How can I help you today?
                </h3>

                <p className="max-w-md text-sm leading-6 text-gr-muted">
                  Choose a suggested question or ask
                  about Golden Rose&apos;s business
                  operations, stock management or
                  recorded financial performance.
                </p>

                <p className="max-w-md text-xs leading-5 text-gr-muted">
                  You can ask related follow-up questions
                  after receiving your first answer.
                </p>

              </div>
            )}

            {/* MESSAGE EXCHANGES */}

            {messages.map(message => (
              <article
                key={message.id}
                className="grid min-w-0 gap-3"
              >

                {/* OWNER QUESTION */}

                <div className="ml-auto max-w-[90%] whitespace-pre-wrap break-words rounded-2xl rounded-tr-sm border border-gr-border bg-gr-surface-alt p-4 text-sm">

                  <p>
                    {message.question}
                  </p>

                  <p className="mt-3 text-xs text-gr-muted">

                    {sourceLabel(
                      message.scope,
                    )}

                    {message.scope === 'finance'
                      ? ` · ${periodLabel(message.days)}`
                      : ''}

                  </p>

                </div>

                {/* AMARA RESPONSE */}

                <div className="grid min-w-0 gap-2">

                  <div className="flex items-center gap-2">
                    <Sparkles size={17} />

                    <strong className="text-sm">
                      Amara
                    </strong>
                  </div>

                  {!message.result ? (

                    /* LOADING */

                    <div
                      role="status"
                      className="flex items-center gap-3 text-sm text-gr-muted"
                    >
                      <LoaderCircle
                        size={18}
                        className="animate-spin"
                      />

                      Checking your request…
                    </div>

                  ) : message.result.ok ? (

                    /* SUCCESSFUL RESPONSE */

                    <>
                      <p className="whitespace-pre-wrap break-words text-sm leading-7">
                        {message.result.answer}
                      </p>

                      <div className="rounded-xl border border-gr-border p-3 text-xs leading-5 text-gr-muted">

                        <p>
                          Source:{' '}

                          {message.result.source}
                        </p>

                        <p className="mt-1">
                          As of{' '}

                          {formatTimestamp(
                            message.result.asOf,
                          )}
                        </p>

                      </div>
                    </>

                  ) : (

                    /* FAILED RESPONSE */

                    <div className="grid min-w-0 gap-3">

                      <p
                        role="alert"
                        className="rounded-xl border border-gr-border p-3 text-sm leading-6"
                      >
                        {message.result.message}
                      </p>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          restoreQuestion(
                            message,
                          )
                        }
                        className={`${control} inline-flex items-center gap-2 justify-self-start disabled:opacity-50`}
                      >
                        <RotateCcw size={15} />

                        Restore question
                      </button>

                    </div>
                  )}

                </div>

              </article>
            ))}

            <div ref={bottom} />

          </div>

          {/* =============================================
              QUESTION COMPOSER
          ============================================= */}

          <form
            onSubmit={submit}
            aria-busy={busy}
            className="grid gap-3 border-t border-gr-border pt-4"
          >

            <label
              htmlFor="amara-question"
              className="text-sm font-medium"
            >
              Ask Amara
            </label>

            <div className="flex min-w-0 items-end gap-2">

              <textarea
                ref={input}
                id="amara-question"
                value={question}
                onChange={event =>
                  setQuestion(
                    event.target.value,
                  )
                }
                maxLength={
                  MAX_QUESTION_LENGTH
                }
                rows={3}
                disabled={busy}
                placeholder={
                  messages.length
                    ? 'Ask a follow-up question…'
                    : 'Ask about your business…'
                }
                className={`${control} min-w-0 flex-1 resize-y disabled:opacity-60`}
                required
              />

              <button
                type="submit"
                disabled={
                  busy ||
                  !question.trim()
                }
                aria-label="Send question"
                className="grid size-12 shrink-0 place-items-center rounded-xl border border-gr-border bg-gr-surface-alt disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? (
                  <LoaderCircle
                    size={20}
                    className="animate-spin"
                  />
                ) : (
                  <ArrowUp size={21} />
                )}
              </button>

            </div>

            <div className="flex flex-wrap justify-between gap-2 text-xs text-gr-muted">

              <span>
                AI responses may contain mistakes.
                Verify important financial decisions
                against the original business records.
              </span>

              <span>
                {question.length}
                /{MAX_QUESTION_LENGTH}
              </span>

            </div>

            {messages.length > 0 && (
              <p className="text-xs leading-5 text-gr-muted">
                Recent matching conversation turns are
                included automatically with follow-up
                questions.

                Start a new conversation to clear
                the current context.
              </p>
            )}

          </form>

        </section>

      </div>

    </div>
  );
}