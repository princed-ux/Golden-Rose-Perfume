import {
  useCallback,
  useState,
  type FormEvent,
} from "react";

import {
  ArrowLeft,
  ArrowRight,
  MessageCircle,
  ReceiptText,
  RefreshCw,
  Search,
} from "lucide-react";

import type {
  DesktopApi,
  StaffIdentity,
} from "./api";

import { money } from "./domain";
import { Modal, Receipt } from "./dialogs";
import { useResource } from "./stock-hooks";

import {
  loadSales,
  loadSalesReceipt,
  loadEnquiries,
  changeEnquiryStatus,
  SALES_PAGE_SIZE,
  ENQUIRY_PAGE_SIZE,
  type Enquiry,
  type EnquiryStatus,
  type SalesRecord,
} from "./sales-api";

import "./stock-workspace.css";

interface Props {
  api: DesktopApi;
  staff: StaffIdentity;
}

type Status = EnquiryStatus | "all";

const statusLabels: Record<EnquiryStatus, string> = {
  prepared: "Prepared",
  contacted: "In conversation",
  confirmed: "Confirmed",
  cancelled: "Cancelled",
};

function formatDate(value: string) {
  return new Date(value).toLocaleString("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Lagos",
  });
}

function message(error: unknown) {
  return error instanceof Error
    ? error.message
    : "The operation could not be completed.";
}

function Pagination({
  offset,
  limit,
  hasMore,
  change,
}: {
  offset: number;
  limit: number;
  hasMore: boolean;
  change: (value: number) => void;
}) {
  return (
    <nav
      className="gs-pagination"
      aria-label="Sales record pages"
    >
      <button
        className="gd-secondary"
        disabled={offset === 0}
        onClick={() =>
          change(Math.max(0, offset - limit))
        }
      >
        <ArrowLeft size={15} />
        Previous
      </button>

      <span>
        Page {Math.floor(offset / limit) + 1}
      </span>

      <button
        className="gd-secondary"
        disabled={!hasMore || offset + limit > 10000}
        onClick={() => change(offset + limit)}
      >
        Next
        <ArrowRight size={15} />
      </button>
    </nav>
  );
}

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
        Retrieving live sales recordsΓÇª
      </p>
    );
  }

  if (!error) return null;

  return (
    <div className="gs-recovery">
      <p
        className="gs-notice gs-notice--error"
        role="alert"
      >
        {error}
      </p>

      <button
        className="gd-secondary"
        onClick={retry}
      >
        <RefreshCw size={15} />
        Try again
      </button>
    </div>
  );
}

/* =========================================================
   VERIFIED HISTORICAL RECEIPTS
   ========================================================= */

function HistoricalReceipt({
  api,
  staff,
  saleId,
  close,
}: Props & {
  saleId: string;
  close: () => void;
}) {
  const loader = useCallback(
    () => loadSalesReceipt(api, staff, saleId),
    [api, staff, saleId],
  );

  const resource = useResource(loader);

  if (resource.data) {
    return (
      <Receipt
        receipt={resource.data}
        close={close}
      />
    );
  }

  return (
    <Modal
      title="Retrieve receipt"
      close={close}
    >
      <Feedback
        loading={resource.loading}
        error={resource.error}
        retry={resource.refresh}
      />
    </Modal>
  );
}

/* =========================================================
   COMPLETED POINT-OF-SALE TRANSACTIONS
   ========================================================= */

function CompletedSales({
  api,
  staff,
}: Props) {
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const [filters, setFilters] = useState({
    search: "",
    from: "",
    to: "",
    offset: 0,
  });

  const [receiptId, setReceiptId] =
    useState<string | null>(null);

  const loader = useCallback(
    () => loadSales(api, staff, filters),
    [api, staff, filters],
  );

  const sales = useResource(loader);

  function searchSales(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    setFilters({
      search: search.trim(),
      from,
      to,
      offset: 0,
    });
  }

  function reset() {
    setSearch("");
    setFrom("");
    setTo("");

    setFilters({
      search: "",
      from: "",
      to: "",
      offset: 0,
    });
  }

  const records = sales.data?.items ?? [];

  const pageTotal = records.reduce(
    (sum, record) => sum + record.totalMinor,
    0,
  );

  const pageUnits = records.reduce(
    (sum, record) => sum + record.units,
    0,
  );

  function renderSale(sale: SalesRecord) {
    return (
      <tr key={sale.saleId}>
        <td>
          <strong>
            GR-{String(sale.saleNumber).padStart(6, "0")}
          </strong>

          <small>{formatDate(sale.createdAt)}</small>
        </td>

        <td>
          {sale.customerName || "Walk-in customer"}
        </td>

        <td>{sale.locationName}</td>

        <td>{sale.units.toLocaleString("en-NG")}</td>

        <td>
          {sale.method === "bank_transfer"
            ? "Bank transfer"
            : sale.method === "card"
              ? "Card / POS"
              : sale.method === "split"
                ? "Split payment"
                : "Cash"}
        </td>

        <td>
          <strong>{money(sale.totalMinor)}</strong>
        </td>

        <td>
          <span className="gs-state">
            Completed
          </span>
        </td>

        <td>
          <button
            className="gd-secondary"
            onClick={() => setReceiptId(sale.saleId)}
          >
            <ReceiptText size={15} />
            Receipt
          </button>
        </td>
      </tr>
    );
  }

  return (
    <section className="gs-workspace">
      <section className="gs-panel">
        <form
          className="gs-search"
          onSubmit={searchSales}
        >
          <div className="gs-search-input">
            <Search size={17} />

            <input
              aria-label="Search sales"
              placeholder="Receipt number or customer"
              value={search}
              onChange={event =>
                setSearch(event.target.value)
              }
              maxLength={100}
            />
          </div>

          <label>
            From

            <input
              type="date"
              value={from}
              max={to || undefined}
              onChange={event =>
                setFrom(event.target.value)
              }
            />
          </label>

          <label>
            To

            <input
              type="date"
              value={to}
              min={from || undefined}
              onChange={event =>
                setTo(event.target.value)
              }
            />
          </label>

          <button
            type="submit"
            className="gd-primary"
          >
            Search
          </button>

          <button
            type="button"
            className="gd-secondary"
            onClick={reset}
          >
            Clear
          </button>

          <button
            type="button"
            className="gd-secondary"
            onClick={sales.refresh}
            disabled={sales.loading}
          >
            <RefreshCw size={15} />
            Refresh
          </button>
        </form>
      </section>

      <div className="gs-metric-grid">
        <article className="gs-metric">
          <span>Completed sales ┬╖ current page</span>
          <strong>
            {sales.data ? records.length : "ΓÇö"}
          </strong>
        </article>

        <article className="gs-metric">
          <span>Revenue ┬╖ current page</span>
          <strong>
            {sales.data &&
            Number.isSafeInteger(pageTotal)
              ? money(pageTotal)
              : "ΓÇö"}
          </strong>
        </article>

        <article className="gs-metric">
          <span>Units sold ┬╖ current page</span>
          <strong>
            {sales.data
              ? pageUnits.toLocaleString("en-NG")
              : "ΓÇö"}
          </strong>
        </article>
      </div>

      <section className="gs-panel">
        <div className="gs-section-heading">
          <h3>Completed POS transactions</h3>

          <span className="gs-muted">
            Verified sales records
          </span>
        </div>

        <Feedback
          loading={sales.loading}
          error={sales.error}
          retry={sales.refresh}
        />

        {sales.data && (
          <>
            <div className="gs-table-scroll">
              <table className="gs-table">
                <thead>
                  <tr>
                    <th>Receipt / date</th>
                    <th>Customer</th>
                    <th>Location</th>
                    <th>Units</th>
                    <th>Payment</th>
                    <th>Total</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>

                <tbody>
                  {records.map(renderSale)}

                  {!records.length && (
                    <tr>
                      <td colSpan={8}>
                        No completed transactions match these filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <Pagination
              offset={filters.offset}
              limit={SALES_PAGE_SIZE}
              hasMore={sales.data.hasMore}
              change={offset =>
                setFilters(current => ({
                  ...current,
                  offset,
                }))
              }
            />
          </>
        )}
      </section>

      {receiptId && (
        <HistoricalReceipt
          key={receiptId}
          api={api}
          staff={staff}
          saleId={receiptId}
          close={() => setReceiptId(null)}
        />
      )}
    </section>
  );
}

/* =========================================================
   WHATSAPP ENQUIRY DETAIL
   ========================================================= */

function EnquiryDetail({
  enquiry,
  close,
  update,
  busy,
}: {
  enquiry: Enquiry;
  close: () => void;
  update: (
    status: Exclude<EnquiryStatus, "prepared">,
  ) => void;
  busy: boolean;
}) {
  return (
    <Modal
      title={enquiry.reference}
      kicker="Customer enquiry"
      close={close}
      busy={busy}
    >
      <div className="gs-workspace">
        <div className="gs-form-grid">
          <article className="gs-panel">
            <h3>Customer</h3>

            <strong>{enquiry.customerName}</strong>
            <span>{enquiry.phone}</span>
            <span>{enquiry.email || "No email"}</span>

            <span className="gs-state">
              {statusLabels[enquiry.status]}
            </span>

            <p className="gs-muted">
              {formatDate(enquiry.createdAt)}
            </p>
          </article>

          <article className="gs-panel">
            <h3>Delivery information</h3>

            <p>
              {enquiry.delivery ||
                "No delivery instructions supplied."}
            </p>
          </article>
        </div>

        <div className="gs-table-scroll">
          <table className="gs-table">
            <thead>
              <tr>
                <th>Fragrance</th>
                <th>Quantity</th>
                <th>Unit price</th>
                <th>Estimated total</th>
              </tr>
            </thead>

            <tbody>
              {enquiry.items.map((item, index) => (
                <tr key={`${item.sku}:${index}`}>
                  <td>
                    <strong>{item.name}</strong>

                    <small>
                      {item.sku || ""}
                      {item.sizeMl
                        ? ` ┬╖ ${item.sizeMl} ml`
                        : ""}
                    </small>
                  </td>

                  <td>{item.quantity}</td>

                  <td>{money(item.priceMinor)}</td>

                  <td>
                    {money(
                      item.priceMinor * item.quantity,
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <article className="gs-metric">
          <span>Estimated enquiry total</span>
          <strong>{money(enquiry.totalMinor)}</strong>
        </article>

        <p className="gs-muted">
          This is not a paid receipt. Updating its status
          does not receive payment, reserve stock or
          create a completed POS sale.
        </p>

        <div className="gs-actions">
          {enquiry.status === "prepared" && (
            <button
              className="gd-primary"
              disabled={busy}
              onClick={() => update("contacted")}
            >
              Mark as contacted
            </button>
          )}

          {enquiry.status === "contacted" && (
            <button
              className="gd-primary"
              disabled={busy}
              onClick={() => update("confirmed")}
            >
              Confirm enquiry
            </button>
          )}

          {["prepared", "contacted"].includes(
            enquiry.status,
          ) && (
            <button
              className="gd-secondary"
              disabled={busy}
              onClick={() => update("cancelled")}
            >
              Cancel enquiry
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

/* =========================================================
   LIVE WHATSAPP ENQUIRY MANAGEMENT
   ========================================================= */

function WhatsAppEnquiries({
  api,
  staff,
}: Props) {
  const [status, setStatus] =
    useState<Status>("all");

  const [offset, setOffset] = useState(0);

  const [selected, setSelected] =
    useState<Enquiry | null>(null);

  const [busy, setBusy] = useState(false);

  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const loader = useCallback(
    () =>
      loadEnquiries(
        api,
        staff,
        status,
        offset,
      ),
    [api, staff, status, offset],
  );

  const enquiries = useResource(loader);

  async function update(
    next: Exclude<EnquiryStatus, "prepared">,
  ) {
    if (!selected || busy) return;

    if (
      !window.confirm(
        `Change ${selected.reference} to ${statusLabels[next]}?`,
      )
    ) {
      return;
    }

    setBusy(true);
    setNotice("");
    setError("");

    try {
      await changeEnquiryStatus(
        api,
        staff,
        selected.id,
        next,
      );

      setSelected(null);

      setNotice(
        "Enquiry updated. No payment or stock movement was recorded.",
      );

      enquiries.refresh();

    } catch (issue) {
      setError(message(issue));
      setSelected(null);
      enquiries.refresh();

    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="gs-workspace">
      <section className="gs-panel">
        <div className="gs-section-heading">
          <h3>
            <MessageCircle size={19} />
            WhatsApp enquiries
          </h3>

          <div className="gs-actions">
            <select
              aria-label="Enquiry status"
              value={status}
              onChange={event => {
                setStatus(event.target.value as Status);
                setOffset(0);
                setSelected(null);
              }}
            >
              <option value="all">All enquiries</option>
              <option value="prepared">Prepared</option>
              <option value="contacted">Contacted</option>
              <option value="confirmed">Confirmed</option>
              <option value="cancelled">Cancelled</option>
            </select>

            <button
              className="gd-secondary"
              onClick={enquiries.refresh}
              disabled={enquiries.loading || busy}
            >
              <RefreshCw size={15} />
              Refresh
            </button>
          </div>
        </div>

        <p className="gs-muted">
          Customer requests prepared through the online
          shop. These are separate from paid retail sales.
        </p>

        {notice && (
          <p className="gs-notice" role="status">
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
          loading={enquiries.loading}
          error={enquiries.error}
          retry={enquiries.refresh}
        />

        {enquiries.data && (
          <>
            <div className="gs-table-scroll">
              <table className="gs-table">
                <thead>
                  <tr>
                    <th>Reference / date</th>
                    <th>Customer</th>
                    <th>Phone</th>
                    <th>Estimated total</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>

                <tbody>
                  {enquiries.data.items.map(enquiry => (
                    <tr key={enquiry.id}>
                      <td>
                        <strong>{enquiry.reference}</strong>

                        <small>
                          {formatDate(enquiry.createdAt)}
                        </small>
                      </td>

                      <td>{enquiry.customerName}</td>
                      <td>{enquiry.phone}</td>

                      <td>
                        {money(enquiry.totalMinor)}
                      </td>

                      <td>
                        <span className="gs-state">
                          {statusLabels[enquiry.status]}
                        </span>
                      </td>

                      <td>
                        <button
                          className="gd-secondary"
                          onClick={() => setSelected(enquiry)}
                        >
                          Review
                        </button>
                      </td>
                    </tr>
                  ))}

                  {!enquiries.data.items.length && (
                    <tr>
                      <td colSpan={6}>
                        No enquiries match this status.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <Pagination
              offset={offset}
              limit={ENQUIRY_PAGE_SIZE}
              hasMore={enquiries.data.hasMore}
              change={setOffset}
            />
          </>
        )}
      </section>

      {selected && (
        <EnquiryDetail
          enquiry={selected}
          busy={busy}
          close={() => setSelected(null)}
          update={next => void update(next)}
        />
      )}
    </section>
  );
}

/* =========================================================
   SALES WORKSPACE ENTRY POINT
   ========================================================= */

export function DesktopSales({
  api,
  staff,
}: Props) {
  const [tab, setTab] = useState<
    "pos" | "whatsapp"
  >("pos");

  return (
    <section className="gs-workspace">
      <header className="gs-heading">
        <div>
          <span className="gs-kicker">
            SALES OPERATIONS
          </span>

          <h2>Sales & orders</h2>

          <p>
            Review retail transactions, retrieve receipts
            and manage online customer enquiries.
          </p>
        </div>
      </header>

      <div
        className="gs-actions"
        aria-label="Sales record type"
      >
        <button
          className={
            tab === "pos"
              ? "gd-primary"
              : "gd-secondary"
          }
          aria-pressed={tab === "pos"}
          onClick={() => setTab("pos")}
        >
          <ReceiptText size={17} />
          POS sales
        </button>

        <button
          className={
            tab === "whatsapp"
              ? "gd-primary"
              : "gd-secondary"
          }
          aria-pressed={tab === "whatsapp"}
          onClick={() => setTab("whatsapp")}
        >
          <MessageCircle size={17} />
          WhatsApp enquiries
        </button>
      </div>

      {tab === "pos" ? (
        <CompletedSales
          api={api}
          staff={staff}
        />
      ) : (
        <WhatsAppEnquiries
          api={api}
          staff={staff}
        />
      )}
    </section>
  );
}
