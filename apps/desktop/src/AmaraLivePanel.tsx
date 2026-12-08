import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, type DesktopApi, type StaffIdentity } from "./api";

type Scope = "general" | "finance" | "inventory";
type Answer = { ok: true; answer: string; source: string; scope: Scope; asOf: string };
type Message = { id: number; question: string; result?: Answer; error?: string };

export interface AmaraLivePanelProps {
  api: DesktopApi;
  staff: StaffIdentity;
}

export function AmaraLivePanel({ api, staff }: AmaraLivePanelProps) {
  const [scope, setScope] = useState<Scope>("general");
  const [days, setDays] = useState(30);
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const generation = useRef(0);
  const nextId = useRef(0);
  const finance = staff.role === "owner";
  const inventory = staff.role === "owner";

  useEffect(() => {
    generation.current += 1;
    inFlight.current = false;
    setScope("general");
    setQuestion("");
    setMessages([]);
    setBusy(false);
    return () => { generation.current += 1; };
  }, [staff.id, staff.role]);

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = question.trim();
    if (staff.role !== "owner" || !value || value.length > 1200 || inFlight.current) return;
    const actualScope = scope === "finance" && !finance || scope === "inventory" && !inventory ? "general" : scope;
    const current = generation.current;
    const id = ++nextId.current;
    inFlight.current = true;
    setBusy(true);
    setQuestion("");
    setMessages(previous => [...previous.slice(-19), { id, question: value }]);
    try {
      const access = await api.verify();
      if (access.kind !== "staff" || access.staff.id !== staff.id || access.staff.role !== "owner") throw new ApiError("Your session changed. Sign in again.", 401);
      const result = await api.edge<Answer>("amara", undefined, { question: value, scope: actualScope, days });
      if (!result || result.ok !== true || typeof result.answer !== "string" || !result.answer.trim() || typeof result.source !== "string" || result.scope !== actualScope || !Number.isFinite(Date.parse(result.asOf))) throw new ApiError("Amara returned an incomplete response.");
      if (generation.current === current) setMessages(previous => previous.map(message => message.id === id ? { ...message, result } : message));
    } catch (error) {
      if (generation.current === current) setMessages(previous => previous.map(message => message.id === id ? { ...message, error: error instanceof Error ? error.message : "Amara is unavailable." } : message));
    } finally {
      if (generation.current === current) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }

  if (staff.role !== "owner") return <p role="alert">Owner access required.</p>;
  return (
    <section className="panel" aria-label="Amara AI">
      <header>
        <h2>Amara AI</h2>
        <p>Ask for operational guidance or analyze the reports available to your staff role.</p>
        <small>Read-only assistance. Every report uses the latest accessible database information. Do not enter passwords, bank details or customer personal information.</small>
      </header>
      <form onSubmit={ask} aria-busy={busy}>
        <fieldset disabled={busy}>
          <label>
            Data source
            <select value={scope} onChange={event => setScope(event.target.value as Scope)}>
              <option value="general">General assistance</option>
              {finance && <option value="finance">Financial overview</option>}
              {inventory && <option value="inventory">Current inventory</option>}
            </select>
          </label>
          {scope === "finance" && finance && (
            <label>
              Report period
              <select value={days} onChange={event => setDays(Number(event.target.value))}>
                <option value={1}>Today</option>
                <option value={7}>Last 7 days</option>
                <option value={30}>Last 30 days</option>
                <option value={365}>Last 365 days</option>
              </select>
            </label>
          )}
          <label>
            Your question
            <textarea required maxLength={1200} rows={3} value={question} onChange={event => setQuestion(event.target.value)} placeholder={scope === "finance" ? "Summarize our sales and recorded expenses." : scope === "inventory" ? "How much recorded stock is available?" : "How can I use my Golden Rose workspace?"} />
          </label>
          <button className="primary" type="submit" disabled={busy || !question.trim()}>{busy ? "Amara is checking…" : "Ask Amara"}</button>
          <button type="button" onClick={() => setMessages([])} disabled={!messages.length}>Clear conversation</button>
        </fieldset>
      </form>
      <div role="log" aria-live="polite" aria-relevant="additions text">
        {messages.map(message => (
          <article key={message.id} style={{ marginBlock: "1rem", padding: "1rem", border: "1px solid currentColor", borderRadius: "0.75rem" }}>
            <p><strong>You:</strong> {message.question}</p>
            {message.result && <>
              <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{message.result.answer}</p>
              <small>{message.result.source} · {new Date(message.result.asOf).toLocaleString("en-NG", { timeZone: "Africa/Lagos" })}</small>
            </>}
            {message.error && <p className="notice error" role="alert">{message.error}</p>}
            {!message.result && !message.error && <p>Checking your request…</p>}
          </article>
        ))}
      </div>
    </section>
  );
}

export default AmaraLivePanel;