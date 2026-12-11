
"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import "./business-controls.css";

type Mode = "inventory" | "shifts" | "crm" | "ledger";

type RpcName =
  | "gr_inventory_control"
  | "gr_cashier_shifts"
  | "gr_sales_pipeline"
  | "gr_manual_ledger";

type Payload = Record<string, unknown>;

export type BusinessRpc = (
  name: RpcName,
  args: {
    p_action: string;
    p_payload: Payload;
  },
) => PromiseLike<{
  data: unknown;
  error: {
    message: string;
    code?: string;
  } | null;
}>;

interface Props {
  rpc: BusinessRpc;
  role: string;
  actorId: string;
}

interface Location {
  id: string;
  name: string;
}

interface Account {
  code: string;
  name: string;
  kind: string;
}

interface Access {
  locations: Location[];
  accounts?: Account[];
}

interface Items<T> {
  items: T[];
}

const services: Record<Mode, RpcName> = {
  inventory: "gr_inventory_control",
  shifts: "gr_cashier_shifts",
  crm: "gr_sales_pipeline",
  ledger: "gr_manual_ledger",
};

const labels: Record<Mode, string> = {
  inventory: "Inventory control",
  shifts: "Cashier shifts",
  crm: "Sales pipeline",
  ledger: "Accounting journal",
};

const stages = [
  "new",
  "qualified",
  "proposal",
  "negotiation",
  "won",
  "lost",
] as const;

type Stage = typeof stages[number];

export function businessControlModes(
  role: string,
): Mode[] {
  const modes: Mode[] = [];

  if (["owner", "manager", "inventory_staff"].includes(role)) {
    modes.push("inventory");
  }

  if (["owner", "manager", "cashier"].includes(role)) {
    modes.push("shifts");
  }

  if (["owner", "manager", "sales_staff"].includes(role)) {
    modes.push("crm");
  }

  if (["owner", "accountant"].includes(role)) {
    modes.push("ledger");
  }

  return modes;
}

function money(value: number | null | undefined) {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    return "Unavailable";
  }

  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
  }).format(value / 100);
}

function minor(value: string): number {
  const input = value.trim();

  if (!/^\d{1,12}(\.\d{1,2})?$/.test(input)) {
    throw new Error("Enter a valid naira amount with up to two decimal places.");
  }

  const [whole, decimal = ""] = input.split(".");

  const result =
    Number(whole) * 100 +
    Number(decimal.padEnd(2, "0"));

  if (!Number.isSafeInteger(result) || result < 0) {
    throw new Error("The amount is outside the supported range.");
  }

  return result;
}

function units(value: string) {
  if (!/^\d+$/.test(value.trim())) {
    throw new Error("Enter a nonnegative whole quantity.");
  }

  const result = Number(value);

  if (!Number.isSafeInteger(result) || result > 1000000) {
    throw new Error("Quantity must be between zero and one million.");
  }

  return result;
}

function dateLabel(value: string | null) {
  if (!value) return "—";

  const date = new Date(value);

  return Number.isFinite(date.getTime())
    ? date.toLocaleString("en-NG", {
        timeZone: "Africa/Lagos",
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";
}

function today() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function read(form: FormData, field: string) {
  return String(form.get(field) ?? "").trim();
}

function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "The business operation could not be confirmed.";
}

async function invoke<T>(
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
      "The business operation was rejected.",
    );
  }

  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    !("ok" in data) ||
    data.ok !== true
  ) {
    throw new Error("The server returned an incomplete confirmation.");
  }

  return data as T;
}

function useRead<T>(
  rpc: BusinessRpc,
  name: RpcName,
  action: string,
  payload: Payload,
  revision: number,
  enabled = true,
) {
  const serialized = JSON.stringify(payload);

  const key = [
    name,
    action,
    serialized,
    revision,
  ].join(":");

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

    let alive = true;

    setState({
      key,
      data: null,
      error: "",
      loading: true,
    });

    void invoke<T>(
      rpc,
      name,
      action,
      JSON.parse(serialized) as Payload,
    ).then(data => {
      if (alive) {
        setState({
          key,
          data,
          error: "",
          loading: false,
        });
      }
    }).catch(error => {
      if (alive) {
        setState({
          key,
          data: null,
          error: errorText(error),
          loading: false,
        });
      }
    });

    return () => {
      alive = false;
    };
  }, [
    rpc,
    name,
    action,
    key,
    serialized,
    enabled,
  ]);

  return state.key === key && enabled
    ? state
    : {
        data: null,
        error: "",
        loading: enabled,
      };
}

interface Operation {
  name: RpcName;
  action: string;
  payload: Payload;
}

function useBusinessMutation(rpc: BusinessRpc) {
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState<Operation | null>(null);

  const lock = useRef(false);
  const pendingRef = useRef<Operation | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;

    return () => {
      alive.current = false;
    };
  }, []);

  const refresh = useCallback(() => {
    setRevision(value => value + 1);
  }, []);

  async function execute(operation: Operation) {
    if (lock.current || !alive.current) return false;

    lock.current = true;
    pendingRef.current = operation;

    setPending(operation);
    setBusy(true);
    setError("");
    setNotice("");

    try {
      await invoke(
        rpc,
        operation.name,
        operation.action,
        operation.payload,
      );

      pendingRef.current = null;

      if (alive.current) {
        setPending(null);
        setNotice("Operation confirmed by Golden Rose.");
        refresh();
      }

      return true;

    } catch (issue) {
      if (alive.current) {
        setError(errorText(issue));
        refresh();
      }

      return false;

    } finally {
      lock.current = false;

      if (alive.current) setBusy(false);
    }
  }

  async function send(
    name: RpcName,
    action: string,
    payload: Payload,
  ) {
    if (pendingRef.current || lock.current) return false;

    return execute({ name, action, payload });
  }

  function retry() {
    if (pendingRef.current && !lock.current) {
      void execute(pendingRef.current);
    }
  }

  function release() {
    if (lock.current) return;

    if (!window.confirm(
      "Have you checked the refreshed server records? Releasing a pending operation does not reverse a transaction already accepted by the server.",
    )) {
      return;
    }

    pendingRef.current = null;
    setPending(null);
    setError("");
    setNotice("Pending operation released. Review authoritative records before creating another request.");
    refresh();
  }

  return {
    revision,
    busy,
    pending,
    blocked: busy || Boolean(pending),
    error,
    notice,
    send,
    retry,
    release,
    refresh,
    fail: (issue: unknown) => setError(errorText(issue)),
  };
}

type Mutation = ReturnType<typeof useBusinessMutation>;

interface PanelProps extends Props {
  locationId: string;
  locations: Location[];
  mutation: Mutation;
}

function Panel({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="grbc-panel">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function ReadFeedback({
  loading,
  error,
}: {
  loading: boolean;
  error: string;
}) {
  return (
    <>
      {loading && <p role="status">Loading verified records…</p>}
      {error && <p role="alert" className="grbc-error">{error}</p>}
    </>
  );
}

function Pagination({
  offset,
  length,
  change,
  disabled,
}: {
  offset: number;
  length: number;
  change: (value: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="grbc-actions">
      <button
        type="button"
        disabled={offset === 0 || disabled}
        onClick={() => change(Math.max(0, offset - 50))}
      >
        Previous
      </button>

      <span>Page {Math.floor(offset / 50) + 1}</span>

      <button
        type="button"
        disabled={length < 50 || disabled}
        onClick={() => change(offset + 50)}
      >
        Next
      </button>
    </div>
  );
}

function records<T>(data: Items<T> | null): T[] {
  return data && Array.isArray(data.items)
    ? data.items
    : [];
}

/* =========================================================
   INVENTORY CONTROL
   ========================================================= */

interface StockRow {
  variantId: string;
  name: string;
  sku: string;
  barcode: string | null;
  onHand: number;
  reserved: number;
  available: number;
  updatedAt: string | null;
  balanceRecorded: boolean;
  countVerified: boolean;
  minimum: number | null;
  target: number | null;
  reorderNeeded: boolean;
}

interface InventoryRequest {
  id: string;
  kind: string;
  variant_id: string;
  source_id: string;
  destination_id: string | null;
  product_name?: string;
  sku?: string;
  source_name?: string;
  destination_name?: string;
  quantity: number;
  expected_on_hand: number;
  expected_reserved: number;
  reason: string;
  status: string;
  requested_by: string;
  created_at: string;
}

interface InventoryEvent {
  id: number;
  action: string;
  actor_id: string;
  note: string;
  created_at: string;
}

interface Movement {
  id: string;
  product_name: string;
  sku: string;
  movement_type: string;
  quantity_delta: number;
  balance_after: number;
  reference_type: string;
  reference_id: string | null;
  performed_by: string | null;
  notes: string | null;
  created_at: string;
}

function InventoryControls({
  rpc,
  role,
  actorId,
  locationId,
  locations,
  mutation,
}: PanelProps) {
  const name = services.inventory;

  const [tab, setTab] = useState<
    "stock" | "requests" | "movements"
  >("stock");

  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [alertsOnly, setAlertsOnly] = useState(false);
  const [offset, setOffset] = useState(0);

  const [selected, setSelected] = useState<StockRow | null>(null);
  const [requestId, setRequestId] = useState("");
  const [kind, setKind] = useState("count");

  const approvalRole =
    role === "owner" || role === "manager";

  const stock = useRead<Items<StockRow>>(
    rpc,
    name,
    "stock",
    {
      locationId,
      search: query,
      offset,
      alertsOnly,
    },
    mutation.revision,
    tab === "stock",
  );

  const requests = useRead<Items<InventoryRequest>>(
    rpc,
    name,
    "requests",
    { locationId, offset },
    mutation.revision,
    tab === "requests",
  );

  const movements = useRead<Items<Movement>>(
    rpc,
    name,
    "movements",
    { locationId, offset },
    mutation.revision,
    tab === "movements",
  );

  const detail = useRead<{
    request: InventoryRequest;
    events: InventoryEvent[];
  }>(
    rpc,
    name,
    "detail",
    { id: requestId },
    mutation.revision,
    tab === "requests" && Boolean(requestId),
  );

  function changeTab(next: typeof tab) {
    setTab(next);
    setOffset(0);
    setSelected(null);
    setRequestId("");
  }

  async function submitRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selected || mutation.blocked) return;

    try {
      const form = new FormData(event.currentTarget);

      const quantity = units(read(form, "quantity"));
      const reason = read(form, "reason");

      if (reason.length < 3) {
        throw new Error("Enter the physical count or adjustment reason.");
      }

      const destinationId =
        kind === "transfer"
          ? read(form, "destinationId")
          : null;

      if (kind === "transfer" && !destinationId) {
        throw new Error("Select the receiving location.");
      }

      const confirmed = await mutation.send(
        name,
        "create",
        {
          id: crypto.randomUUID(),
          kind,
          locationId,
          variantId: selected.variantId,
          destinationId,
          quantity,
          reason,
          expectedOnHand: selected.onHand,
          expectedReserved: selected.reserved,
          expectedUpdatedAt: selected.updatedAt,
        },
      );

      if (confirmed) {
        setSelected(null);
        changeTab("requests");
      }

    } catch (error) {
      mutation.fail(error);
    }
  }

  async function saveReorder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selected) return;

    try {
      const form = new FormData(event.currentTarget);
      const minimum = units(read(form, "minimum"));
      const target = units(read(form, "target"));

      if (target < minimum) {
        throw new Error("The replenishment target cannot be below the minimum.");
      }

      await mutation.send(name, "reorder", {
        locationId,
        variantId: selected.variantId,
        minimum,
        target,
      });

    } catch (error) {
      mutation.fail(error);
    }
  }

  async function processRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!detail.data?.request) return;

    const form = new FormData(event.currentTarget);
    const action = read(form, "action");
    const note = read(form, "note");

    try {
      if (!["approve", "reject", "dispatch", "receive"].includes(action)) {
        throw new Error("Select a valid request operation.");
      }

      const payload: Payload = {
        id: detail.data.request.id,
        note,
      };

      if (action === "receive") {
        payload.receivedQuantity = units(
          read(form, "receivedQuantity"),
        );
      }

      if (!window.confirm(
        action === "approve"
          ? "Approve this reviewed inventory request?"
          : `Confirm ${action} for this inventory request?`,
      )) {
        return;
      }

      await mutation.send(name, action, payload);

    } catch (error) {
      mutation.fail(error);
    }
  }

  const currentRequest = detail.data?.request;

  const sourceApproval = Boolean(
    currentRequest &&
    approvalRole &&
    (
      role === "owner" ||
      currentRequest.source_id === locationId
    ),
  );

  const mayApprove = Boolean(
    currentRequest &&
    sourceApproval &&
    (
      role === "owner" ||
      currentRequest.requested_by !== actorId
    ),
  );

  return (
    <>
      <div className="grbc-actions">
        {(["stock", "requests", "movements"] as const).map(value => (
          <button
            key={value}
            type="button"
            className={tab === value ? "grbc-primary" : ""}
            disabled={mutation.blocked}
            onClick={() => changeTab(value)}
          >
            {{
              stock: "Physical stock",
              requests: "Inventory requests",
              movements: "Movement history",
            }[value]}
          </button>
        ))}
      </div>

      {tab === "stock" && (
        <>
          <Panel title="Stock register and replenishment">
            <form
              className="grbc-actions"
              onSubmit={event => {
                event.preventDefault();
                setQuery(search);
                setOffset(0);
                setSelected(null);
              }}
            >
              <input
                aria-label="Search stock"
                placeholder="Product, SKU or barcode"
                value={search}
                maxLength={80}
                onChange={event => setSearch(event.target.value)}
              />

              <button type="submit">Search</button>

              <label className="grbc-check">
                <input
                  type="checkbox"
                  checked={alertsOnly}
                  onChange={event => {
                    setAlertsOnly(event.target.checked);
                    setOffset(0);
                    setSelected(null);
                  }}
                />

                Reorder required
              </label>
            </form>

            <ReadFeedback {...stock} />

            <div className="grbc-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Product / SKU</th>
                    <th>On hand</th>
                    <th>Reserved</th>
                    <th>Available</th>
                    <th>Evidence</th>
                    <th>Reorder</th>
                    <th>Action</th>
                  </tr>
                </thead>

                <tbody>
                  {records(stock.data).map(item => (
                    <tr key={item.variantId}>
                      <td>
                        <strong>{item.name}</strong>
                        <small>{item.sku}</small>
                        <small>{item.barcode ?? ""}</small>
                      </td>

                      <td>{item.balanceRecorded ? item.onHand : "Not counted"}</td>
                      <td>{item.reserved}</td>
                      <td>{item.available}</td>

                      <td>
                        {item.countVerified
                          ? "Count verified"
                          : item.balanceRecorded
                            ? "Recorded balance"
                            : "Unverified"}
                      </td>

                      <td>
                        {item.minimum === null
                          ? "Not configured"
                          : item.reorderNeeded
                            ? `Replenish to ${item.target}`
                            : `Minimum ${item.minimum}`}
                      </td>

                      <td>
                        <button
                          type="button"
                          disabled={mutation.blocked}
                          onClick={() => {
                            setSelected(item);
                            setKind("count");
                          }}
                        >
                          Manage
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {!stock.loading && stock.data && !stock.data.items.length && (
              <p>No matching stock records.</p>
            )}

            <Pagination
              offset={offset}
              length={records(stock.data).length}
              change={value => {
                setOffset(value);
                setSelected(null);
              }}
              disabled={mutation.blocked}
            />
          </Panel>

          {selected && (
            <Panel title={`Manage ${selected.name}`}>
              <p>
                SKU: {selected.sku} · Recorded quantity: {selected.onHand}
                {" · "}Reserved: {selected.reserved}
              </p>

              <p className="grbc-muted">
                The reviewed stock revision is checked again by the database
                before an adjustment can be approved.
              </p>

              <form
                onSubmit={event => void submitRequest(event)}
                key={selected.variantId}
              >
                <fieldset disabled={mutation.blocked}>
                  <div className="grbc-grid">
                    <label>
                      Operation
                      <select
                        value={kind}
                        onChange={event => setKind(event.target.value)}
                      >
                        <option value="count">Physical count / opening stock</option>
                        <option value="adjustment">Correct recorded quantity</option>
                        <option value="loss">Damage, loss or missing stock</option>

                        {role === "owner" && locations.length > 1 && (
                          <option value="transfer">Internal stock transfer</option>
                        )}
                      </select>
                    </label>

                    <label>
                      {kind === "loss" || kind === "transfer"
                        ? "Units to remove or transfer"
                        : "Actual final on-hand quantity"}

                      <input
                        name="quantity"
                        type="number"
                        min={0}
                        max={1000000}
                        step={1}
                        required
                      />
                    </label>

                    {kind === "transfer" && (
                      <label>
                        Destination
                        <select name="destinationId" required>
                          <option value="">Select location</option>
                          {locations.filter(item => item.id !== locationId).map(item => (
                            <option key={item.id} value={item.id}>
                              {item.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    <label className="grbc-wide">
                      Reason / count evidence
                      <textarea name="reason" required minLength={3} maxLength={500} />
                    </label>
                  </div>

                  <button className="grbc-primary" type="submit">
                    Submit for approval
                  </button>
                </fieldset>
              </form>

              {approvalRole && (
                <form
                  onSubmit={event => void saveReorder(event)}
                  key={`reorder:${selected.variantId}`}
                >
                  <h4>Replenishment settings</h4>

                  <fieldset disabled={mutation.blocked}>
                    <div className="grbc-grid">
                      <label>
                        Minimum available units
                        <input
                          name="minimum"
                          type="number"
                          min={0}
                          max={1000000}
                          defaultValue={selected.minimum ?? 5}
                          required
                        />
                      </label>

                      <label>
                        Replenishment target
                        <input
                          name="target"
                          type="number"
                          min={0}
                          max={1000000}
                          defaultValue={selected.target ?? 20}
                          required
                        />
                      </label>
                    </div>

                    <button type="submit">Save reorder levels</button>
                  </fieldset>
                </form>
              )}
            </Panel>
          )}
        </>
      )}

      {tab === "requests" && (
        <>
          <Panel title="Inventory approvals and transfers">
            <ReadFeedback {...requests} />

            <div className="grbc-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Operation</th>
                    <th>Quantity</th>
                    <th>Location</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>

                <tbody>
                  {records(requests.data).map(item => (
                    <tr key={item.id}>
                      <td>
                        {item.product_name}
                        <small>{item.sku}</small>
                      </td>
                      <td>{item.kind}</td>
                      <td>{item.quantity}</td>
                      <td>
                        {item.source_name}
                        {item.destination_name && (
                          <small>To: {item.destination_name}</small>
                        )}
                      </td>
                      <td>{item.status}</td>
                      <td>
                        <button
                          type="button"
                          disabled={mutation.busy}
                          onClick={() => setRequestId(item.id)}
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
              offset={offset}
              length={records(requests.data).length}
              change={setOffset}
              disabled={mutation.blocked}
            />
          </Panel>

          {requestId && (
            <Panel title="Request review">
              <ReadFeedback {...detail} />

              {currentRequest && (
                <>
                  <p>Reference: {currentRequest.id}</p>
                  <p>Operation: {currentRequest.kind}</p>
                  <p>Status: {currentRequest.status}</p>
                  <p>Recorded quantity: {currentRequest.expected_on_hand}</p>
                  <p>Requested quantity: {currentRequest.quantity}</p>
                  <p>Reason: {currentRequest.reason}</p>

                  <form onSubmit={event => void processRequest(event)}>
                    <fieldset disabled={mutation.blocked}>
                      <div className="grbc-grid">
                        <label>
                          Review action
                          <select name="action" required>
                            <option value="">Select action</option>

                            {mayApprove && currentRequest.status === "submitted" && (
                              <option value="approve">Approve request</option>
                            )}

                            {sourceApproval &&
                             ["submitted", "approved"].includes(currentRequest.status) && (
                              <option value="reject">Reject with reason</option>
                            )}

                            {sourceApproval &&
                             currentRequest.kind === "transfer" &&
                             currentRequest.status === "approved" && (
                              <option value="dispatch">Dispatch stock</option>
                            )}

                            {currentRequest.status === "dispatched" &&
                             (role === "owner" ||
                              currentRequest.destination_id === locationId) && (
                              <option value="receive">Confirm receiving</option>
                            )}
                          </select>
                        </label>

                        {currentRequest.status === "dispatched" && (
                          <label>
                            Physically received quantity
                            <input
                              name="receivedQuantity"
                              type="number"
                              min={0}
                              max={1000000}
                            />
                          </label>
                        )}

                        <label className="grbc-wide">
                          Review note
                          <textarea name="note" maxLength={500} />
                        </label>
                      </div>

                      <button type="submit" className="grbc-primary">
                        Confirm operation
                      </button>
                    </fieldset>
                  </form>

                  <h4>Immutable request history</h4>

                  {(detail.data?.events ?? []).map(item => (
                    <p key={item.id}>
                      {dateLabel(item.created_at)} · {item.action}
                      {item.note && ` · ${item.note}`}
                    </p>
                  ))}
                </>
              )}
            </Panel>
          )}
        </>
      )}

      {tab === "movements" && (
        <Panel title="Stock movement ledger">
          <ReadFeedback {...movements} />

          <div className="grbc-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Product</th>
                  <th>Movement</th>
                  <th>Change</th>
                  <th>Balance after</th>
                  <th>Reference / notes</th>
                </tr>
              </thead>

              <tbody>
                {records(movements.data).map(item => (
                  <tr key={item.id}>
                    <td>{dateLabel(item.created_at)}</td>
                    <td>
                      {item.product_name}
                      <small>{item.sku}</small>
                    </td>
                    <td>{item.movement_type}</td>
                    <td>{item.quantity_delta > 0 ? "+" : ""}{item.quantity_delta}</td>
                    <td>{item.balance_after}</td>
                    <td>
                      {item.reference_type}
                      <small>{item.reference_id}</small>
                      <small>{item.notes}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <Pagination
            offset={offset}
            length={records(movements.data).length}
            change={setOffset}
          />
        </Panel>
      )}
    </>
  );
}

/* =========================================================
   CASHIER SHIFT MANAGEMENT
   ========================================================= */

interface CashierShift {
  id: string;
  location_id: string;
  cashier_id: string;
  opening_minor: number;
  opened_at: string;
  status: "open" | "closed" | "reviewed";
  counted_minor: number | null;
  expected_minor: number | null;
  variance_minor: number | null;
  closed_at: string | null;
  close_note: string | null;
  review_note: string | null;
}

interface CashMove {
  id: string;
  delta_minor: number;
  reason: string;
  created_at: string;
}

interface ShiftDetail {
  shift: CashierShift;
  cashSalesMinor: number;
  transferSalesMinor: number;
  cardSalesMinor: number;
  saleCount: number;
  cashMovesMinor: number;
  expectedMinor: number;
  moves: CashMove[];
}

function ShiftControls({
  rpc,
  role,
  actorId,
  locationId,
  mutation,
}: PanelProps) {
  const name = services.shifts;
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState("");

  const list = useRead<
    Items<CashierShift> & {
      unassignedToday: number;
    }
  >(
    rpc,
    name,
    "list",
    { locationId, offset },
    mutation.revision,
  );

  const detail = useRead<ShiftDetail>(
    rpc,
    name,
    "detail",
    { shiftId: selected },
    mutation.revision,
    Boolean(selected),
  );

  async function openShift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    try {
      const form = new FormData(event.currentTarget);

      const confirmed = await mutation.send(name, "open", {
        id: crypto.randomUUID(),
        locationId,
        openingMinor: minor(read(form, "opening")),
      });

      if (confirmed) setOffset(0);

    } catch (error) {
      mutation.fail(error);
    }
  }

  async function cashMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    try {
      const form = new FormData(event.currentTarget);
      const amount = minor(read(form, "amount"));

      const delta =
        read(form, "direction") === "out"
          ? -amount
          : amount;

      await mutation.send(name, "cash_move", {
        shiftId: selected,
        id: crypto.randomUUID(),
        deltaMinor: delta,
        note: read(form, "note"),
      });

    } catch (error) {
      mutation.fail(error);
    }
  }

  async function closeShift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    try {
      const form = new FormData(event.currentTarget);
      const counted = minor(read(form, "counted"));

      if (!window.confirm(
        `Close this shift with ${money(counted)} physically counted cash?`,
      )) return;

      await mutation.send(name, "close", {
        shiftId: selected,
        countedMinor: counted,
        note: read(form, "note"),
        confirm: true,
      });

    } catch (error) {
      mutation.fail(error);
    }
  }

  async function reviewShift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const form = new FormData(event.currentTarget);

    if (!window.confirm("Confirm the recorded shift reconciliation?")) return;

    await mutation.send(name, "review", {
      shiftId: selected,
      note: read(form, "note"),
      confirm: true,
    });
  }

  const shift = detail.data?.shift;

  return (
    <>
      <Panel title="Open a cashier shift">
        <p className="grbc-muted">
          Count the physical opening float. Future POS sales at this
          location will be associated with your open shift.
        </p>

        <form onSubmit={event => void openShift(event)}>
          <fieldset disabled={mutation.blocked}>
            <label>
              Opening cash (₦)
              <input name="opening" inputMode="decimal" required />
            </label>

            <button type="submit" className="grbc-primary">
              Open shift
            </button>
          </fieldset>
        </form>

        {(list.data?.unassignedToday ?? 0) > 0 && (
          <p className="grbc-error" role="status">
            {list.data?.unassignedToday} POS sales today are not assigned
            to a cashier shift. They must be reviewed separately.
          </p>
        )}
      </Panel>

      <Panel title="Cashier register history">
        <ReadFeedback {...list} />

        <div className="grbc-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Opened</th>
                <th>Cashier</th>
                <th>Opening float</th>
                <th>Closing cash</th>
                <th>Variance</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {records(list.data).map(item => (
                <tr key={item.id}>
                  <td>{dateLabel(item.opened_at)}</td>
                  <td>
                    {item.cashier_id === actorId
                      ? "Your shift"
                      : item.cashier_id.slice(0, 8)}
                  </td>
                  <td>{money(item.opening_minor)}</td>
                  <td>{item.counted_minor === null ? "—" : money(item.counted_minor)}</td>
                  <td>{item.variance_minor === null ? "—" : money(item.variance_minor)}</td>
                  <td>{item.status}</td>
                  <td>
                    <button
                      type="button"
                      onClick={() => setSelected(item.id)}
                    >
                      View shift
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <Pagination
          offset={offset}
          length={records(list.data).length}
          change={setOffset}
        />
      </Panel>

      {selected && (
        <Panel title="Cash drawer reconciliation">
          <ReadFeedback {...detail} />

          {shift && detail.data && (
            <>
              <div className="grbc-metrics">
                {[
                  ["Opening cash", shift.opening_minor],
                  ["Cash sales after change", detail.data.cashSalesMinor],
                  ["Bank transfers", detail.data.transferSalesMinor],
                  ["Card terminal payments", detail.data.cardSalesMinor],
                  ["Other cash movements", detail.data.cashMovesMinor],
                  ["Expected cash", detail.data.expectedMinor],
                ].map(([label, amount]) => (
                  <div key={String(label)}>
                    <small>{label}</small>
                    <strong>{money(amount as number)}</strong>
                  </div>
                ))}
              </div>

              <p>Completed sales: {detail.data.saleCount}</p>
              <p>Status: {shift.status}</p>

              {shift.cashier_id === actorId && shift.status === "open" && (
                <>
                  <form onSubmit={event => void cashMovement(event)}>
                    <h4>Cash deposits and withdrawals</h4>

                    <fieldset disabled={mutation.blocked}>
                      <div className="grbc-grid">
                        <label>
                          Movement
                          <select name="direction">
                            <option value="in">Cash deposited</option>
                            <option value="out">Cash removed</option>
                          </select>
                        </label>

                        <label>
                          Amount (₦)
                          <input name="amount" inputMode="decimal" required />
                        </label>

                        <label className="grbc-wide">
                          Reason
                          <textarea name="note" minLength={3} maxLength={500} required />
                        </label>
                      </div>

                      <button type="submit">Record cash movement</button>
                    </fieldset>
                  </form>

                  <form onSubmit={event => void closeShift(event)}>
                    <h4>Close shift</h4>

                    <fieldset disabled={mutation.blocked}>
                      <div className="grbc-grid">
                        <label>
                          Physically counted cash (₦)
                          <input name="counted" inputMode="decimal" required />
                        </label>

                        <label>
                          Discrepancy explanation
                          <textarea name="note" maxLength={500} />
                        </label>
                      </div>

                      <button type="submit" className="grbc-primary">
                        Close and reconcile
                      </button>
                    </fieldset>
                  </form>
                </>
              )}

              {shift.status === "closed" &&
               (role === "owner" ||
                (role === "manager" && shift.cashier_id !== actorId)) && (
                <form onSubmit={event => void reviewShift(event)}>
                  <h4>Manager reconciliation approval</h4>

                  <p>Cash variance: {money(shift.variance_minor)}</p>

                  <fieldset disabled={mutation.blocked}>
                    <label>
                      Review explanation
                      <textarea name="note" maxLength={500} />
                    </label>

                    <button type="submit" className="grbc-primary">
                      Approve reconciliation
                    </button>
                  </fieldset>
                </form>
              )}

              <h4>Cash movement history</h4>

              {detail.data.moves.map(item => (
                <p key={item.id}>
                  {dateLabel(item.created_at)} · {money(item.delta_minor)}
                  {" · "}{item.reason}
                </p>
              ))}

              {shift.close_note && (
                <p>Closing explanation: {shift.close_note}</p>
              )}

              {shift.review_note && (
                <p>Review explanation: {shift.review_note}</p>
              )}

              <p className="grbc-muted">
                This reconciles linked POS cash receipts and recorded drawer
                movements. Bank settlement and refunds require separate
                reconciliation.
              </p>
            </>
          )}
        </Panel>
      )}
    </>
  );
}

/* =========================================================
   CRM SALES PIPELINE
   ========================================================= */

interface Opportunity {
  id: string;
  location_id: string;
  customer_id: string | null;
  contact_name: string;
  contact_phone: string | null;
  title: string;
  stage: Stage;
  expected_minor: number;
  probability: number;
  expected_close: string | null;
  assigned_to: string;
  notes: string;
  quote_id: string | null;
  revision: number;
  next_activity?: string | null;
}

interface Activity {
  id: string;
  kind: string;
  subject: string;
  due_at: string;
  state: string;
}

interface PipelineForecast {
  openCount: number;
  openExpectedMinor: number;
  weightedExpectedMinor: number;
  wonExpectedMinor: number;
  lostCount: number;
}

function PipelineControls({
  rpc,
  role,
  actorId,
  locationId,
  mutation,
}: PanelProps) {
  const name = services.crm;
  const [offset, setOffset] = useState(0);
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState("");
  const [customerSearch, setCustomerSearch] = useState("");

  const list = useRead<
    Items<Opportunity> & {
      forecast: PipelineForecast;
    }
  >(
    rpc,
    name,
    "list",
    {
      locationId,
      offset,
      stage: filter || null,
    },
    mutation.revision,
  );

  const choices = useRead<{
    customers: Location[];
    assignees: Array<{ id: string; role: string }>;
  }>(
    rpc,
    name,
    "choices",
    {
      locationId,
      search: customerSearch,
    },
    mutation.revision,
  );

  const detail = useRead<{
    opportunity: Opportunity;
    activities: Activity[];
    events: Array<{
      id: number;
      action: string;
      created_at: string;
    }>;
  }>(
    rpc,
    name,
    "detail",
    { opportunityId: selected },
    mutation.revision,
    Boolean(selected),
  );

  const opportunity = detail.data?.opportunity;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    try {
      const form = new FormData(event.currentTarget);
      const stage = read(form, "stage");

      const probability =
        stage === "won"
          ? 100
          : stage === "lost"
            ? 0
            : units(read(form, "probability"));

      if (probability > 100) {
        throw new Error("Probability must be between 0 and 100.");
      }

      await mutation.send(name, "save", {
        id: opportunity?.id ?? crypto.randomUUID(),
        locationId,
        expectedRevision: opportunity?.revision ?? 0,
        customerId: read(form, "customerId") || null,
        contactName: read(form, "contactName"),
        contactPhone: read(form, "contactPhone"),
        title: read(form, "title"),
        stage,
        expectedMinor: minor(read(form, "expected")),
        probability,
        expectedClose: read(form, "expectedClose") || null,
        assignedTo: read(form, "assignedTo") || actorId,
        notes: read(form, "notes"),
        quoteId: read(form, "quoteId") || null,
      });

    } catch (error) {
      mutation.fail(error);
    }
  }

  async function addActivity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!opportunity) return;

    const form = new FormData(event.currentTarget);
    const date = read(form, "dueAt");

    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(date)) {
      mutation.fail(new Error("Choose a valid Lagos follow-up date and time."));
      return;
    }

    await mutation.send(name, "activity_add", {
      id: crypto.randomUUID(),
      opportunityId: opportunity.id,
      kind: read(form, "kind"),
      subject: read(form, "subject"),
      dueAt: `${date}:00+01:00`,
    });
  }

  const forecast = list.data?.forecast;

  return (
    <>
      <Panel title="Sales opportunities and forecast">
        {forecast && (
          <div className="grbc-metrics">
            <div><small>Open opportunities</small><strong>{forecast.openCount}</strong></div>
            <div><small>Pipeline value</small><strong>{money(forecast.openExpectedMinor)}</strong></div>
            <div><small>Probability-weighted value</small><strong>{money(forecast.weightedExpectedMinor)}</strong></div>
            <div><small>Won opportunity value</small><strong>{money(forecast.wonExpectedMinor)}</strong></div>
          </div>
        )}

        <p className="grbc-muted">
          Forecasts are estimates, not recorded sales revenue or received payments.
        </p>

        <div className="grbc-actions">
          <select
            aria-label="Filter sales pipeline"
            value={filter}
            onChange={event => {
              setFilter(event.target.value);
              setOffset(0);
            }}
          >
            <option value="">All stages</option>
            {stages.map(stage => (
              <option key={stage} value={stage}>{stage}</option>
            ))}
          </select>

          <button
            type="button"
            disabled={mutation.blocked}
            onClick={() => setSelected("")}
          >
            New opportunity
          </button>
        </div>

        <ReadFeedback {...list} />

        <div className="grbc-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Opportunity</th>
                <th>Customer</th>
                <th>Stage</th>
                <th>Expected value</th>
                <th>Probability</th>
                <th>Next follow-up</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {records(list.data).map(item => (
                <tr key={item.id}>
                  <td>{item.title}</td>
                  <td>{item.contact_name}</td>
                  <td>{item.stage}</td>
                  <td>{money(item.expected_minor)}</td>
                  <td>{item.probability}%</td>
                  <td>{dateLabel(item.next_activity ?? null)}</td>
                  <td>
                    <button
                      type="button"
                      disabled={mutation.blocked}
                      onClick={() => setSelected(item.id)}
                    >
                      Open
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <Pagination
          offset={offset}
          length={records(list.data).length}
          change={setOffset}
        />
      </Panel>

      <Panel title={selected ? "Opportunity details" : "Create sales opportunity"}>
        <ReadFeedback {...detail} />
        <ReadFeedback {...choices} />

        {(!selected || opportunity) && (
          <>
            <label>
              Search existing customer accounts
              <input
                value={customerSearch}
                maxLength={80}
                onChange={event => setCustomerSearch(event.target.value)}
              />
            </label>

            <form
              key={`${opportunity?.id ?? "new"}:${opportunity?.revision ?? 0}`}
              onSubmit={event => void save(event)}
            >
              <fieldset disabled={mutation.blocked}>
                <div className="grbc-grid">
                  <label>
                    Existing CRM customer (optional)
                    <select name="customerId" defaultValue={opportunity?.customer_id ?? ""}>
                      <option value="">New lead / no linked customer</option>

                      {opportunity?.customer_id &&
                       !choices.data?.customers.some(item => item.id === opportunity.customer_id) && (
                        <option value={opportunity.customer_id}>
                          Existing linked customer
                        </option>
                      )}

                      {(choices.data?.customers ?? []).map(item => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Contact name
                    <input name="contactName" defaultValue={opportunity?.contact_name} required maxLength={160} />
                  </label>

                  <label>
                    Contact phone
                    <input name="contactPhone" type="tel" defaultValue={opportunity?.contact_phone ?? ""} maxLength={60} />
                  </label>

                  <label>
                    Opportunity title
                    <input name="title" defaultValue={opportunity?.title} required minLength={3} maxLength={160} />
                  </label>

                  <label>
                    Sales stage
                    <select name="stage" defaultValue={opportunity?.stage ?? "new"}>
                      {stages.map(stage => (
                        <option key={stage} value={stage}>{stage}</option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Expected sales value (₦)
                    <input
                      name="expected"
                      inputMode="decimal"
                      defaultValue={opportunity ? (opportunity.expected_minor / 100).toFixed(2) : ""}
                      required
                    />
                  </label>

                  <label>
                    Probability (%)
                    <input name="probability" type="number" min={0} max={100} defaultValue={opportunity?.probability ?? 10} required />
                  </label>

                  <label>
                    Expected closing date
                    <input name="expectedClose" type="date" defaultValue={opportunity?.expected_close ?? ""} />
                  </label>

                  <label>
                    Assigned employee
                    <select name="assignedTo" defaultValue={opportunity?.assigned_to ?? actorId}>
                      <option value={actorId}>Yourself</option>

                      {(choices.data?.assignees ?? [])
                        .filter(item => item.id !== actorId)
                        .map(item => (
                          <option key={item.id} value={item.id}>
                            {item.role} · {item.id.slice(0, 8)}
                          </option>
                        ))}
                    </select>
                  </label>

                  {role !== "sales_staff" && (
                    <label>
                      Existing quotation ID (optional)
                      <input name="quoteId" defaultValue={opportunity?.quote_id ?? ""} />
                    </label>
                  )}

                  <label className="grbc-wide">
                    Business notes
                    <textarea name="notes" defaultValue={opportunity?.notes} maxLength={4000} />
                  </label>
                </div>

                <button type="submit" className="grbc-primary">
                  Save opportunity
                </button>
              </fieldset>
            </form>
          </>
        )}

        {opportunity && (
          <>
            <form onSubmit={event => void addActivity(event)}>
              <h4>Schedule follow-up</h4>

              <fieldset disabled={mutation.blocked}>
                <div className="grbc-grid">
                  <label>
                    Activity
                    <select name="kind">
                      <option value="call">Phone call</option>
                      <option value="message">Message / WhatsApp</option>
                      <option value="meeting">Meeting</option>
                      <option value="task">Task</option>
                    </select>
                  </label>

                  <label>
                    Due date and time (WAT)
                    <input name="dueAt" type="datetime-local" required />
                  </label>

                  <label className="grbc-wide">
                    Subject
                    <input name="subject" required minLength={3} maxLength={200} />
                  </label>
                </div>

                <button type="submit">Schedule activity</button>
              </fieldset>
            </form>

            <h4>Follow-up activities</h4>

            {(detail.data?.activities ?? []).map(item => (
              <div className="grbc-record" key={item.id}>
                <strong>{item.subject}</strong>
                <p>{item.kind} · {dateLabel(item.due_at)} · {item.state}</p>

                {item.state === "open" && (
                  <div className="grbc-actions">
                    {["done", "cancelled"].map(state => (
                      <button
                        key={state}
                        type="button"
                        disabled={mutation.blocked}
                        onClick={() => void mutation.send(
                          name,
                          "activity_resolve",
                          {
                            opportunityId: opportunity.id,
                            id: item.id,
                            state,
                          },
                        )}
                      >
                        {state === "done" ? "Mark complete" : "Cancel activity"}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            <h4>Opportunity audit history</h4>

            {(detail.data?.events ?? []).map(item => (
              <p key={item.id}>
                {dateLabel(item.created_at)} · {item.action}
              </p>
            ))}
          </>
        )}
      </Panel>
    </>
  );
}

/* =========================================================
   ACCOUNTING JOURNAL
   ========================================================= */

interface JournalEntry {
  id: string;
  entry_date: string;
  reference: string;
  memo: string;
  total_minor: number;
  reverses_id: string | null;
  posted_at: string;
}

interface JournalLine {
  line_number: number;
  account_code: string;
  debit_minor: number;
  credit_minor: number;
}

interface TrialBalance extends Account {
  opening_net_minor: number;
  debit_minor: number;
  credit_minor: number;
  closing_net_minor: number;
}

interface DraftLine {
  id: string;
  accountCode: string;
  side: "debit" | "credit";
  amount: string;
}

function newLine(side: DraftLine["side"]): DraftLine {
  return {
    id: crypto.randomUUID(),
    accountCode: "",
    side,
    amount: "",
  };
}

function LedgerControls({
  rpc,
  role,
  locationId,
  accounts,
  mutation,
}: PanelProps & {
  accounts: Account[];
}) {
  const name = services.ledger;

  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState("");

  const [lines, setLines] = useState<DraftLine[]>(() => [
    newLine("debit"),
    newLine("credit"),
  ]);

  const balance = useRead<Items<TrialBalance>>(
    rpc,
    name,
    "trial_balance",
    { locationId, from, to },
    mutation.revision,
  );

  const entries = useRead<Items<JournalEntry>>(
    rpc,
    name,
    "entries",
    { locationId, from, to, offset },
    mutation.revision,
  );

  const detail = useRead<{
    entry: JournalEntry;
    lines: JournalLine[];
  }>(
    rpc,
    name,
    "detail",
    { locationId, id: selected },
    mutation.revision,
    Boolean(selected),
  );

  function updateLine(id: string, patch: Partial<DraftLine>) {
    setLines(current =>
      current.map(item => item.id === id
        ? { ...item, ...patch }
        : item),
    );
  }

  async function postJournal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    try {
      const form = new FormData(event.currentTarget);

      const prepared = lines.map(item => {
        const amount = minor(item.amount);

        if (!amount || !item.accountCode) {
          throw new Error("Every journal line requires an account and a positive amount.");
        }

        return {
          accountCode: item.accountCode,
          debitMinor: item.side === "debit" ? amount : 0,
          creditMinor: item.side === "credit" ? amount : 0,
        };
      });

      const debits = prepared.reduce((sum, item) => sum + item.debitMinor, 0);
      const credits = prepared.reduce((sum, item) => sum + item.creditMinor, 0);

      if (
        !Number.isSafeInteger(debits) ||
        !Number.isSafeInteger(credits) ||
        debits !== credits
      ) {
        throw new Error("Total debits and credits must balance exactly.");
      }

      if (!window.confirm(
        `Post a balanced journal for ${money(debits)}? Posted entries cannot be deleted or edited.`,
      )) return;

      const success = await mutation.send(name, "post", {
        id: crypto.randomUUID(),
        locationId,
        entryDate: read(form, "entryDate"),
        reference: read(form, "reference"),
        memo: read(form, "memo"),
        confirm: true,
        lines: prepared,
      });

      if (success) {
        setLines([
          newLine("debit"),
          newLine("credit"),
        ]);
      }

    } catch (error) {
      mutation.fail(error);
    }
  }

  async function reverseJournal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selected) return;

    const form = new FormData(event.currentTarget);

    if (!window.confirm(
      "Create a correcting journal that reverses every debit and credit in the original entry?",
    )) return;

    await mutation.send(name, "reverse", {
      id: crypto.randomUUID(),
      originalId: selected,
      locationId,
      entryDate: read(form, "entryDate"),
      reference: read(form, "reference"),
      memo: read(form, "memo"),
      confirm: true,
    });
  }

  async function createAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const form = new FormData(event.currentTarget);

    await mutation.send(name, "account_create", {
      code: read(form, "code"),
      name: read(form, "name"),
      kind: read(form, "kind"),
    });
  }

  const trialRows = records(balance.data);

  const debitTotal = trialRows.reduce(
    (sum, item) => sum + item.debit_minor,
    0,
  );

  const creditTotal = trialRows.reduce(
    (sum, item) => sum + item.credit_minor,
    0,
  );

  return (
    <>
      <Panel title="Manual double-entry accounting">
        <p className="grbc-warning">
          This journal contains manually posted accounting entries only.
          Existing POS sales, invoices, supplier purchases, refunds and
          historical Odoo balances are not automatically included.
          Do not treat the trial balance as a complete business financial statement.
        </p>

        <form onSubmit={event => void postJournal(event)}>
          <fieldset disabled={mutation.blocked}>
            <div className="grbc-grid">
              <label>
                Accounting date
                <input name="entryDate" type="date" defaultValue={today()} max={today()} required />
              </label>

              <label>
                Unique source reference
                <input name="reference" minLength={3} maxLength={160} required />
              </label>

              <label className="grbc-wide">
                Transaction explanation
                <textarea name="memo" minLength={3} maxLength={500} required />
              </label>
            </div>

            {lines.map((item, index) => (
              <div className="grbc-journal-line" key={item.id}>
                <label>
                  Account
                  <select
                    value={item.accountCode}
                    required
                    onChange={event => updateLine(item.id, {
                      accountCode: event.target.value,
                    })}
                  >
                    <option value="">Select account</option>
                    {accounts.map(account => (
                      <option key={account.code} value={account.code}>
                        {account.code} — {account.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Entry type
                  <select
                    value={item.side}
                    onChange={event => updateLine(item.id, {
                      side: event.target.value === "credit" ? "credit" : "debit",
                    })}
                  >
                    <option value="debit">Debit</option>
                    <option value="credit">Credit</option>
                  </select>
                </label>

                <label>
                  Amount (₦)
                  <input
                    value={item.amount}
                    inputMode="decimal"
                    required
                    onChange={event => updateLine(item.id, {
                      amount: event.target.value,
                    })}
                  />
                </label>

                <button
                  type="button"
                  aria-label={`Remove journal line ${index + 1}`}
                  disabled={lines.length <= 2}
                  onClick={() => setLines(current =>
                    current.filter(line => line.id !== item.id),
                  )}
                >
                  Remove
                </button>
              </div>
            ))}

            <div className="grbc-actions">
              <button
                type="button"
                disabled={lines.length >= 100}
                onClick={() => setLines(current => [
                  ...current,
                  newLine("debit"),
                ])}
              >
                Add journal line
              </button>

              <button className="grbc-primary" type="submit">
                Post balanced journal
              </button>
            </div>
          </fieldset>
        </form>
      </Panel>

      <Panel title="Manual journal trial balance">
        <div className="grbc-grid">
          <label>
            From
            <input
              type="date"
              value={from}
              onChange={event => {
                setFrom(event.target.value);
                setOffset(0);
              }}
            />
          </label>

          <label>
            To
            <input
              type="date"
              value={to}
              onChange={event => {
                setTo(event.target.value);
                setOffset(0);
              }}
            />
          </label>
        </div>

        <ReadFeedback {...balance} />

        <div className="grbc-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Account</th>
                <th>Opening net</th>
                <th>Debit</th>
                <th>Credit</th>
                <th>Closing net</th>
              </tr>
            </thead>

            <tbody>
              {trialRows.map(item => (
                <tr key={item.code}>
                  <td>
                    {item.code} — {item.name}
                    <small>{item.kind}</small>
                  </td>
                  <td>{money(item.opening_net_minor)}</td>
                  <td>{money(item.debit_minor)}</td>
                  <td>{money(item.credit_minor)}</td>
                  <td>{money(item.closing_net_minor)}</td>
                </tr>
              ))}
            </tbody>

            <tfoot>
              <tr>
                <th>Period totals</th>
                <td />
                <th>{money(debitTotal)}</th>
                <th>{money(creditTotal)}</th>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>

        {balance.data && (
          <p role="status">
            {debitTotal === creditTotal
              ? "Manual journal period totals balance."
              : "Journal discrepancy detected. Review accounting records."}
          </p>
        )}

        <p className="grbc-muted">
          Net balances use debit-positive and credit-negative notation.
        </p>
      </Panel>

      <Panel title="Posted journal entries">
        <ReadFeedback {...entries} />

        <div className="grbc-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Reference</th>
                <th>Memo</th>
                <th>Amount</th>
                <th>Action</th>
              </tr>
            </thead>

            <tbody>
              {records(entries.data).map(item => (
                <tr key={item.id}>
                  <td>{item.entry_date}</td>
                  <td>{item.reference}</td>
                  <td>{item.memo}</td>
                  <td>{money(item.total_minor)}</td>
                  <td>
                    <button
                      type="button"
                      onClick={() => setSelected(item.id)}
                    >
                      View journal
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <Pagination
          offset={offset}
          length={records(entries.data).length}
          change={setOffset}
        />
      </Panel>

      {selected && (
        <Panel title="Immutable journal details">
          <ReadFeedback {...detail} />

          {detail.data && (
            <>
              <p>{detail.data.entry.reference}</p>
              <p>{detail.data.entry.memo}</p>

              <div className="grbc-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Account</th>
                      <th>Debit</th>
                      <th>Credit</th>
                    </tr>
                  </thead>

                  <tbody>
                    {detail.data.lines.map(item => (
                      <tr key={item.line_number}>
                        <td>{item.account_code}</td>
                        <td>{money(item.debit_minor)}</td>
                        <td>{money(item.credit_minor)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {!detail.data.entry.reverses_id && (
                <form onSubmit={event => void reverseJournal(event)}>
                  <h4>Correct this journal by reversal</h4>

                  <fieldset disabled={mutation.blocked}>
                    <div className="grbc-grid">
                      <label>
                        Reversal date
                        <input name="entryDate" type="date" defaultValue={today()} max={today()} required />
                      </label>

                      <label>
                        Reversal reference
                        <input name="reference" required minLength={3} maxLength={160} />
                      </label>

                      <label className="grbc-wide">
                        Reason
                        <textarea name="memo" required minLength={3} maxLength={500} />
                      </label>
                    </div>

                    <button type="submit">Post reversing journal</button>
                  </fieldset>
                </form>
              )}
            </>
          )}
        </Panel>
      )}

      {role === "owner" && (
        <Panel title="Chart of accounts">
          <form onSubmit={event => void createAccount(event)}>
            <fieldset disabled={mutation.blocked}>
              <div className="grbc-grid">
                <label>
                  Account code
                  <input name="code" pattern="[0-9]{4,8}" required />
                </label>

                <label>
                  Account name
                  <input name="name" required maxLength={120} />
                </label>

                <label>
                  Account classification
                  <select name="kind">
                    {["asset", "liability", "equity", "income", "expense"].map(kind => (
                      <option key={kind} value={kind}>{kind}</option>
                    ))}
                  </select>
                </label>
              </div>

              <button type="submit">Create account</button>
            </fieldset>
          </form>

          <div className="grbc-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Account</th>
                  <th>Classification</th>
                </tr>
              </thead>

              <tbody>
                {accounts.map(item => (
                  <tr key={item.code}>
                    <td>{item.code}</td>
                    <td>{item.name}</td>
                    <td>{item.kind}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </>
  );
}

/* =========================================================
   SHARED WEB AND DESKTOP ENTRY POINT
   ========================================================= */

export function BusinessControls(props: Props) {
  return (
    <BusinessControlsContent
      key={`${props.actorId}:${props.role}`}
      {...props}
    />
  );
}

function BusinessControlsContent({
  rpc,
  role,
  actorId,
}: Props) {
  const modes = businessControlModes(role);

  const [mode, setMode] = useState<Mode>(
    modes[0] ?? "inventory",
  );

  const [location, setLocation] = useState("");

  const mutation = useBusinessMutation(rpc);

  const access = useRead<Access>(
    rpc,
    services[mode],
    "locations",
    {},
    mutation.revision,
    modes.includes(mode),
  );

  const locations =
    Array.isArray(access.data?.locations)
      ? access.data.locations
      : [];

  const locationId =
    locations.some(item => item.id === location)
      ? location
      : locations[0]?.id ?? "";

  const panelProps: PanelProps = {
    rpc,
    role,
    actorId,
    locationId,
    locations,
    mutation,
  };

  if (!modes.length) {
    return <p role="alert">Your role has no business control access.</p>;
  }

  return (
    <section className="grbc">
      <header className="grbc-heading">
        <div>
          <small>GOLDEN ROSE PERFUME</small>
          <h2>Business Controls</h2>
          <p>Inventory, retail reconciliation, sales opportunities and accounting.</p>
        </div>

        <button
          type="button"
          disabled={mutation.busy}
          onClick={mutation.refresh}
        >
          Refresh records
        </button>
      </header>

      <nav className="grbc-actions" aria-label="Business control modules">
        {modes.map(item => (
          <button
            key={item}
            type="button"
            className={mode === item ? "grbc-primary" : ""}
            aria-pressed={mode === item}
            disabled={mutation.blocked}
            onClick={() => {
              setMode(item);
              setLocation("");
            }}
          >
            {labels[item]}
          </button>
        ))}
      </nav>

      <ReadFeedback {...access} />

      {locations.length > 0 && (
        <label className="grbc-location">
          Authorized business location
          <select
            value={locationId}
            disabled={mutation.blocked}
            onChange={event => setLocation(event.target.value)}
          >
            {locations.map(item => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
      )}

      {mutation.busy && (
        <p role="status">Submitting protected business operation…</p>
      )}

      {mutation.error && (
        <p role="alert" className="grbc-error">
          {mutation.error}
        </p>
      )}

      {mutation.notice && (
        <p role="status" className="grbc-notice">
          {mutation.notice}
        </p>
      )}

      {mutation.pending && !mutation.busy && (
        <Panel title="Unconfirmed operation">
          <p>
            The original request is retained in this session.
            Check refreshed records before releasing or resubmitting it.
          </p>

          <div className="grbc-actions">
            <button type="button" onClick={mutation.retry}>
              Retry same request
            </button>

            <button type="button" onClick={mutation.release}>
              Release after checking records
            </button>
          </div>
        </Panel>
      )}

      {!access.loading && !access.error && !locationId && (
        <p role="status">No authorized active location was returned.</p>
      )}

      {locationId && (
        <div className="grbc-body" key={`${mode}:${locationId}`}>
          {mode === "inventory" && <InventoryControls {...panelProps} />}

          {mode === "shifts" && <ShiftControls {...panelProps} />}

          {mode === "crm" && <PipelineControls {...panelProps} />}

          {mode === "ledger" && (
            <LedgerControls
              {...panelProps}
              accounts={access.data?.accounts ?? []}
            />
          )}
        </div>
      )}
    </section>
  );
}
