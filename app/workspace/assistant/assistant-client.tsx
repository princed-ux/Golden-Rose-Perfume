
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
} from 'lucide-react';

import {
  askOwnerAmara,
  type AmaraScope,
  type AmaraResult,
} from './actions';

type Exchange = {
  id: number;
  question: string;
  scope: AmaraScope;
  result?: AmaraResult;
};

const SOURCES = [
  {
    id: 'general',
    label: 'Business assistant',
    Icon: MessageCircle,

    questions: [
      'How should I review a WhatsApp order before requesting payment?',
      'How can I manage my staff permissions?',
      'Explain how invoice payment verification works.',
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
    ],
  },
] as const;

const card =
  'rounded-2xl border border-gr-border bg-gr-surface p-4 sm:p-6';

const control =
  'rounded-xl border border-gr-border bg-gr-surface-alt px-4 py-3 text-sm text-gr-text';

function formatTimestamp(value: string) {
  return new Intl.DateTimeFormat(
    'en-NG',
    {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Africa/Lagos',
    },
  ).format(new Date(value));
}

export default function AssistantClient({
  ownerName,
}: {
  ownerName: string;
}) {
  const [scope, setScope] =
    useState<AmaraScope>('general');

  const [days, setDays] =
    useState(30);

  const [question, setQuestion] =
    useState('');

  const [messages, setMessages] =
    useState<Exchange[]>([]);

  const [busy, setBusy] =
    useState(false);

  const sequence = useRef(0);

  const generation = useRef(0);

  const inFlight = useRef(false);

  const bottom =
    useRef<HTMLDivElement>(null);

  useEffect(() => {
    return () => {
      generation.current += 1;
    };
  }, []);

  useEffect(() => {
    if (messages.length) {
      bottom.current?.scrollIntoView({
        behavior: 'auto',
        block: 'nearest',
      });
    }
  }, [messages]);

  const activeSource =
    SOURCES.find(item => item.id === scope) ??
    SOURCES[0];

  async function ask(
    suppliedQuestion?: string,
  ) {
    const value =
      (suppliedQuestion ?? question).trim();

    if (
      !value ||
      value.length > 1200 ||
      inFlight.current
    ) {
      return;
    }

    const id = ++sequence.current;

    const currentGeneration =
      generation.current;

    const requestedScope = scope;

    inFlight.current = true;

    setBusy(true);
    setQuestion('');

    setMessages(previous => [
      ...previous.slice(-19),

      {
        id,
        question: value,
        scope: requestedScope,
      },
    ]);

    try {
      const result = await askOwnerAmara({
        question: value,
        scope: requestedScope,
        days,
      });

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
                      'The assistant could not complete your request.',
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

  function clearConversation() {
    if (inFlight.current) return;

    generation.current += 1;

    setMessages([]);
    setQuestion('');
  }

  return (
    <div className="mx-auto grid w-full min-w-0 max-w-6xl gap-5">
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
          Welcome{ownerName ? `, ${ownerName}` : ''}.
          Ask Amara about your business operations,
          inventory and recorded financial information.
        </p>
      </header>

      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
        <aside className="grid min-w-0 gap-4">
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
                    setScope(source.id)
                  }
                  className={[
                    control,

                    'flex items-center gap-3 text-left',

                    scope === source.id
                      ? 'ring-2 ring-current'
                      : '',
                  ].join(' ')}
                >
                  <source.Icon
                    size={18}
                    className="shrink-0"
                  />

                  <span>{source.label}</span>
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
                    setDays(
                      Number(event.target.value),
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
          </section>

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
                  className={`${control} text-left leading-5`}
                >
                  {item}
                </button>
              ))}
            </div>
          </section>

          <section className={card}>
            <div className="flex items-center gap-2">
              <ShieldCheck size={18} />

              <h2 className="font-semibold">
                Business privacy
              </h2>
            </div>

            <p className="mt-3 text-xs leading-6 text-gr-muted">
              Amara has read-only access to approved
              aggregate reports. It cannot change
              inventory, issue invoices or confirm
              payments.
            </p>

            <p className="mt-2 text-xs leading-6 text-gr-muted">
              Do not enter passwords, customer personal
              information or bank credentials.
            </p>
          </section>
        </aside>

        <section className={`${card} grid min-w-0 gap-4`}>
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-gr-border pb-4">
            <div>
              <h2 className="font-semibold">
                Live assistant
              </h2>

              <p className="mt-1 text-xs text-gr-muted">
                {activeSource.label}
              </p>
            </div>

            <button
              type="button"
              disabled={busy || !messages.length}
              onClick={clearConversation}
              className={`${control} inline-flex items-center gap-2 disabled:opacity-50`}
            >
              <Trash2 size={16} />
              Clear
            </button>
          </header>

          <div
            role="log"
            aria-label="Amara conversation"
            aria-live="polite"
            className="grid min-h-[300px] max-h-[60vh] min-w-0 content-start gap-5 overflow-y-auto py-2"
          >
            {!messages.length && (
              <div className="grid place-items-center gap-4 px-4 py-12 text-center">
                <Bot size={42} />

                <h3 className="text-xl font-semibold">
                  How can I help you today?
                </h3>

                <p className="max-w-md text-sm leading-6 text-gr-muted">
                  Choose a suggested question or ask
                  about Golden Rose's business operations.
                </p>
              </div>
            )}

            {messages.map(message => (
              <article
                key={message.id}
                className="grid min-w-0 gap-3"
              >
                <div className="ml-auto max-w-[90%] whitespace-pre-wrap break-words rounded-2xl rounded-tr-sm border border-gr-border bg-gr-surface-alt p-4 text-sm">
                  {message.question}
                </div>

                <div className="grid min-w-0 gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles size={17} />

                    <strong className="text-sm">
                      Amara
                    </strong>
                  </div>

                  {!message.result ? (
                    <div className="flex items-center gap-3 text-sm text-gr-muted">
                      <LoaderCircle
                        size={18}
                        className="animate-spin"
                      />
                      Checking your request…
                    </div>
                  ) : message.result.ok ? (
                    <>
                      <p className="whitespace-pre-wrap break-words text-sm leading-7">
                        {message.result.answer}
                      </p>

                      <div className="rounded-xl border border-gr-border p-3 text-xs leading-5 text-gr-muted">
                        <p>
                          Source: {message.result.source}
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
                    <p
                      role="alert"
                      className="rounded-xl border border-gr-border p-3 text-sm leading-6"
                    >
                      {message.result.message}
                    </p>
                  )}
                </div>
              </article>
            ))}

            <div ref={bottom} />
          </div>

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
                id="amara-question"
                value={question}
                onChange={event =>
                  setQuestion(event.target.value)
                }
                maxLength={1200}
                rows={3}
                disabled={busy}
                placeholder="Ask about your business..."
                className={`${control} min-w-0 flex-1 resize-y`}
                required
              />

              <button
                type="submit"
                disabled={
                  busy ||
                  !question.trim()
                }
                aria-label="Send question"
                className="grid size-12 shrink-0 place-items-center rounded-xl border border-gr-border bg-gr-surface-alt disabled:opacity-50"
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
                Verify important financial decisions.
              </span>

              <span>
                {question.length}/1200
              </span>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}