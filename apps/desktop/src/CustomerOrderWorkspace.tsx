
import {
  useCallback,
  useRef,
  useState,
  type FormEvent,
} from "react";

import {
  ArrowLeft,
  ArrowRight,
  ClipboardList,
  FileText,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Truck,
  WalletCards,
} from "lucide-react";

import type {
  DesktopApi,
  StaffIdentity,
} from "./api";

import { money } from "./domain";
import { useResource } from "./stock-hooks";

import "./stock-workspace.css";

/* =========================================================
   GOLDEN ROSE PERFUME
   NATIVE CUSTOMER ORDER MANAGEMENT

   Uses the authoritative database services:

   gr_customer_order_manage
   gr_whatsapp_order_review

   No direct inventory or payment mutation is
   performed by this renderer.
   ========================================================= */

interface Props {
  api: DesktopApi;
  staff: StaffIdentity;
}

const PAGE_SIZE = 20;

const REFERENCE =
  /^GR-WA-[0-9]{7,18}$/;

const UUID =
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

const SHARE_TOKEN =
  /^[a-f0-9]{64}$/;

const SITE =
  "https://goldenroseperfume.com.ng";

type OrderStatus =
  | "prepared"
  | "contacted"
  | "confirmed"
  | "cancelled";

type Command =
  | "review"
  | "issue"
  | "advance"
  | "cancel";

type Fulfilment =
  | "preparing"
  | "dispatched"
  | "delivered";

interface OrderItem {
  variantId: string;
  name: string;
  sku?: string | null;
  sizeMl?: number | null;
  quantity: number;
  priceMinor: number;
}

interface OrderInvoice {
  number: string;
  state: string;
  totalMinor: number;
  paidMinor: number;
  balanceMinor: number | null;
}

interface OrderTracking {
  stage: string;
  invoice: OrderInvoice | null;
  events?: {
    stage: string;
    at: string;
  }[];
}

interface OrderStore {
  id: string;
  name: string;
  billingConfigured: boolean;
}

interface OrderSummary {
  reference: string;
  customerName: string;
  phone: string;
  status: OrderStatus;
  totalMinor: number;
  updatedAt: string;
  tracking: OrderTracking;
}

interface ReviewedOrder extends OrderSummary {
  email: string | null;
  delivery: string;
  items: OrderItem[];
  originalItems: OrderItem[];
  originalTotalMinor: number;
  revision: number;
  storeId: string | null;
  shareToken: string | null;
  expiresAt: string | null;
  invoiceId: string | null;
  stores: OrderStore[];
}

interface OrderPage {
  items: OrderSummary[];
  hasMore: boolean;
}

/* =========================================================
   VALIDATION
   ========================================================= */

function record(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function amount(
  value: unknown,
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function validDate(
  value: unknown,
): value is string {
  return (
    typeof value === "string" &&
    Number.isFinite(Date.parse(value))
  );
}

function validId(
  value: unknown,
): value is string {
  return (
    typeof value === "string" &&
    UUID.test(value)
  );
}

function optionalId(
  value: unknown,
): boolean {
  return value === null || validId(value);
}

function optionalText(
  value: unknown,
): boolean {
  return (
    value === null ||
    typeof value === "string"
  );
}

function isStatus(
  value: unknown,
): value is OrderStatus {
  return (
    value === "prepared" ||
    value === "contacted" ||
    value === "confirmed" ||
    value === "cancelled"
  );
}

function validInvoice(
  value: unknown,
): value is OrderInvoice {
  return (
    record(value) &&
    typeof value.number === "string" &&
    typeof value.state === "string" &&
    amount(value.totalMinor) &&
    amount(value.paidMinor) &&
    (
      value.balanceMinor === null ||
      amount(value.balanceMinor)
    )
  );
}

function validTracking(
  value: unknown,
): value is OrderTracking {
  return (
    record(value) &&
    typeof value.stage === "string" &&
    (
      value.invoice === null ||
      validInvoice(value.invoice)
    ) &&
    (
      value.events === undefined ||
      (
        Array.isArray(value.events) &&
        value.events.every(event =>
          record(event) &&
          typeof event.stage === "string" &&
          validDate(event.at)
        )
      )
    )
  );
}

function validItem(
  value: unknown,
): value is OrderItem {
  return (
    record(value) &&
    validId(value.variantId) &&
    typeof value.name === "string" &&
    value.name.trim().length > 0 &&
    typeof value.quantity === "number" &&
    Number.isSafeInteger(value.quantity) &&
    value.quantity >= 1 &&
    value.quantity <= 20 &&
    amount(value.priceMinor) &&
    (
      value.sku === undefined ||
      optionalText(value.sku)
    ) &&
    (
      value.sizeMl === undefined ||
      value.sizeMl === null ||
      (
        typeof value.sizeMl === "number" &&
        Number.isFinite(value.sizeMl) &&
        value.sizeMl >= 0
      )
    )
  );
}

function validStore(
  value: unknown,
): value is OrderStore {
  return (
    record(value) &&
    validId(value.id) &&
    typeof value.name === "string" &&
    typeof value.billingConfigured === "boolean"
  );
}

function validSummary(
  value: unknown,
): value is OrderSummary {
  return (
    record(value) &&
    typeof value.reference === "string" &&
    REFERENCE.test(value.reference) &&
    typeof value.customerName === "string" &&
    typeof value.phone === "string" &&
    isStatus(value.status) &&
    amount(value.totalMinor) &&
    validDate(value.updatedAt) &&
    validTracking(value.tracking)
  );
}

function validReviewedOrder(
  value: unknown,
): value is ReviewedOrder {
  if (!record(value)) return false;

  return (
    validSummary(value) &&
    optionalText(value.email) &&
    typeof value.delivery === "string" &&
    Array.isArray(value.items) &&
    value.items.every(validItem) &&
    Array.isArray(value.originalItems) &&
    value.originalItems.every(validItem) &&
    amount(value.originalTotalMinor) &&
    amount(value.revision) &&
    optionalId(value.storeId) &&
    optionalId(value.invoiceId) &&
    (
      value.shareToken === null ||
      (
        typeof value.shareToken === "string" &&
        SHARE_TOKEN.test(value.shareToken)
      )
    ) &&
    (
      value.expiresAt === null ||
      validDate(value.expiresAt)
    ) &&
    Array.isArray(value.stores) &&
    value.stores.every(validStore)
  );
}

/* =========================================================
   FORMATTING
   ========================================================= */

const stages: Record<string, string> = {
  prepared: "Awaiting availability review",
  contacted: "Customer contacted",
  confirmed: "Products reviewed",
  cancelled: "Cancelled",
  awaiting_payment: "Awaiting bank transfer",
  partially_paid: "Partial payment verified",
  paid: "Payment verified",
  preparing: "Preparing order",
  dispatched: "Dispatched",
  delivered: "Delivered",
  invoice_voided: "Invoice voided",
};

function stageLabel(value: string) {
  return stages[value] ?? "Status unavailable";
}

function dateLabel(value: string) {
  if (!validDate(value)) {
    return "Date unavailable";
  }

  return new Date(value).toLocaleString(
    "en-NG",
    {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Africa/Lagos",
    },
  );
}

function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : "The order operation could not be confirmed.";
}

function rpcError(error: {
  code?: string;
  message: string;
}) {
  if (
    error.code === "42501" ||
    error.code === "GR403"
  ) {
    return new Error(
      "An active owner session is required.",
    );
  }

  if (
    error.code === "PGRST202" ||
    error.code === "42883"
  ) {
    return new Error(
      "The order-review database service is unavailable. Confirm the existing order SQL has been deployed.",
    );
  }

  if (
    [
      "22023",
      "GR422",
      "GR409",
      "GR404",
    ].includes(error.code ?? "")
  ) {
    return new Error(error.message);
  }

  if (
    error.code === "40001" ||
    error.code === "40P01"
  ) {
    return new Error(
      "Another transaction changed this order. Refresh its current state before retrying.",
    );
  }

  if (error.code === "23514") {
    return new Error(
      "Inventory availability changed. Refresh the order before continuing.",
    );
  }

  return new Error(
    "The database did not confirm this operation. Refresh the order and inspect its latest state before retrying.",
  );
}

/* =========================================================
   AUTHORITATIVE OWNER ACCESS
   ========================================================= */

async function verifyOwner(
  api: DesktopApi,
  staff: StaffIdentity,
) {
  if (staff.role !== "owner") {
    throw new Error(
      "Customer order management requires owner access.",
    );
  }

  const access = await api.verify();

  if (
    access.kind !== "staff" ||
    access.staff.role !== "owner" ||
    access.staff.id !== staff.id
  ) {
    throw new Error(
      "Your owner session could not be verified.",
    );
  }
}

/* =========================================================
   CUSTOMER ORDER API
   ========================================================= */

async function loadOrderPage(
  api: DesktopApi,
  staff: StaffIdentity,
  offset: number,
): Promise<OrderPage> {
  await verifyOwner(api, staff);

  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset > 100000
  ) {
    throw new Error(
      "Invalid order page.",
    );
  }

  const { data, error } =
    await api.auth
      .rpc("gr_customer_order_manage", {
        p_action: "list",
        p_input: { offset },
      })
      .abortSignal(
        AbortSignal.timeout(25000),
      );

  if (error) throw rpcError(error);

  await verifyOwner(api, staff);

  if (
    !record(data) ||
    !Array.isArray(data.items) ||
    !data.items.every(validSummary) ||
    typeof data.hasMore !== "boolean"
  ) {
    throw new Error(
      "The customer order service returned unexpected information.",
    );
  }

  return {
    items: data.items,
    hasMore: data.hasMore,
  };
}

async function loadReviewedOrder(
  api: DesktopApi,
  staff: StaffIdentity,
  reference: string,
): Promise<ReviewedOrder> {
  await verifyOwner(api, staff);

  if (!REFERENCE.test(reference)) {
    throw new Error(
      "Invalid customer order reference.",
    );
  }

  const { data, error } =
    await api.auth
      .rpc("gr_whatsapp_order_review", {
        p_reference: reference,
        p_action: "get",
        p_input: {},
      })
      .abortSignal(
        AbortSignal.timeout(25000),
      );

  if (error) throw rpcError(error);

  await verifyOwner(api, staff);

  if (
    !validReviewedOrder(data) ||
    data.reference !== reference
  ) {
    throw new Error(
      "The order-review service returned unexpected information.",
    );
  }

  return data;
}

async function changeOrder(
  api: DesktopApi,
  staff: StaffIdentity,
  order: ReviewedOrder,
  command: Command,
  fields: Record<string, unknown>,
): Promise<ReviewedOrder> {
  await verifyOwner(api, staff);

  if (
    !REFERENCE.test(order.reference) ||
    !validDate(order.updatedAt)
  ) {
    throw new Error(
      "Refresh the order before making changes.",
    );
  }

  /*
   * The original server timestamp protects
   * against stale or competing updates.
   */

  const { data, error } =
    await api.auth
      .rpc("gr_whatsapp_order_review", {
        p_reference: order.reference,
        p_action: command,

        p_input: {
          ...fields,
          confirm: true,
          expectedUpdatedAt: order.updatedAt,
        },
      })
      .abortSignal(
        AbortSignal.timeout(60000),
      );

  if (error) throw rpcError(error);

  await verifyOwner(api, staff);

  if (
    !validReviewedOrder(data) ||
    data.reference !== order.reference
  ) {
    throw new Error(
      "The update response could not be verified. Inspect the live order before attempting another operation.",
    );
  }

  return data;
}

/* =========================================================
   SHARED FEEDBACK
   ========================================================= */

function Feedback({
  loading,
  error,
  retry,
}: {
  loading: boolean;
  error: string;
  retry: () => void;
}) {
  if (loading) {
    return (
      <p className="gs-notice" role="status">
        Retrieving customer order information…
      </p>
    );
  }

  if (!error) return null;

  return (
    <section className="gs-panel">
      <p
        className="gs-notice gs-notice--error"
        role="alert"
      >
        {error}
      </p>

      <div className="gs-actions">
        <button
          type="button"
          className="gd-secondary"
          onClick={retry}
        >
          <RefreshCw size={15} />
          Retry
        </button>
      </div>
    </section>
  );
}

/* =========================================================
   CONFIRMATION FIELD
   ========================================================= */

function Confirmation({
  label,
}: {
  label: string;
}) {
  return (
    <label
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 10,
        lineHeight: 1.6,
      }}
    >
      <input
        type="checkbox"
        name="confirm"
        required
      />

      <span>{label}</span>
    </label>
  );
}

/* =========================================================
   PRODUCT REVIEW
   ========================================================= */

function ReviewForm({
  order,
  busy,
  submit,
  report,
}: {
  order: ReviewedOrder;
  busy: boolean;

  submit: (
    fields: Record<string, unknown>,
  ) => void;

  report: (message: string) => void;
}) {
  const current = new Map(
    order.items.map(item => [
      item.variantId,
      item.quantity,
    ]),
  );

  function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (busy) return;

    const form =
      new FormData(event.currentTarget);

    if (form.get("confirm") !== "on") {
      report(
        "Confirm the approved product selection.",
      );

      return;
    }

    const storeId =
      String(form.get("storeId") ?? "");

    const note =
      String(form.get("note") ?? "").trim();

    if (
      !validId(storeId) ||
      !order.stores.some(
        store => store.id === storeId,
      )
    ) {
      report(
        "Select a valid fulfilment store.",
      );

      return;
    }

    if (note.length > 500) {
      report(
        "The review note cannot exceed 500 characters.",
      );

      return;
    }

    const seen = new Set<string>();

    const items: {
      variantId: string;
      quantity: number;
    }[] = [];

    for (const original of order.originalItems) {
      const raw = String(
        form.get(
          `quantity:${original.variantId}`,
        ) ?? "",
      );

      const quantity = Number(raw);

      if (
        !/^(0|[1-9][0-9]?)$/.test(raw) ||
        !Number.isSafeInteger(quantity) ||
        quantity < 0 ||
        quantity > original.quantity ||
        quantity > 20 ||
        seen.has(original.variantId)
      ) {
        report(
          `Invalid approved quantity for ${original.name}.`,
        );

        return;
      }

      seen.add(original.variantId);

      items.push({
        variantId: original.variantId,
        quantity,
      });
    }

    const approvedCount =
      items.filter(
        item => item.quantity > 0,
      ).length;

    if (
      items.length > 50 ||
      approvedCount < 1 ||
      approvedCount > 30
    ) {
      report(
        "Keep between one and thirty available products, or cancel the order.",
      );

      return;
    }

    submit({
      storeId,
      note,
      items,
    });
  }

  return (
    <section className="gs-panel">
      <div className="gs-section-heading">
        <h3>
          <ShoppingBag size={19} />

          Review product availability
        </h3>
      </div>

      <p className="gs-muted">
        Reduce quantities for unavailable
        fragrances. Enter zero to remove an
        item. The database verifies current
        stock and recalculates approved prices.
      </p>

      <form
        className="gs-workspace"
        onSubmit={handleSubmit}
      >
        <label>
          Fulfilment store

          <select
            name="storeId"
            required
            disabled={busy}
            defaultValue={
              order.storeId ??
              order.stores[0]?.id ??
              ""
            }
            style={{ width: "100%" }}
          >
            {!order.stores.length && (
              <option value="">
                No active stores
              </option>
            )}

            {order.stores.map(store => (
              <option
                key={store.id}
                value={store.id}
              >
                {store.name}
              </option>
            ))}
          </select>
        </label>

        <div className="gs-table-scroll">
          <table className="gs-table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Original quantity</th>
                <th>Approved quantity</th>
                <th>Original unit price</th>
              </tr>
            </thead>

            <tbody>
              {order.originalItems.map(item => (
                <tr key={item.variantId}>
                  <td>
                    <strong>
                      {item.name}
                    </strong>

                    <small>
                      {item.sku || ""}
                      {item.sizeMl
                        ? ` · ${item.sizeMl} ml`
                        : ""}
                    </small>
                  </td>

                  <td>
                    {item.quantity}
                  </td>

                  <td>
                    <input
                      name={
                        `quantity:${item.variantId}`
                      }
                      aria-label={
                        `Approved quantity for ${item.name}`
                      }
                      type="number"
                      min={0}
                      max={item.quantity}
                      step={1}
                      required
                      disabled={busy}
                      defaultValue={
                        current.get(
                          item.variantId,
                        ) ?? 0
                      }
                      style={{
                        width: 85,
                        minHeight: 36,
                      }}
                    />
                  </td>

                  <td>
                    {money(item.priceMinor)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <label>
          Review note (optional)

          <textarea
            name="note"
            rows={3}
            maxLength={500}
            disabled={busy}
            placeholder="Availability or delivery information"
            style={{ width: "100%" }}
          />
        </label>

        <Confirmation
          label="I confirm the approved products and fulfilment location."
        />

        <div className="gs-actions">
          <button
            type="submit"
            className="gd-primary"
            disabled={
              busy ||
              !order.stores.length
            }
          >
            {busy
              ? "Updating order…"
              : "Save reviewed order"}
          </button>
        </div>
      </form>
    </section>
  );
}

/* =========================================================
   REVIEWED PRODUCT SUMMARY
   ========================================================= */

function ReviewedProducts({
  order,
}: {
  order: ReviewedOrder;
}) {
  return (
    <section className="gs-panel">
      <h3>Current order products</h3>

      <div className="gs-table-scroll">
        <table className="gs-table">
          <thead>
            <tr>
              <th>Fragrance</th>
              <th>Quantity</th>
              <th>Unit price</th>
              <th>Total</th>
            </tr>
          </thead>

          <tbody>
            {order.items.map(item => (
              <tr key={item.variantId}>
                <td>
                  <strong>
                    {item.name}
                  </strong>

                  <small>
                    {item.sku || ""}
                  </small>
                </td>

                <td>
                  {item.quantity}
                </td>

                <td>
                  {money(item.priceMinor)}
                </td>

                <td>
                  {money(
                    item.priceMinor *
                    item.quantity,
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="gs-form-grid">
        <article className="gs-metric">
          <span>Original requested total</span>

          <strong>
            {money(
              order.originalTotalMinor,
            )}
          </strong>
        </article>

        <article className="gs-metric">
          <span>Current product total</span>

          <strong>
            {money(order.totalMinor)}
          </strong>
        </article>
      </div>
    </section>
  );
}

/* =========================================================
   CUSTOMER SHARING

   The customer receives the tokenized public
   review link, never the owner's authenticated
   management session.

   A manual copy fallback remains available
   when native clipboard access is restricted.
   ========================================================= */

function CustomerSharing({
  order,
}: {
  order: ReviewedOrder;
}) {
  const [feedback, setFeedback] =
    useState("");

  if (
    !order.shareToken ||
    !SHARE_TOKEN.test(order.shareToken) ||
    !order.expiresAt ||
    Date.parse(order.expiresAt) <= Date.now() ||
    order.status === "cancelled" ||
    order.tracking.stage === "invoice_voided"
  ) {
    return (
      <section className="gs-panel">
        <h3>Customer review link</h3>

        <p className="gs-muted">
          Review the order first to generate
          a valid customer link.
        </p>
      </section>
    );
  }

  const url =
    `${SITE}/order-review/` +
    encodeURIComponent(order.shareToken);

  const invoice =
    order.tracking.invoice;

  const awaitingPayment =
    invoice?.state === "issued" &&
    invoice.balanceMinor !== null &&
    invoice.balanceMinor > 0;

  const settled =
    invoice?.state === "issued" &&
    invoice.balanceMinor === 0;

  const message = [
    `Hello ${order.customerName},`,

    "Thank you for shopping with Golden Rose Perfume.",

    `Order reference: ${order.reference}`,

    "View your reviewed order:",

    url,

    awaitingPayment && invoice
      ? `Outstanding invoice balance: ${money(invoice.balanceMinor!)}`
      : settled
        ? "Your invoice payment has been fully verified."
        : `Reviewed product subtotal: ${money(order.totalMinor)}`,

    awaitingPayment
      ? "Please confirm the official bank account details with Golden Rose before making your transfer."
      : settled
        ? "We will communicate the next delivery arrangements."
        : "Please wait for the official invoice and payment instructions.",

    "Golden Rose Perfume.",
  ].join("\n\n");

  async function copyMessage() {
    try {
      await navigator.clipboard.writeText(
        message,
      );

      setFeedback(
        "Customer order message copied.",
      );

    } catch {
      setFeedback(
        "Select the message below and press Ctrl+C to copy it.",
      );
    }
  }

  return (
    <section className="gs-panel">
      <h3>Share reviewed order</h3>

      <p className="gs-muted">
        Copy the prepared message and send it
        to the customer through WhatsApp.
        Opening or copying a link does not
        confirm payment.
      </p>

      <label>
        Customer message

        <textarea
          value={message}
          readOnly
          rows={9}
          aria-label="Customer WhatsApp order message"
          onFocus={event =>
            event.currentTarget.select()
          }
          style={{
            width: "100%",
            resize: "vertical",
          }}
        />
      </label>

      <div className="gs-actions">
        <button
          type="button"
          className="gd-secondary"
          onClick={() => void copyMessage()}
        >
          Copy WhatsApp message
        </button>
      </div>

      {feedback && (
        <p
          className="gs-notice"
          role="status"
        >
          {feedback}
        </p>
      )}

      <p className="gs-muted">
        Link expires:
        {" "}
        {dateLabel(order.expiresAt)} WAT
      </p>
    </section>
  );
}

/* =========================================================
   REUSABLE CONFIRMED ACTION
   ========================================================= */

function ConfirmedAction({
  label,
  confirmation,
  busy,
  disabled = false,
  secondary = false,
  submit,
}: {
  label: string;
  confirmation: string;
  busy: boolean;
  disabled?: boolean;
  secondary?: boolean;
  submit: () => void;
}) {
  const [confirmed, setConfirmed] =
    useState(false);

  return (
    <form
      className="gs-workspace"
      onSubmit={event => {
        event.preventDefault();

        if (
          confirmed &&
          !busy &&
          !disabled
        ) {
          setConfirmed(false);
          submit();
        }
      }}
    >
      <label
        style={{
          display: "flex",
          gap: 10,
          alignItems: "flex-start",
          lineHeight: 1.6,
        }}
      >
        <input
          type="checkbox"
          checked={confirmed}
          disabled={busy || disabled}
          onChange={event =>
            setConfirmed(
              event.currentTarget.checked,
            )
          }
        />

        <span>{confirmation}</span>
      </label>

      <div className="gs-actions">
        <button
          type="submit"
          className={
            secondary
              ? "gd-secondary"
              : "gd-primary"
          }
          disabled={
            busy ||
            disabled ||
            !confirmed
          }
        >
          {busy
            ? "Updating order…"
            : label}
        </button>
      </div>
    </form>
  );
}

/* =========================================================
   INVOICE AND PAYMENT INFORMATION
   ========================================================= */

function FinancialSummary({
  order,
}: {
  order: ReviewedOrder;
}) {
  const invoice =
    order.tracking.invoice;

  return (
    <section className="gs-panel">
      <div className="gs-section-heading">
        <h3>
          <WalletCards size={19} />

          Invoice and payment
        </h3>
      </div>

      {!invoice ? (
        <p className="gs-muted">
          No official invoice has been linked
          to this order. Do not request payment
          until the approved invoice is issued.
        </p>
      ) : (
        <>
          <span className="gs-state">
            Invoice #{invoice.number}
            {" · "}
            {invoice.state}
          </span>

          <div className="gs-form-grid">
            <article className="gs-metric">
              <span>Invoice total</span>

              <strong>
                {money(invoice.totalMinor)}
              </strong>
            </article>

            <article className="gs-metric">
              <span>Verified payment</span>

              <strong>
                {money(invoice.paidMinor)}
              </strong>
            </article>

            <article className="gs-metric">
              <span>Outstanding balance</span>

              <strong>
                {invoice.balanceMinor === null
                  ? "Unavailable"
                  : money(invoice.balanceMinor)}
              </strong>
            </article>
          </div>

          {invoice.state === "voided" ? (
            <p
              className="gs-notice gs-notice--error"
              role="alert"
            >
              This invoice has been voided.
              Do not request further payment.
            </p>
          ) : (
            <p className="gs-muted">
              Open Invoices & Quotations in
              the desktop navigation and locate
              invoice #{invoice.number} to
              record bank-transfer evidence,
              verify payment or print the invoice.

              Refresh this order after completing
              payment verification.
            </p>
          )}
        </>
      )}
    </section>
  );
}

/* =========================================================
   ORDER ACTIVITY
   ========================================================= */

function OrderActivity({
  order,
}: {
  order: ReviewedOrder;
}) {
  return (
    <section className="gs-panel">
      <h3>Order activity</h3>

      {order.tracking.events?.length ? (
        <div className="gs-table-scroll">
          <table className="gs-table">
            <thead>
              <tr>
                <th>Status</th>
                <th>Date and time</th>
              </tr>
            </thead>

            <tbody>
              {order.tracking.events.map(
                (event, index) => (
                  <tr
                    key={
                      `${event.stage}:${event.at}:${index}`
                    }
                  >
                    <td>
                      {stageLabel(event.stage)}
                    </td>

                    <td>
                      {dateLabel(event.at)} WAT
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="gs-muted">
          No additional activity recorded.
        </p>
      )}

      <p className="gs-muted">
        Last updated:
        {" "}
        {dateLabel(order.updatedAt)} WAT
      </p>
    </section>
  );
}

/* =========================================================
   ORDER DETAIL WORKSPACE
   ========================================================= */

function OrderDetail({
  api,
  staff,
  reference,
  close,
}: Props & {
  reference: string;
  close: () => void;
}) {
  const [busy, setBusy] =
    useState(false);

  const [notice, setNotice] =
    useState("");

  const [error, setError] =
    useState("");

  const lock = useRef(false);

  const loader = useCallback(
    () =>
      loadReviewedOrder(
        api,
        staff,
        reference,
      ),

    [api, staff, reference],
  );

  const resource = useResource(loader);

  const order = resource.data;

  async function execute(
    command: Command,
    fields: Record<string, unknown> = {},
  ) {
    if (
      !order ||
      lock.current ||
      busy ||
      resource.loading
    ) {
      return;
    }

    lock.current = true;

    setBusy(true);
    setNotice("");
    setError("");

    try {
      await changeOrder(
        api,
        staff,
        order,
        command,
        fields,
      );

      const messages: Record<
        Command,
        string
      > = {
        review:
          "Order reviewed. The customer link is ready.",

        issue:
          "Invoice issued and inventory reserved successfully.",

        advance:
          "Order fulfilment updated successfully.",

        cancel:
          "Customer order cancelled. Its historical record has been retained.",
      };

      setNotice(messages[command]);

    } catch (issue) {
      setError(
        errorMessage(issue),
      );

    } finally {
      /*
       * Always retrieve the authoritative state.
       *
       * An uncertain network response must never
       * cause an automatic financial retry.
       */

      resource.refresh();

      lock.current = false;
      setBusy(false);
    }
  }

  const invoice =
    order?.tracking.invoice;

  const stage =
    order?.tracking.stage;

  const cancelled =
    order?.status === "cancelled" ||
    stage === "invoice_voided";

  const canReview =
    Boolean(
      order &&
      !order.invoiceId &&
      !invoice &&
      !cancelled,
    );

  const canIssue =
    Boolean(
      canReview &&
      order &&
      order.revision > 0 &&
      order.status === "confirmed",
    );

  const store =
    order?.stores.find(
      entry => entry.id === order.storeId,
    );

  const next: Fulfilment | null =
    stage === "paid"
      ? "preparing"
      : stage === "preparing"
        ? "dispatched"
        : stage === "dispatched"
          ? "delivered"
          : null;

  return (
    <section className="gs-workspace">
      <div className="gs-actions">
        <button
          type="button"
          className="gd-secondary"
          disabled={busy}
          onClick={close}
        >
          <ArrowLeft size={16} />

          Customer orders
        </button>

        <button
          type="button"
          className="gd-secondary"
          disabled={
            busy ||
            resource.loading
          }
          onClick={resource.refresh}
        >
          <RefreshCw size={16} />

          Refresh order
        </button>
      </div>

      {notice && (
        <p
          className="gs-notice"
          role="status"
        >
          {notice}
        </p>
      )}

      {error && (
        <p
          className="gs-notice gs-notice--error"
          role="alert"
        >
          {error}
        </p>
      )}

      <Feedback
        loading={resource.loading}
        error={resource.error}
        retry={resource.refresh}
      />

      {order && (
        <>
          <header className="gs-panel">
            <div className="gs-section-heading">
              <div>
                <span className="gs-kicker">
                  CUSTOMER ORDER
                </span>

                <h2>{order.reference}</h2>
              </div>

              <span className="gs-state">
                {stageLabel(
                  order.tracking.stage,
                )}
              </span>
            </div>

            <p className="gs-muted">
              Review revision:
              {" "}
              {order.revision}
            </p>
          </header>

          <section className="gs-panel">
            <h3>Customer information</h3>

            <div className="gs-form-grid">
              <article>
                <p className="gs-muted">
                  Customer
                </p>

                <strong>
                  {order.customerName}
                </strong>
              </article>

              <article>
                <p className="gs-muted">
                  Phone
                </p>

                <strong>
                  {order.phone ||
                    "Not provided"}
                </strong>
              </article>

              <article>
                <p className="gs-muted">
                  Email
                </p>

                <span
                  style={{
                    overflowWrap: "anywhere",
                  }}
                >
                  {order.email ||
                    "Not provided"}
                </span>
              </article>

              <article>
                <p className="gs-muted">
                  Delivery information
                </p>

                <span
                  style={{
                    whiteSpace: "pre-wrap",
                    overflowWrap: "anywhere",
                  }}
                >
                  {order.delivery ||
                    "Delivery or collection to be arranged."}
                </span>
              </article>
            </div>
          </section>

          {cancelled && (
            <p
              className="gs-notice gs-notice--error"
              role="alert"
            >
              This order or its invoice has
              been cancelled. Do not request
              further payment.
            </p>
          )}

          {canReview && (
            <ReviewForm
              key={order.updatedAt}
              order={order}
              busy={busy}
              report={setError}
              submit={fields =>
                void execute(
                  "review",
                  fields,
                )
              }
            />
          )}

          <ReviewedProducts
            order={order}
          />

          {canIssue && (
            <section className="gs-panel">
              <div className="gs-section-heading">
                <h3>
                  <FileText size={19} />

                  Issue official invoice
                </h3>
              </div>

              <p className="gs-muted">
                The database verifies current
                availability and reserves the
                approved inventory when the
                invoice is issued.
              </p>

              <strong>
                {store?.name ||
                  "No fulfilment store selected"}
              </strong>

              {!store?.billingConfigured && (
                <p
                  className="gs-notice gs-notice--error"
                  role="alert"
                >
                  Configure the official invoice
                  issuer in Invoices & Quotations
                  before issuing this invoice.
                </p>
              )}

              <ConfirmedAction
                key={`issue:${order.updatedAt}`}
                busy={busy}
                disabled={
                  !store?.billingConfigured
                }
                label="Issue official invoice"
                confirmation="I authorize this invoice and the reservation of its approved inventory."
                submit={() =>
                  void execute("issue")
                }
              />
            </section>
          )}

          <FinancialSummary
            order={order}
          />

          <CustomerSharing
            key={
              order.shareToken ??
              order.reference
            }
            order={order}
          />

          {order.invoiceId &&
            invoice?.state === "issued" &&
            invoice.balanceMinor === 0 &&
            !cancelled &&
            next && (
              <section className="gs-panel">
                <div className="gs-section-heading">
                  <h3>
                    <Truck size={19} />

                    Order fulfilment
                  </h3>
                </div>

                <p className="gs-muted">
                  Payment has been verified
                  against the linked invoice.
                </p>

                <ConfirmedAction
                  key={
                    `${next}:${order.updatedAt}`
                  }
                  busy={busy}
                  label={
                    next === "preparing"
                      ? "Begin order preparation"
                      : next === "dispatched"
                        ? "Confirm dispatch"
                        : "Confirm delivery"
                  }
                  confirmation={
                    next === "preparing"
                      ? "I confirm that preparation is beginning. The backend will deduct reserved stock according to its transaction rules."
                      : next === "dispatched"
                        ? "I confirm the order has been handed over for dispatch."
                        : "I confirm the customer has received the order."
                  }
                  submit={() =>
                    void execute(
                      "advance",
                      { status: next },
                    )
                  }
                />
              </section>
            )}

          {stage === "delivered" && (
            <section className="gs-panel">
              <div className="gs-actions">
                <PackageCheck size={23} />

                <strong>
                  Order delivered successfully
                </strong>
              </div>

              <p className="gs-muted">
                Customer fulfilment is complete.
              </p>
            </section>
          )}

          <OrderActivity
            order={order}
          />

          {canReview && (
            <section className="gs-panel">
              <h3>Cancel customer request</h3>

              <p className="gs-muted">
                Cancellation preserves the
                customer's historical request.
                Existing issued invoices must
                be resolved through billing.
              </p>

              <ConfirmedAction
                key={`cancel:${order.updatedAt}`}
                busy={busy}
                secondary
                label="Cancel order"
                confirmation="I confirm this request should be cancelled without requesting payment."
                submit={() =>
                  void execute("cancel")
                }
              />
            </section>
          )}
        </>
      )}
    </section>
  );
}

/* =========================================================
   CUSTOMER ORDER REGISTER
   ========================================================= */

function CustomerOrderRegister({
  api,
  staff,
}: Props) {
  const [offset, setOffset] =
    useState(0);

  const [selected, setSelected] =
    useState<string | null>(null);

  const [reference, setReference] =
    useState("");

  const [searchError, setSearchError] =
    useState("");

  const loader = useCallback(
    () =>
      loadOrderPage(
        api,
        staff,
        offset,
      ),

    [api, staff, offset],
  );

  const orders = useResource(loader);

  function search(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    const normalized =
      reference.trim().toUpperCase();

    if (!REFERENCE.test(normalized)) {
      setSearchError(
        "Enter a valid GR-WA customer order reference.",
      );

      return;
    }

    setSearchError("");
    setSelected(normalized);
  }

  if (selected) {
    return (
      <OrderDetail
        key={selected}
        api={api}
        staff={staff}
        reference={selected}
        close={() => {
          setSelected(null);
          orders.refresh();
        }}
      />
    );
  }

  return (
    <section className="gs-workspace">
      <header className="gs-heading">
        <div>
          <span className="gs-kicker">
            CUSTOMER FULFILMENT
          </span>

          <h2>Customer orders</h2>

          <p>
            Review online orders, approve
            available products, issue invoices
            and manage verified fulfilment.
          </p>
        </div>

        <span className="gs-state">
          <ShieldCheck size={14} />

          Owner access
        </span>
      </header>

      <section className="gs-panel">
        <form
          className="gs-search"
          onSubmit={search}
        >
          <label
            className="gs-search-input"
          >
            <ClipboardList size={17} />

            <input
              type="text"
              value={reference}
              maxLength={24}
              aria-label="Customer order reference"
              placeholder="Enter GR-WA order reference"
              onChange={event => {
                setReference(
                  event.currentTarget.value,
                );

                setSearchError("");
              }}
            />
          </label>

          <button
            type="submit"
            className="gd-primary"
          >
            Find order
          </button>

          <button
            type="button"
            className="gd-secondary"
            disabled={orders.loading}
            onClick={orders.refresh}
          >
            <RefreshCw size={15} />

            Refresh
          </button>
        </form>

        {searchError && (
          <p
            className="gs-notice gs-notice--error"
            role="alert"
          >
            {searchError}
          </p>
        )}

        <Feedback
          loading={orders.loading}
          error={orders.error}
          retry={orders.refresh}
        />

        {orders.data && (
          <>
            <div className="gs-table-scroll">
              <table className="gs-table">
                <thead>
                  <tr>
                    <th>Order reference</th>
                    <th>Customer</th>
                    <th>Phone</th>
                    <th>Product total</th>
                    <th>Payment / order status</th>
                    <th>Action</th>
                  </tr>
                </thead>

                <tbody>
                  {orders.data.items.map(order => (
                    <tr key={order.reference}>
                      <td>
                        <strong>
                          {order.reference}
                        </strong>

                        <small>
                          {dateLabel(
                            order.updatedAt,
                          )}
                        </small>
                      </td>

                      <td>
                        {order.customerName}
                      </td>

                      <td>
                        {order.phone}
                      </td>

                      <td>
                        {money(order.totalMinor)}
                      </td>

                      <td>
                        <span className="gs-state">
                          {stageLabel(
                            order.tracking.stage,
                          )}
                        </span>
                      </td>

                      <td>
                        <button
                          type="button"
                          className="gd-secondary"
                          onClick={() =>
                            setSelected(
                              order.reference,
                            )
                          }
                        >
                          Review

                          <ArrowRight size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}

                  {!orders.data.items.length && (
                    <tr>
                      <td colSpan={6}>
                        No customer orders found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <nav
              className="gs-pagination"
              aria-label="Customer order pages"
            >
              <button
                type="button"
                className="gd-secondary"
                disabled={offset === 0}
                onClick={() =>
                  setOffset(
                    Math.max(
                      0,
                      offset - PAGE_SIZE,
                    ),
                  )
                }
              >
                <ArrowLeft size={15} />

                Previous
              </button>

              <span>
                Page
                {" "}
                {Math.floor(
                  offset / PAGE_SIZE,
                ) + 1}
              </span>

              <button
                type="button"
                className="gd-secondary"
                disabled={
                  !orders.data.hasMore ||
                  offset + PAGE_SIZE > 100000
                }
                onClick={() =>
                  setOffset(
                    offset + PAGE_SIZE,
                  )
                }
              >
                Next

                <ArrowRight size={15} />
              </button>
            </nav>
          </>
        )}
      </section>
    </section>
  );
}

/* =========================================================
   PROTECTED MODULE ENTRY POINT

   Navigation restrictions are supplementary.
   Supabase independently enforces authorization
   for every read and mutation.
   ========================================================= */

export function DesktopCustomerOrders({
  api,
  staff,
}: Props) {
  if (staff.role !== "owner") {
    return (
      <section className="gs-panel">
        <ShieldCheck size={28} />

        <h3>Owner access required</h3>

        <p className="gs-muted">
          Customer order management is restricted
          to authorized business owners.
        </p>
      </section>
    );
  }

  return (
    <CustomerOrderRegister
      key={staff.id}
      api={api}
      staff={staff}
    />
  );
}
