
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import {
  ApiError,
  type DesktopApi,
  type StaffIdentity,
} from "./api";

type Scope = "general" | "finance" | "inventory";

type Answer = {
  ok: true;
  answer: string;
  source: string;
  scope: Scope;
  asOf: string;
};

type Message = {
  id: number;
  question: string;
  scope: Scope;
  days: number;
  result?: Answer;
  error?: string;
};

type HistoryTurn = {
  question: string;
  answer: string;
};

export interface AmaraLivePanelProps {
  api: DesktopApi;
  staff: StaffIdentity;
}

const scopeLabels: Record<Scope, string> = {
  general: "General assistance",
  finance: "Financial overview",
  inventory: "Current inventory",
};

const prompts: Record<Scope, string[]> = {
  general: [
    "How can I manage my business using Golden Rose?",
    "Explain the stock adjustment approval process.",
    "How should I reconcile cashier shifts?",
  ],

  finance: [
    "Summarize our recorded sales and expenses.",
    "What outstanding invoice balances are recorded?",
    "Explain the limitations of our financial reports.",
  ],

  inventory: [
    "Summarize our current recorded inventory.",
    "How much stock is currently available?",
    "Explain recorded stock and reserved quantities.",
  ],
};

function buildHistory(
  messages: Message[],
  scope: Scope,
  days: number,
  question: string,
) {
  const history: HistoryTurn[] = [];

  // Never mix financial reporting periods or data sources.
  for (
    let index = messages.length - 1;
    index >= 0 && history.length < 3;
    index--
  ) {
    const message = messages[index];

    if (
      message.scope !== scope ||
      message.days !== days
    ) {
      break;
    }

    if (!message.result) continue;

    const turn = {
      question: message.question.slice(0, 300),
      answer: message.result.answer.slice(0, 700),
    };

    const candidate = [turn, ...history];

    const bytes = new TextEncoder().encode(
      JSON.stringify({
        question,
        scope,
        days,
        history: candidate,
      }),
    ).length;

    if (bytes > 8000) break;

    history.unshift(turn);
  }

  return history;
}

function validAnswer(
  result: unknown,
  scope: Scope,
): result is Answer {
  if (
    !result ||
    typeof result !== "object" ||
    Array.isArray(result)
  ) {
    return false;
  }

  const answer = result as Partial<Answer>;

  return (
    answer.ok === true &&
    typeof answer.answer === "string" &&
    Boolean(answer.answer.trim()) &&
    answer.answer.length <= 12000 &&
    typeof answer.source === "string" &&
    answer.source.length <= 1000 &&
    answer.scope === scope &&
    typeof answer.asOf === "string" &&
    Number.isFinite(Date.parse(answer.asOf))
  );
}

export function AmaraLivePanel(
  props: AmaraLivePanelProps,
) {
  if (props.staff.role !== "owner") {
    return <p role="alert">Owner access required.</p>;
  }

  return (
    <OwnerConversation
      key={`${props.staff.id}:${props.staff.role}`}
      {...props}
    />
  );
}

function OwnerConversation({
  api,
  staff,
}: AmaraLivePanelProps) {
  const [scope, setScope] =
    useState<Scope>("general");

  const [days, setDays] =
    useState(30);

  const [question, setQuestion] =
    useState("");

  const [messages, setMessages] =
    useState<Message[]>([]);

  const [busy, setBusy] =
    useState(false);

  const inFlight = useRef(false);
  const generation = useRef(0);
  const nextId = useRef(0);

  const input = useRef<HTMLTextAreaElement>(null);
  const conversation = useRef<HTMLDivElement>(null);

  useEffect(() => {
    generation.current += 1;

    return () => {
      generation.current += 1;
      inFlight.current = false;
    };
  }, []);

  useEffect(() => {
    const element = conversation.current;

    if (element) {
      element.scrollTop = element.scrollHeight;
    }
  }, [messages]);

  async function verifyOwner() {
    const access = await api.verify();

    if (
      access.kind !== "staff" ||
      access.staff.id !== staff.id ||
      access.staff.role !== "owner"
    ) {
      throw new ApiError(
        "Your owner session changed. Sign in again.",
        401,
      );
    }
  }

  async function ask(supplied?: string) {
    const value = (supplied ?? question).trim();

    if (
      staff.role !== "owner" ||
      !value ||
      value.length > 1200 ||
      inFlight.current
    ) {
      return;
    }

    const requestedScope = scope;
    const requestedDays = days;

    const history = buildHistory(
      messages,
      requestedScope,
      requestedDays,
      value,
    );

    const payload = {
      question: value,
      scope: requestedScope,
      days: requestedDays,
      history,
    };

    const current = generation.current;
    const id = ++nextId.current;

    inFlight.current = true;

    setBusy(true);
    setQuestion("");

    setMessages(previous => [
      ...previous.slice(-19),
      {
        id,
        question: value,
        scope: requestedScope,
        days: requestedDays,
      },
    ]);

    try {
      await verifyOwner();

      if (generation.current !== current) return;

      const result = await api.edge<Answer>(
        "amara",
        undefined,
        payload,
      );

      if (!validAnswer(result, requestedScope)) {
        throw new ApiError(
          "Amara returned an incomplete response.",
        );
      }

      await verifyOwner();

      if (generation.current !== current) return;

      setMessages(previous =>
        previous.map(message =>
          message.id === id
            ? { ...message, result }
            : message,
        ),
      );

    } catch (error) {
      if (generation.current !== current) return;

      const detail =
        error instanceof Error
          ? error.message
          : "Amara is temporarily unavailable.";

      setMessages(previous =>
        previous.map(message =>
          message.id === id
            ? { ...message, error: detail }
            : message,
        ),
      );

    } finally {
      if (generation.current === current) {
        inFlight.current = false;
        setBusy(false);
        input.current?.focus();
      }
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void ask();
  }

  function clearConversation() {
    if (inFlight.current) return;

    setMessages([]);
    setQuestion("");
    nextId.current = 0;
    input.current?.focus();
  }

  return (
    <section
      className="panel"
      aria-label="Amara AI"
      style={{
        display: "grid",
        gap: 16,
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
        }}
      >
        <img
          src="/amara-avatar.png"
          width={56}
          height={56}
          alt=""
          style={{
            borderRadius: "50%",
            objectFit: "cover",
          }}
        />

        <div>
          <h2>Amara AI</h2>

          <p>Golden Rose business assistant</p>
        </div>
      </header>

      <p>
        Ask about your business, inventory and recorded
        financial performance.
      </p>

      <small>
        Owner-only, read-only assistance. Current reports
        are retrieved for each request. Do not enter
        passwords, account numbers or customer personal
        information.
      </small>

      <fieldset disabled={busy}>
        <label>
          Data source

          <select
            value={scope}
            onChange={event =>
              setScope(event.target.value as Scope)
            }
          >
            {Object.entries(scopeLabels).map(
              ([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ),
            )}
          </select>
        </label>

        {scope === "finance" && (
          <label>
            Reporting period

            <select
              value={days}
              onChange={event =>
                setDays(Number(event.target.value))
              }
            >
              <option value={1}>Today</option>
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
              <option value={365}>Last 365 days</option>
            </select>
          </label>
        )}

        <button
          type="button"
          disabled={!messages.length}
          onClick={clearConversation}
        >
          New conversation
        </button>
      </fieldset>

      {!messages.length && (
        <div
          style={{
            display: "grid",
            gap: 8,
          }}
        >
          <strong>Suggested questions</strong>

          {prompts[scope].map(prompt => (
            <button
              type="button"
              key={prompt}
              disabled={busy}
              onClick={() => void ask(prompt)}
            >
              {prompt}
            </button>
          ))}
        </div>
      )}

      <div
        ref={conversation}
        role="log"
        aria-live="polite"
        aria-relevant="additions text"
        style={{
          display: "grid",
          gap: 14,
          minHeight: 0,
          maxHeight: "52vh",
          overflowY: "auto",
          padding: 6,
        }}
      >
        {messages.map(message => (
          <article
            key={message.id}
            style={{
              display: "grid",
              gap: 10,
            }}
          >
            <div
              style={{
                borderRadius: 12,
                padding: 12,
                background: "rgba(167,130,72,0.12)",
                overflowWrap: "anywhere",
              }}
            >
              <strong>You</strong>

              <p>{message.question}</p>

              <small>
                {scopeLabels[message.scope]}

                {message.scope === "finance"
                  ? ` · ${message.days} day reporting period`
                  : ""}
              </small>
            </div>

            {message.result && (
              <div
                style={{
                  padding: 12,
                  border: "1px solid rgba(167,130,72,0.25)",
                  borderRadius: 12,
                }}
              >
                <strong>Amara</strong>

                <p
                  style={{
                    whiteSpace: "pre-wrap",
                    overflowWrap: "anywhere",
                    lineHeight: 1.65,
                  }}
                >
                  {message.result.answer}
                </p>

                <small>
                  {message.result.source}
                  {" · "}
                  {new Date(
                    message.result.asOf,
                  ).toLocaleString("en-NG", {
                    timeZone: "Africa/Lagos",
                  })}
                </small>
              </div>
            )}

            {message.error && (
              <div>
                <p
                  className="notice error"
                  role="alert"
                >
                  {message.error}
                </p>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setScope(message.scope);
                    setDays(message.days);
                    setQuestion(message.question);
                    input.current?.focus();
                  }}
                >
                  Restore question
                </button>
              </div>
            )}

            {!message.result && !message.error && (
              <p role="status">
                Amara is reviewing your request…
              </p>
            )}
          </article>
        ))}
      </div>

      <form
        onSubmit={submit}
        aria-busy={busy}
      >
        <fieldset disabled={busy}>
          <label>
            Your question

            <textarea
              ref={input}
              required
              maxLength={1200}
              rows={4}
              value={question}
              onChange={event =>
                setQuestion(event.target.value)
              }
              placeholder={
                messages.length
                  ? "Ask a follow-up question…"
                  : "What would you like to know?"
              }
            />
          </label>

          <button
            className="primary"
            type="submit"
            disabled={busy || !question.trim()}
          >
            {busy ? "Amara is checking…" : "Ask Amara"}
          </button>
        </fieldset>
      </form>

      <small>
        Follow-up context is retained for the current
        session. Changing the reporting scope or period
        starts a separate reporting context.
      </small>
    </section>
  );
}

export default AmaraLivePanel;
