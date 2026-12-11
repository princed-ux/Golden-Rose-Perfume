
"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import type { BusinessRpc } from "./business-controls";

import "./business-controls.css";

export type OperationalMode =
  | "refunds"
  | "stocktake"
  | "alerts"
  | "refund-report";

type RpcName = Parameters<BusinessRpc>[0];
type Payload = Record<string, unknown>;

interface Props {
  rpc: BusinessRpc;
  role: string;
  actorId: string;
  mode: OperationalMode;
  active: boolean;
}

interface Location {
  id: string;
  name: string;
}

interface Page<T> {
  items: T[];
}

const services: Record<OperationalMode, RpcName> = {
  refunds: "gr_pos_refunds",
  stocktake: "gr_stocktake_sessions",
  alerts: "gr_reorder_alerts",
  "refund-report": "gr_pos_refund_report",
};

export const operationalLabels: Record<
  OperationalMode,
  string
> = {
  refunds: "Returns & refunds",
  stocktake: "Stocktaking sessions",
  alerts: "Inventory alerts",
  "refund-report": "Refund reconciliation",
};

export function operationalModes(
  role: string,
): OperationalMode[] {
  const modes: OperationalMode[] = [];

  if (["owner", "manager", "cashier"].includes(role)) {
    modes.push("refunds");
  }

  if (
    ["owner", "manager", "inventory_staff"].includes(role)
  ) {
    modes.push("stocktake", "alerts");
  }

  if (["owner", "manager", "accountant"].includes(role)) {
    modes.push("refund-report");
  }

  return modes;
}

/* =========================================================
   COMMON BUSINESS TRANSACTION UTILITIES
========================================================= */

function money(value: number | null | undefined) {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value)
  ) {
    return "Unavailable";
  }

  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
  }).format(value / 100);
}

function minor(value: string) {
  const text = value.trim();

  if (!/^\d{1,12}(\.\d{1,2})?$/.test(text)) {
    throw new Error("Enter a valid naira amount.");
  }

  const [whole, fraction = ""] = text.split(".");

  const amount =
    Number(whole) * 100 +
    Number(fraction.padEnd(2, "0"));

  if (!Number.isSafeInteger(amount)) {
    throw new Error("Amount is outside the supported range.");
  }

  return amount;
}

function quantity(value: string, maximum = 1000000) {
  if (!/^\d+$/.test(value.trim())) {
    throw new Error("Enter a whole-number quantity.");
  }

  const result = Number(value);

  if (
    !Number.isSafeInteger(result) ||
    result < 0 ||
    result > maximum
  ) {
    throw new Error(`Quantity must be between 0 and ${maximum}.`);
  }

  return result;
}

function field(form: FormData, name: string) {
  return String(form.get(name) ?? "").trim();
}

function today() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const get = (name: string) =>
    parts.find(part => part.type === name)?.value;

  return `${get("year")}-${get("month")}-${get("day")}`;
}

function dateLabel(value: string | null | undefined) {
  if (!value) return "—";

  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) return "—";

  return date.toLocaleString("en-NG", {
    timeZone: "Africa/Lagos",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function message(error: unknown) {
  return error instanceof Error
    ? error.message
    : "The operation could not be confirmed.";
}

async function request<T>(
  rpc: BusinessRpc,
  name: RpcName,
  action: string,
  payload: Payload,
): Promise<T> {
  const { data, error } = await rpc(name, {
    p_action: action,
    p_payload: payload,
  });

  if (error) {
    throw new Error(
      error.message.slice(0, 350) ||
      "The business service rejected the request.",
    );
  }

  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    !("ok" in data) ||
    data.ok !== true
  ) {
    throw new Error("The server returned an incomplete result.");
  }

  return data as T;
}

function useRemote<T>(
  rpc: BusinessRpc,
  name: RpcName,
  action: string,
  payload: Payload,
  revision = 0,
  enabled = true,
) {
  const serialized = JSON.stringify(payload);
  const key = `${name}:${action}:${serialized}:${revision}`;

  const [state, setState] = useState<{
    key: string;
    data: T | null;
    error: string;
    loading: boolean;
  }>({
    key: "",
    data: null,
    error: "",
    loading: false,
  });

  useEffect(() => {
    if (!enabled) return;

    let current = true;

    setState({
      key,
      data: null,
      error: "",
      loading: true,
    });

    void request<T>(
      rpc,
      name,
      action,
      JSON.parse(serialized) as Payload,
    ).then(data => {
      if (current) {
        setState({
          key,
          data,
          loading: false,
          error: "",
        });
      }
    }).catch(error => {
      if (current) {
        setState({
          key,
          data: null,
          loading: false,
          error: message(error),
        });
      }
    });

    return () => {
      current = false;
    };
  }, [rpc, name, action, serialized, key, enabled]);

  return enabled && state.key === key
    ? state
    : {
        data: null,
        error: "",
        loading: enabled,
      };
}

function Feedback({
  loading,
  error,
}: {
  loading: boolean;
  error: string;
}) {
  return (
    <>
      {loading && (
        <p role="status">Loading authorized records…</p>
      )}

      {error && (
        <p role="alert" className="grbc-error">
          {error}
        </p>
      )}
    </>
  );
}

function Pagination({
  offset,
  count,
  change,
  disabled,
}: {
  offset: number;
  count: number;
  change: (offset: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="grbc-actions">
      <button
        type="button"
        disabled={disabled || offset === 0}
        onClick={() => change(Math.max(0, offset - 50))}
      >
        Previous
      </button>

      <span>Page {Math.floor(offset / 50) + 1}</span>

      <button
        type="button"
        disabled={disabled || count < 50}
        onClick={() => change(offset + 50)}
      >
        Next
      </button>
    </div>
  );
}

type PendingOperation = {
  name: RpcName;
  action: string;
  payload: Payload;
  confirmed?: () => void;
};

function useOperation(rpc: BusinessRpc) {
  const lock = useRef(false);
  const alive = useRef(true);

  const outstanding =
    useRef<PendingOperation | null>(null);

  const [pending, setPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    alive.current = true;

    return () => {
      alive.current = false;
    };
  }, []);

  function refresh() {
    setRevision(value => value + 1);
  }

  async function execute(operation: PendingOperation) {
    if (lock.current || !alive.current) return;

    lock.current = true;
    outstanding.current = operation;

    setBusy(true);
    setPending(true);
    setError("");
    setNotice("");

    try {
      await request(
        rpc,
        operation.name,
        operation.action,
        operation.payload,
      );

      outstanding.current = null;

      if (alive.current) {
        setPending(false);
        setNotice("Operation confirmed by Golden Rose.");
        operation.confirmed?.();
      }

    } catch (issue) {
      if (alive.current) setError(message(issue));

    } finally {
      lock.current = false;

      if (alive.current) {
        setBusy(false);
        refresh();
      }
    }
  }

  function send(
    name: RpcName,
    action: string,
    payload: Payload,
    confirmed?: () => void,
  ) {
    if (outstanding.current || lock.current) return;

    void execute({
      name,
      action,
      payload,
      confirmed,
    });
  }

  function retry() {
    if (outstanding.current && !lock.current) {
      void execute(outstanding.current);
    }
  }

  function release() {
    if (lock.current) return;

    if (!window.confirm(
      "Have you checked the authoritative records? " +
      "Releasing this request does not undo an accepted transaction.",
    )) {
      return;
    }

    outstanding.current = null;

    setPending(false);
    setError("");
    setNotice("Request released after your confirmation.");

    refresh();
  }

  return {
    busy,
    pending,
    blocked: busy || pending,
    error,
    notice,
    revision,
    refresh,
    send,
    retry,
    release,
    fail: (issue: unknown) => setError(message(issue)),
  };
}

type Operation = ReturnType<typeof useOperation>;

interface PanelProps extends Props {
  locationId: string;
  operation: Operation;
}

/* =========================================================
   POS RETURNS, REFUNDS AND EXCHANGES
========================================================= */

interface ReceiptLine {
  line_number: number;
  product_name: string;
  sku: string | null;
  quantity: number;
  remaining_quantity: number;
  unit_price_minor: number;
}

interface Receipt {
  sale: {
    id: string;
    sale_number: number;
    total_minor: number;
    discount_minor: number;
    created_at: string;
  };
  lines: ReceiptLine[];
}

interface Refund {
  id: string;
  sale_id: string;
  sale_number: number;
  line_number: number;
  product_name: string;
  sku: string | null;
  quantity: number;
  refund_minor: number;
  restock: boolean;
  reason: string;
  status: "submitted" | "approved" | "completed" | "rejected";
  cash_minor: number;
  transfer_minor: number;
  card_minor: number;
  cash_remaining_minor: number | null;
  transfer_remaining_minor: number | null;
  card_remaining_minor: number | null;
  evidence: string | null;
  review_note: string | null;
  created_at: string;
  completed_at: string | null;
}

function RefundControls({
  rpc,
  role,
  locationId,
  operation,
}: PanelProps) {
  const service = services.refunds;

  const [number, setNumber] = useState("");
  const [lookup, setLookup] = useState("");
  const [offset, setOffset] = useState(0);
  const [selectedLine, setSelectedLine] = useState("");
  const [reviewId, setReviewId] = useState("");

  const receipt = useRemote<Receipt>(
    rpc,
    service,
    "lookup",
    { locationId, saleNumber: lookup },
    operation.revision,
    Boolean(lookup),
  );

  const history = useRemote<Page<Refund>>(
    rpc,
    service,
    "list",
    { locationId, offset },
    operation.revision,
  );

  const records = history.data?.items ?? [];

  const line = receipt.data?.lines.find(
    item => String(item.line_number) === selectedLine,
  );

  const selected = records.find(item => item.id === reviewId);

  function findReceipt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!/^\d{1,18}$/.test(number.trim())) {
      operation.fail(
        new Error("Enter the numeric POS receipt number."),
      );
      return;
    }

    setSelectedLine("");
    setLookup(number.trim());
    operation.refresh();
  }

  function createRefund(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!receipt.data || !line || operation.blocked) return;

    try {
      const form = new FormData(event.currentTarget);

      const count = quantity(
        field(form, "quantity"),
        line.remaining_quantity,
      );

      const condition = field(form, "condition");
      const reason = field(form, "reason");

      if (
        count < 1 ||
        !["sellable", "not-sellable"].includes(condition) ||
        reason.length < 3
      ) {
        throw new Error(
          "Return quantity, product condition and reason are required.",
        );
      }

      operation.send(service, "create", {
        id: crypto.randomUUID(),
        saleId: receipt.data.sale.id,
        lineNumber: line.line_number,
        quantity: count,
        restock: condition === "sellable",
        reason,
      }, () => {
        setSelectedLine("");
        setOffset(0);
      });

    } catch (error) {
      operation.fail(error);
    }
  }

  function review(
    event: FormEvent<HTMLFormElement>,
    action: "approve" | "reject",
  ) {
    event.preventDefault();

    if (!selected || role !== "owner") return;

    const form = new FormData(event.currentTarget);
    const note = field(form, "note");

    if (action === "reject") {
      if (note.length < 3) {
        operation.fail(new Error("Enter a rejection reason."));
        return;
      }

      if (!window.confirm(
        "Confirm that no repayment has been made. " +
        "Rejecting an approved request is not a payment reversal.",
      )) return;

      operation.send(service, action, {
        id: selected.id,
        note,
        confirmNoPayment: true,
      });

      return;
    }

    if (!window.confirm(
      `Approve the refund of ${money(selected.refund_minor)}? ` +
      "Approval does not send money.",
    )) return;

    operation.send(service, "approve", {
      id: selected.id,
      note,
      confirm: true,
    });
  }

  function complete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selected || role !== "owner") return;

    try {
      const form = new FormData(event.currentTarget);

      const cashMinor = minor(field(form, "cash"));
      const transferMinor = minor(field(form, "transfer"));
      const cardMinor = minor(field(form, "card"));

      if (
        cashMinor + transferMinor + cardMinor !== selected.refund_minor
      ) {
        throw new Error("Refund payments must equal the approved amount.");
      }

      if (
        cashMinor > (selected.cash_remaining_minor ?? 0) ||
        transferMinor > (selected.transfer_remaining_minor ?? 0) ||
        cardMinor > (selected.card_remaining_minor ?? 0)
      ) {
        throw new Error(
          "A refund payment exceeds the original payment method.",
        );
      }

      const evidence = field(form, "evidence");

      if (
        evidence.length < 3 ||
        form.get("confirm") !== "on"
      ) {
        throw new Error(
          "Confirm actual repayment and provide payment evidence.",
        );
      }

      if (!window.confirm(
        `Record the completed refund of ${money(selected.refund_minor)}? ` +
        "This records an actual repayment. It does not initiate a bank or card transaction.",
      )) return;

      operation.send(service, "complete", {
        id: selected.id,
        cashMinor,
        transferMinor,
        cardMinor,
        evidence,
        confirm: true,
      });

    } catch (error) {
      operation.fail(error);
    }
  }

  return (
    <>
      <section className="grbc-panel">
        <h3>Find original receipt</h3>

        <p className="grbc-muted">
          Returns reference completed POS receipts.
          Original sales records are never deleted or overwritten.
        </p>

        <form onSubmit={findReceipt}>
          <fieldset disabled={operation.blocked}>
            <label>
              Receipt number
              <input
                value={number}
                inputMode="numeric"
                maxLength={18}
                onChange={event => setNumber(event.target.value)}
                required
              />
            </label>

            <button type="submit">Find receipt</button>
          </fieldset>
        </form>

        <Feedback {...receipt} />

        {receipt.data && (
          <>
            <h4>Receipt {receipt.data.sale.sale_number}</h4>

            <p>
              Original payment: {money(receipt.data.sale.total_minor)}
              {" · "}Discount: {money(receipt.data.sale.discount_minor)}
            </p>

            <p>{dateLabel(receipt.data.sale.created_at)}</p>

            <div className="grbc-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Purchased</th>
                    <th>Returnable</th>
                    <th>Original unit price</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {receipt.data.lines.map(item => (
                    <tr key={item.line_number}>
                      <td>
                        {item.product_name}
                        <small>{item.sku}</small>
                      </td>
                      <td>{item.quantity}</td>
                      <td>{item.remaining_quantity}</td>
                      <td>{money(item.unit_price_minor)}</td>
                      <td>
                        <button
                          type="button"
                          disabled={
                            operation.blocked ||
                            item.remaining_quantity <= 0
                          }
                          onClick={() =>
                            setSelectedLine(String(item.line_number))
                          }
                        >
                          Return product
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {line && (
          <form
            key={`${lookup}:${selectedLine}`}
            onSubmit={createRefund}
          >
            <h4>Return {line.product_name}</h4>

            <fieldset disabled={operation.blocked}>
              <div className="grbc-grid">
                <label>
                  Quantity returned
                  <input
                    type="number"
                    name="quantity"
                    min={1}
                    max={line.remaining_quantity}
                    defaultValue={1}
                    required
                  />
                </label>

                <label>
                  Product condition
                  <select name="condition" required defaultValue="">
                    <option value="">Select condition</option>
                    <option value="sellable">
                      Inspected — suitable for resale
                    </option>
                    <option value="not-sellable">
                      Opened, damaged or unsuitable for resale
                    </option>
                  </select>
                </label>

                <label className="grbc-wide">
                  Return reason
                  <textarea
                    name="reason"
                    required
                    minLength={3}
                    maxLength={500}
                  />
                </label>
              </div>

              <p className="grbc-muted">
                The server calculates the refundable amount
                from the original discounted sale.
              </p>

              <button type="submit" className="grbc-primary">
                Submit refund request
              </button>
            </fieldset>
          </form>
        )}
      </section>

      <section className="grbc-panel">
        <h3>Returns and refunds register</h3>

        <Feedback {...history} />

        <div className="grbc-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Receipt / product</th>
                <th>Quantity</th>
                <th>Refund</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {records.map(item => (
                <tr key={item.id}>
                  <td>
                    Receipt {item.sale_number}
                    <small>{item.product_name}</small>
                  </td>
                  <td>{item.quantity}</td>
                  <td>{money(item.refund_minor)}</td>
                  <td>{item.status}</td>
                  <td>
                    <button
                      type="button"
                      onClick={() => setReviewId(item.id)}
                    >
                      View
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <Pagination
          offset={offset}
          count={records.length}
          change={setOffset}
          disabled={operation.blocked}
        />
      </section>

      {selected && (
        <section className="grbc-panel" key={selected.id}>
          <h3>Refund review</h3>

          <p>Reference: {selected.id}</p>
          <p>Product: {selected.product_name}</p>
          <p>Quantity: {selected.quantity}</p>
          <p>Reason: {selected.reason}</p>
          <p>Refund: {money(selected.refund_minor)}</p>
          <p>Status: {selected.status}</p>

          <p>
            Stock treatment:{" "}
            {selected.restock
              ? "Restore inspected sellable units"
              : "Do not return units to sellable inventory"}
          </p>

          {role === "owner" && selected.status === "submitted" && (
            <form onSubmit={event => review(event, "approve")}>
              <fieldset disabled={operation.blocked}>
                <label>
                  Approval note
                  <textarea name="note" maxLength={500} />
                </label>

                <button type="submit" className="grbc-primary">
                  Approve refund
                </button>
              </fieldset>
            </form>
          )}

          {role === "owner" &&
           ["submitted", "approved"].includes(selected.status) && (
            <form onSubmit={event => review(event, "reject")}>
              <fieldset disabled={operation.blocked}>
                <label>
                  Rejection or cancellation reason
                  <textarea
                    name="note"
                    required
                    minLength={3}
                    maxLength={500}
                  />
                </label>

                <button type="submit">
                  Reject — no payment made
                </button>
              </fieldset>
            </form>
          )}

          {role === "owner" && selected.status === "approved" && (
            <form onSubmit={complete}>
              <h4>Record confirmed repayment</h4>

              <p className="grbc-warning">
                Cash refunds require your own open cashier
                shift and sufficient drawer funds. Verify
                the drawer before repaying. Bank transfers
                and card repayments must be completed externally.
              </p>

              <fieldset disabled={operation.blocked}>
                <div className="grbc-grid">
                  <label>
                    Cash refund (₦)
                    <small>
                      Remaining limit: {money(selected.cash_remaining_minor)}
                    </small>
                    <input
                      name="cash"
                      inputMode="decimal"
                      defaultValue="0.00"
                      required
                    />
                  </label>

                  <label>
                    Bank transfer refund (₦)
                    <small>
                      Remaining limit: {money(selected.transfer_remaining_minor)}
                    </small>
                    <input
                      name="transfer"
                      inputMode="decimal"
                      defaultValue="0.00"
                      required
                    />
                  </label>

                  <label>
                    Card refund (₦)
                    <small>
                      Remaining limit: {money(selected.card_remaining_minor)}
                    </small>
                    <input
                      name="card"
                      inputMode="decimal"
                      defaultValue="0.00"
                      required
                    />
                  </label>

                  <label className="grbc-wide">
                    Payment evidence / transaction reference
                    <textarea
                      name="evidence"
                      minLength={3}
                      maxLength={500}
                      required
                    />
                  </label>
                </div>

                <label className="grbc-check">
                  <input
                    type="checkbox"
                    name="confirm"
                    required
                  />
                  I confirm the repayment and returned product
                  condition have been independently checked.
                </label>

                <button type="submit" className="grbc-primary">
                  Record completed refund
                </button>
              </fieldset>
            </form>
          )}

          {selected.status === "completed" && (
            <>
              <h4>Recorded repayment</h4>

              <p>Cash: {money(selected.cash_minor)}</p>
              <p>Bank transfer: {money(selected.transfer_minor)}</p>
              <p>Card: {money(selected.card_minor)}</p>
              <p>Evidence: {selected.evidence}</p>
              <p>Completed: {dateLabel(selected.completed_at)}</p>
            </>
          )}

          {selected.review_note && (
            <p>Review note: {selected.review_note}</p>
          )}

          <p className="grbc-muted">
            For an exchange, complete the approved return,
            then create a separate sale for the replacement.
          </p>
        </section>
      )}
    </>
  );
}

/* =========================================================
   MULTI-PRODUCT STOCKTAKING
========================================================= */

interface StockRow {
  variantId: string;
  name: string;
  sku: string;
  barcode: string | null;
  onHand: number;
  reserved: number;
  updatedAt: string | null;
  balanceRecorded: boolean;
}

interface CountLine {
  id: string;
  stock: StockRow;
  actual: string;
}

interface CountSession {
  id: string;
  title: string;
  note: string;
  status: string;
  line_count?: number;
  submitted_at: string;
  reviewed_at: string | null;
  review_note: string | null;
}

interface CountDetail {
  session: CountSession;
  lines: Array<{
    id: string;
    product_name: string;
    sku: string;
    quantity: number;
    expected_on_hand: number;
    expected_reserved: number;
  }>;
}

function StocktakeControls({
  rpc,
  role,
  locationId,
  operation,
}: PanelProps) {
  const service = services.stocktake;

  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [stockOffset, setStockOffset] = useState(0);
  const [sessionOffset, setSessionOffset] = useState(0);

  const [draft, setDraft] = useState<CountLine[]>([]);
  const [sessionId, setSessionId] = useState("");

  const stock = useRemote<Page<StockRow>>(
    rpc,
    service,
    "stock",
    {
      locationId,
      search: query,
      offset: stockOffset,
    },
    operation.revision,
  );

  const sessions = useRemote<Page<CountSession>>(
    rpc,
    service,
    "list",
    { locationId, offset: sessionOffset },
    operation.revision,
  );

  const detail = useRemote<CountDetail>(
    rpc,
    service,
    "detail",
    { id: sessionId },
    operation.revision,
    Boolean(sessionId),
  );

  function addStock(item: StockRow) {
    if (operation.blocked) return;

    if (
      draft.length >= 100 ||
      draft.some(line => line.stock.variantId === item.variantId)
    ) return;

    setDraft(current => [
      ...current,
      {
        id: crypto.randomUUID(),
        stock: item,
        actual: "",
      },
    ]);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    try {
      if (!draft.length || draft.length > 100) {
        throw new Error("Select between one and 100 product variants.");
      }

      const form = new FormData(event.currentTarget);
      const title = field(form, "title");
      const note = field(form, "note");

      if (title.length < 3) {
        throw new Error("Provide a stocktaking session title.");
      }

      const lines = draft.map(item => {
        const actual = quantity(item.actual);

        if (actual < item.stock.reserved) {
          throw new Error(
            `${item.stock.name}: count cannot be below reserved stock.`,
          );
        }

        return {
          id: item.id,
          variantId: item.stock.variantId,
          quantity: actual,
          expectedOnHand: item.stock.onHand,
          expectedReserved: item.stock.reserved,
          expectedUpdatedAt: item.stock.updatedAt,
        };
      });

      if (!window.confirm(
        `Submit ${lines.length} physical stock counts for owner review?`,
      )) return;

      const id = crypto.randomUUID();

      operation.send(service, "submit", {
        id,
        locationId,
        title,
        note,
        lines,
      }, () => {
        setDraft([]);
        setSessionOffset(0);
        setSessionId(id);
      });

    } catch (error) {
      operation.fail(error);
    }
  }

  function review(
    event: FormEvent<HTMLFormElement>,
    action: "approve" | "reject",
  ) {
    event.preventDefault();

    if (role !== "owner" || !detail.data) return;

    const form = new FormData(event.currentTarget);
    const note = field(form, "note");

    if (action === "reject" && note.length < 3) {
      operation.fail(new Error("Provide a rejection reason."));
      return;
    }

    if (!window.confirm(
      action === "approve"
        ? "Apply every reviewed stock count as one atomic inventory transaction?"
        : "Reject this stocktaking session without changing inventory?",
    )) return;

    operation.send(service, action, {
      id: sessionId,
      note,
      confirm: true,
    });
  }

  return (
    <>
      <section className="grbc-panel">
        <h3>Physical stocktaking</h3>

        <p className="grbc-muted">
          Search or scan product barcodes. Select variants
          and enter physically counted quantities.
          Each session supports up to 100 variants.
        </p>

        <form onSubmit={event => {
          event.preventDefault();
          setQuery(search.trim());
          setStockOffset(0);
        }}>
          <fieldset disabled={operation.blocked}>
            <label>
              Product, SKU or barcode
              <input
                value={search}
                maxLength={80}
                onChange={event => setSearch(event.target.value)}
              />
            </label>

            <button type="submit">Search catalogue</button>
          </fieldset>
        </form>

        <Feedback {...stock} />

        <div className="grbc-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Product</th>
                <th>Recorded</th>
                <th>Reserved</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {(stock.data?.items ?? []).map(item => (
                <tr key={item.variantId}>
                  <td>
                    {item.name}
                    <small>{item.sku}</small>
                    <small>{item.barcode}</small>
                  </td>
                  <td>
                    {item.balanceRecorded
                      ? item.onHand
                      : "Not verified"}
                  </td>
                  <td>{item.reserved}</td>
                  <td>
                    <button
                      type="button"
                      disabled={
                        operation.blocked ||
                        draft.length >= 100 ||
                        draft.some(line =>
                          line.stock.variantId === item.variantId,
                        )
                      }
                      onClick={() => addStock(item)}
                    >
                      Add to count
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <Pagination
          offset={stockOffset}
          count={stock.data?.items.length ?? 0}
          change={setStockOffset}
          disabled={operation.blocked}
        />
      </section>

      {draft.length > 0 && (
        <section className="grbc-panel">
          <h3>Current count — {draft.length}/100 variants</h3>

          <form onSubmit={submit}>
            <fieldset disabled={operation.blocked}>
              <label>
                Stocktaking session title
                <input
                  name="title"
                  required
                  minLength={3}
                  maxLength={160}
                  placeholder="Store physical inventory count"
                />
              </label>

              {draft.map(item => (
                <div className="grbc-record" key={item.id}>
                  <strong>{item.stock.name}</strong>

                  <p>
                    {item.stock.sku}
                    {" · "}Recorded: {item.stock.onHand}
                    {" · "}Reserved: {item.stock.reserved}
                  </p>

                  <div className="grbc-grid">
                    <label>
                      Physically counted units
                      <input
                        type="number"
                        min={0}
                        max={1000000}
                        required
                        value={item.actual}
                        onChange={event =>
                          setDraft(current => current.map(line =>
                            line.id === item.id
                              ? { ...line, actual: event.target.value }
                              : line,
                          ))
                        }
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() =>
                        setDraft(current =>
                          current.filter(line => line.id !== item.id),
                        )
                      }
                    >
                      Remove variant
                    </button>
                  </div>
                </div>
              ))}

              <label>
                Count notes
                <textarea name="note" maxLength={500} />
              </label>

              <button type="submit" className="grbc-primary">
                Submit entire stocktaking session
              </button>
            </fieldset>
          </form>
        </section>
      )}

      <section className="grbc-panel">
        <h3>Stocktaking session history</h3>

        <Feedback {...sessions} />

        <div className="grbc-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Session</th>
                <th>Variants</th>
                <th>Submitted</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {(sessions.data?.items ?? []).map(item => (
                <tr key={item.id}>
                  <td>{item.title}</td>
                  <td>{item.line_count}</td>
                  <td>{dateLabel(item.submitted_at)}</td>
                  <td>{item.status}</td>
                  <td>
                    <button
                      type="button"
                      onClick={() => setSessionId(item.id)}
                    >
                      Review
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <Pagination
          offset={sessionOffset}
          count={sessions.data?.items.length ?? 0}
          change={setSessionOffset}
          disabled={operation.blocked}
        />
      </section>

      {sessionId && (
        <section className="grbc-panel">
          <h3>Physical stock count review</h3>

          <Feedback {...detail} />

          {detail.data && (
            <>
              <p>{detail.data.session.title}</p>
              <p>Status: {detail.data.session.status}</p>
              <p>{detail.data.session.note}</p>

              <div className="grbc-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Original stock</th>
                      <th>Physical count</th>
                      <th>Difference</th>
                    </tr>
                  </thead>

                  <tbody>
                    {detail.data.lines.map(item => (
                      <tr key={item.id}>
                        <td>
                          {item.product_name}
                          <small>{item.sku}</small>
                        </td>
                        <td>{item.expected_on_hand}</td>
                        <td>{item.quantity}</td>
                        <td>{item.quantity - item.expected_on_hand}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {role === "owner" &&
               detail.data.session.status === "submitted" && (
                <>
                  <form onSubmit={event => review(event, "approve")}>
                    <fieldset disabled={operation.blocked}>
                      <label>
                        Approval note
                        <textarea name="note" maxLength={500} />
                      </label>

                      <button type="submit" className="grbc-primary">
                        Approve all counts
                      </button>
                    </fieldset>
                  </form>

                  <form onSubmit={event => review(event, "reject")}>
                    <fieldset disabled={operation.blocked}>
                      <label>
                        Rejection reason
                        <textarea
                          name="note"
                          minLength={3}
                          maxLength={500}
                          required
                        />
                      </label>

                      <button type="submit">Reject stocktake</button>
                    </fieldset>
                  </form>
                </>
              )}

              {detail.data.session.review_note && (
                <p>{detail.data.session.review_note}</p>
              )}

              <p className="grbc-muted">
                Stock changes are atomic. If any reviewed
                balance has changed, no count in this batch
                will be applied. Reject and recount affected
                products before submitting a new session.
              </p>
            </>
          )}
        </section>
      )}
    </>
  );
}

/* =========================================================
   AUTOMATIC REORDER ALERT INBOX
========================================================= */

interface ReorderAlert {
  id: string;
  product_name: string;
  sku: string;
  available: number;
  minimum: number;
  target: number;
  opened_at: string;
  resolved_at: string | null;
  acknowledged_at: string | null;
}

function ReorderControls({
  rpc,
  locationId,
  operation,
  active,
}: PanelProps) {
  const service = services.alerts;

  const [offset, setOffset] = useState(0);
  const [resolved, setResolved] = useState(false);
  const [poll, setPoll] = useState(0);

  useEffect(() => {
    if (!active) return;

    const timer = window.setInterval(() => {
      setPoll(value => value + 1);
    }, 60000);

    return () => window.clearInterval(timer);
  }, [active]);

  const alerts = useRemote<
    Page<ReorderAlert> & { unacknowledged: number }
  >(
    rpc,
    service,
    "list",
    {
      locationId,
      offset,
      includeResolved: resolved,
    },
    operation.revision + poll,
  );

  return (
    <section className="grbc-panel">
      <h3>Automatic replenishment alerts</h3>

      <p className="grbc-muted">
        Configure minimum and target stock quantities
        in Inventory Control. The server checks those
        levels every five minutes.
      </p>

      <div className="grbc-metrics">
        <div>
          <small>Unacknowledged shortages</small>
          <strong>
            {alerts.data?.unacknowledged ?? "—"}
          </strong>
        </div>
      </div>

      <label className="grbc-check">
        <input
          type="checkbox"
          checked={resolved}
          onChange={event => {
            setResolved(event.target.checked);
            setOffset(0);
          }}
        />
        Include resolved alerts
      </label>

      <Feedback {...alerts} />

      <div className="grbc-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Product</th>
              <th>Available</th>
              <th>Minimum</th>
              <th>Target</th>
              <th>Suggested replenishment</th>
              <th>Alert status</th>
              <th>Action</th>
            </tr>
          </thead>

          <tbody>
            {(alerts.data?.items ?? []).map(item => (
              <tr key={item.id}>
                <td>
                  {item.product_name}
                  <small>{item.sku}</small>
                  <small>{dateLabel(item.opened_at)}</small>
                </td>
                <td>{item.available}</td>
                <td>{item.minimum}</td>
                <td>{item.target}</td>
                <td>
                  {item.resolved_at
                    ? "—"
                    : Math.max(0, item.target - item.available)}
                </td>
                <td>
                  {item.resolved_at
                    ? "Resolved"
                    : item.acknowledged_at
                      ? "Acknowledged — still low"
                      : "New shortage"}
                </td>
                <td>
                  {!item.resolved_at && !item.acknowledged_at && (
                    <button
                      type="button"
                      disabled={operation.blocked}
                      onClick={() =>
                        operation.send(service, "acknowledge", {
                          id: item.id,
                          locationId,
                        })
                      }
                    >
                      Acknowledge
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {alerts.data && !alerts.data.items.length && (
        <p>No alerts for the selected location and filter.</p>
      )}

      <Pagination
        offset={offset}
        count={alerts.data?.items.length ?? 0}
        change={setOffset}
        disabled={operation.blocked}
      />

      <p className="grbc-muted">
        Acknowledging an alert does not increase stock
        or create a purchase order. Receive replenishment
        through the existing purchasing workflow.
      </p>
    </section>
  );
}

/* =========================================================
   REFUND-ADJUSTED POS FINANCIAL REPORT
========================================================= */

interface RefundReport {
  grossPosMinor: number;
  recordedRefundMinor: number;
  netPosActivityMinor: number;
  completedRefundCount: number;
  cashRefundMinor: number;
  transferRefundMinor: number;
  cardRefundMinor: number;
  profitAvailable: boolean;
}

function RefundReportControls({
  rpc,
  locationId,
  operation,
}: PanelProps) {
  const service = services["refund-report"];

  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);

  const valid = Boolean(from && to && from <= to);

  const report = useRemote<RefundReport>(
    rpc,
    service,
    "summary",
    { locationId, from, to },
    operation.revision,
    valid,
  );

  return (
    <section className="grbc-panel">
      <h3>POS refund reconciliation</h3>

      <div className="grbc-grid">
        <label>
          From
          <input
            type="date"
            value={from}
            onChange={event => setFrom(event.target.value)}
          />
        </label>

        <label>
          To
          <input
            type="date"
            value={to}
            onChange={event => setTo(event.target.value)}
          />
        </label>
      </div>

      {!valid && (
        <p className="grbc-error">
          Choose a valid reporting date range.
        </p>
      )}

      <Feedback {...report} />

      {report.data && (
        <>
          <div className="grbc-metrics">
            <div>
              <small>Gross POS sales</small>
              <strong>{money(report.data.grossPosMinor)}</strong>
            </div>

            <div>
              <small>Recorded refunds</small>
              <strong>{money(report.data.recordedRefundMinor)}</strong>
            </div>

            <div>
              <small>Net POS activity</small>
              <strong>{money(report.data.netPosActivityMinor)}</strong>
            </div>

            <div>
              <small>Completed refunds</small>
              <strong>{report.data.completedRefundCount}</strong>
            </div>
          </div>

          <h4>Refund payment breakdown</h4>

          <p>Cash: {money(report.data.cashRefundMinor)}</p>
          <p>Transfer: {money(report.data.transferRefundMinor)}</p>
          <p>Card: {money(report.data.cardRefundMinor)}</p>
        </>
      )}

      <p className="grbc-warning">
        Net POS activity is gross POS sales during the period
        less completed POS refunds during the same period.
        It is not verified net profit, a bank settlement
        statement or a complete accounting report.
      </p>
    </section>
  );
}

/* =========================================================
   OPERATIONAL MODULE ENTRY POINT
========================================================= */

export function OperationalControls(props: Props) {
  if (!operationalModes(props.role).includes(props.mode)) {
    return <p role="alert">Business module access denied.</p>;
  }

  return (
    <OperationalContent
      key={`${props.actorId}:${props.role}:${props.mode}`}
      {...props}
    />
  );
}

function OperationalContent(props: Props) {
  const { rpc, mode } = props;

  const operation = useOperation(rpc);
  const [location, setLocation] = useState("");

  const access = useRemote<{ locations: Location[] }>(
    rpc,
    services[mode],
    "locations",
    {},
  );

  const locations = access.data?.locations ?? [];

  const locationId = locations.some(item => item.id === location)
    ? location
    : locations[0]?.id ?? "";

  const panelProps: PanelProps = {
    ...props,
    operation,
    locationId,
  };

  return (
    <section className="grbc">
      <header className="grbc-heading">
        <div>
          <small>GOLDEN ROSE PERFUME</small>
          <h2>{operationalLabels[mode]}</h2>
        </div>

        <button
          type="button"
          disabled={operation.busy}
          onClick={operation.refresh}
        >
          Refresh records
        </button>
      </header>

      <Feedback {...access} />

      {locations.length > 0 && (
        <label className="grbc-location">
          Business location
          <select
            value={locationId}
            disabled={operation.blocked}
            onChange={event => {
              if (window.confirm(
                "Change location? Unsaved local forms in this module will be cleared.",
              )) {
                setLocation(event.target.value);
              }
            }}
          >
            {locations.map(item => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {operation.busy && (
        <p role="status">Submitting protected operation…</p>
      )}

      {operation.error && (
        <p role="alert" className="grbc-error">
          {operation.error}
        </p>
      )}

      {operation.notice && (
        <p role="status" className="grbc-notice">
          {operation.notice}
        </p>
      )}

      {operation.pending && !operation.busy && (
        <section className="grbc-panel">
          <h3>Unconfirmed transaction</h3>

          <p>
            The original operation reference is retained.
            Review authoritative records before retrying
            or releasing the request.
          </p>

          <div className="grbc-actions">
            <button type="button" onClick={operation.retry}>
              Retry original request
            </button>

            <button type="button" onClick={operation.release}>
              Release after checking
            </button>
          </div>
        </section>
      )}

      {!access.loading && !access.error && !locationId && (
        <p>No authorized business location is available.</p>
      )}

      {locationId && (
        <div className="grbc-body" key={`${mode}:${locationId}`}>
          {mode === "refunds" && <RefundControls {...panelProps} />}
          {mode === "stocktake" && <StocktakeControls {...panelProps} />}
          {mode === "alerts" && <ReorderControls {...panelProps} />}
          {mode === "refund-report" && (
            <RefundReportControls {...panelProps} />
          )}
        </div>
      )}
    </section>
  );
}
