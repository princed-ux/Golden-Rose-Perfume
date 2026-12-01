import {
  useCallback,
  useRef,
  useState,
  type FormEvent,
} from "react";

import {
  ArrowLeft,
  ArrowRight,
  FileText,
  Plus,
  RefreshCw,
  Search,
  UserRound,
} from "lucide-react";

import type {
  DesktopApi,
  StaffIdentity,
} from "./api";

import { money } from "./domain";
import { Modal } from "./dialogs";

import {
  billingStatus,
  invoiceNumber,
  quoteReference,
} from "../../../src/lib/golden-rose/billing";

import {
  loadCustomers,
  saveCustomer,
  loadCustomerHistory,
  type CrmCustomer,
  type CrmDirectory,
  type CrmFilters,
  type CustomerInput,
  type CustomerMode,
} from "./management-api";

import { useResource } from "./stock-hooks";

import "./stock-workspace.css";

interface Props {
  api: DesktopApi;
  staff: StaffIdentity;
}

const initialFilters: CrmFilters = {
  search: "",
  status: "active",
  locationId: "",
  offset: 0,
};

function read(form: FormData, key: string) {
  return String(form.get(key) ?? "").trim();
}

function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Customer operation could not be confirmed.";
}

function dateLabel(value: string) {
  return new Date(value).toLocaleString("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Lagos",
  });
}

function Notice({
  children,
  error = false,
}: {
  children: string;
  error?: boolean;
}) {
  if (!children) return null;

  return (
    <p
      className={
        "gs-notice" +
        (error ? " gs-notice--error" : "")
      }
      role={error ? "alert" : "status"}
    >
      {children}
    </p>
  );
}

function Feedback({
  loading,
  error,
  refresh,
}: {
  loading: boolean;
  error: string;
  refresh: () => void;
}) {
  return (
    <>
      {loading && (
        <Notice>Retrieving customer records…</Notice>
      )}

      {error && (
        <section className="gs-recovery">
          <Notice error>{error}</Notice>

          <button
            className="gd-secondary"
            onClick={refresh}
          >
            <RefreshCw size={15} />
            Retry
          </button>
        </section>
      )}
    </>
  );
}

function customerInput(
  customer: CrmCustomer,
): CustomerInput {
  return {
    id: customer.id,
    locationId: customer.locationId,
    updatedAt: customer.updatedAt,
    fullName: customer.fullName,
    email: customer.email ?? "",
    phone: customer.phone ?? "",
    notes: customer.notes,
  };
}

/* =========================================================
   CUSTOMER CREATE / EDIT FORM
   ========================================================= */

function CustomerEditor({
  customer,
  locations,
  busy,
  close,
  submit,
}: {
  customer: CrmCustomer | null;
  locations: CrmDirectory["locations"];
  busy: boolean;
  close: () => void;
  submit: (
    mode: CustomerMode,
    input: CustomerInput,
  ) => void;
}) {
  const [error, setError] = useState("");

  const [locationId, setLocationId] = useState(
    customer?.locationId ??
      locations[0]?.id ??
      "",
  );

  function save(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (busy) return;

    const form = new FormData(event.currentTarget);

    const input: CustomerInput = {
      id: customer?.id ?? "",
      updatedAt: customer?.updatedAt ?? "",
      locationId,
      fullName: read(form, "fullName"),
      email: read(form, "email").toLowerCase(),
      phone: read(form, "phone"),
      notes: read(form, "notes"),
    };

    if (
      !input.locationId ||
      input.fullName.length < 2 ||
      (!input.email && !input.phone)
    ) {
      setError(
        "Select a store and enter the customer's name and at least one contact method.",
      );
      return;
    }

    setError("");

    submit(
      customer ? "update" : "create",
      input,
    );
  }

  return (
    <section className="gs-panel">
      <div className="gs-section-heading">
        <div>
          <h3>
            {customer
              ? "Edit customer details"
              : "Register a customer"}
          </h3>

          <p className="gs-muted">
            Internal customer directory. This does not
            create a website login account.
          </p>
        </div>

        <button
          className="gd-secondary"
          disabled={busy}
          onClick={close}
        >
          Close editor
        </button>
      </div>

      <Notice error>{error}</Notice>

      <form onSubmit={save}>
        <fieldset disabled={busy}>
          <div className="gs-form-grid">
            <label>
              Customer full name

              <input
                name="fullName"
                defaultValue={customer?.fullName ?? ""}
                placeholder="e.g. Ada Johnson"
                minLength={2}
                maxLength={120}
                required
              />
            </label>

            <label>
              Retail store

              <select
                value={locationId}
                required
                disabled={Boolean(customer)}
                onChange={event =>
                  setLocationId(event.target.value)
                }
              >
                <option value="">Select store</option>

                {customer &&
                  !locations.some(
                    item => item.id === customer.locationId,
                  ) && (
                    <option value={customer.locationId}>
                      {customer.locationName}
                    </option>
                  )}

                {locations.map(location => (
                  <option
                    key={location.id}
                    value={location.id}
                  >
                    {location.name}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Email address

              <input
                name="email"
                type="email"
                defaultValue={customer?.email ?? ""}
                placeholder="customer@example.com"
                maxLength={254}
              />
            </label>

            <label>
              Phone number

              <input
                name="phone"
                type="tel"
                defaultValue={customer?.phone ?? ""}
                placeholder="e.g. 08012345678"
                maxLength={25}
              />
            </label>

            <label className="gs-full">
              Customer notes

              <textarea
                name="notes"
                defaultValue={customer?.notes ?? ""}
                placeholder="Preferences, fragrance interests or business information"
                maxLength={2000}
                rows={4}
              />
            </label>
          </div>

          <p className="gs-muted">
            Provide an email address, phone number or both.
            Existing customer records retain their original
            selling location.
          </p>

          <button
            className="gd-primary"
            type="submit"
          >
            <UserRound size={17} />

            {busy
              ? "Saving…"
              : customer
                ? "Save changes"
                : "Create customer"}
          </button>
        </fieldset>
      </form>
    </section>
  );
}

/* =========================================================
   CUSTOMER BILLING HISTORY
   ========================================================= */

function LinkedHistory({
  api,
  staff,
  customer,
}: Props & {
  customer: CrmCustomer;
}) {
  const [page, setPage] = useState(0);

  const loader = useCallback(
    () =>
      loadCustomerHistory(
        api,
        staff,
        customer,
        page,
      ),
    [api, staff, customer, page],
  );

  const resource = useResource(loader);

  const history = resource.data;

  return (
    <section className="gs-panel">
      <div className="gs-section-heading">
        <h3>
          <FileText size={18} />
          Linked billing history
        </h3>

        <button
          className="gd-secondary"
          disabled={resource.loading}
          onClick={resource.refresh}
        >
          Refresh history
        </button>
      </div>

      <Feedback
        loading={resource.loading}
        error={resource.error}
        refresh={resource.refresh}
      />

      {history && (
        <>
          <article className="gs-metric">
            <span>
              Outstanding on this register page
            </span>

            <strong>
              {Number.isSafeInteger(history.outstandingMinor)
                ? money(history.outstandingMinor)
                : "Unavailable"}
            </strong>
          </article>

          <p className="gs-muted">
            Billing register page {history.page + 1}.
            Only documents explicitly linked to this customer
            are included. This is not a lifetime account balance.
          </p>

          <div className="gs-table-scroll">
            <table className="gs-table">
              <thead>
                <tr>
                  <th>Document reference</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th>Total</th>
                  <th>Outstanding</th>
                </tr>
              </thead>

              <tbody>
                {history.documents.map(document => (
                  <tr key={document.id}>
                    <td>
                      {document.kind === "invoice"
                        ? invoiceNumber(
                            document.invoice_number,
                          ) || "Invoice draft"
                        : quoteReference(document.id)}
                    </td>

                    <td>{document.issue_date}</td>

                    <td>
                      {billingStatus[document.status]}
                    </td>

                    <td>{money(document.total_minor)}</td>

                    <td>
                      {document.balance_minor === null
                        ? "—"
                        : money(document.balance_minor)}
                    </td>
                  </tr>
                ))}

                {!history.documents.length && (
                  <tr>
                    <td colSpan={5}>
                      No linked documents on this
                      register page.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <h3>Verified POS payment allocations</h3>

          {history.receipts.map(receipt => (
            <div
              className="gs-section-heading"
              key={receipt.reference}
            >
              <strong>{receipt.reference}</strong>

              <span>{money(receipt.amountMinor)}</span>
            </div>
          ))}

          {!history.receipts.length && (
            <p className="gs-muted">
              No verified linked POS allocations on this page.
            </p>
          )}

          <p className="gs-muted">
            Unlinked retail transactions are not matched
            using customer names or email addresses.
            Invoice allocations do not create additional revenue.
          </p>

          <nav
            className="gs-pagination"
            aria-label="Customer history pages"
          >
            <button
              className="gd-secondary"
              disabled={page === 0 || resource.loading}
              onClick={() =>
                setPage(value => Math.max(0, value - 1))
              }
            >
              <ArrowLeft size={15} />
              Previous register page
            </button>

            <span>Page {page + 1}</span>

            <button
              className="gd-secondary"
              disabled={
                !history.more ||
                resource.loading ||
                page >= 10000
              }
              onClick={() =>
                setPage(value => value + 1)
              }
            >
              Next register page
              <ArrowRight size={15} />
            </button>
          </nav>
        </>
      )}
    </section>
  );
}

/* =========================================================
   CUSTOMER PROFILE
   ========================================================= */

function CustomerProfile({
  api,
  staff,
  customer,
  busy,
  close,
  edit,
  changeStatus,
}: Props & {
  customer: CrmCustomer;
  busy: boolean;
  close: () => void;
  edit: () => void;
  changeStatus: () => void;
}) {
  const [historyOpen, setHistoryOpen] =
    useState(false);

  const manager =
    staff.role === "owner" ||
    staff.role === "manager";

  return (
    <Modal
      title={customer.fullName}
      kicker="Customer profile"
      busy={busy}
      close={close}
    >
      <section className="gs-workspace">
        <div className="gs-form-grid">
          <article className="gs-panel">
            <h3>Contact information</h3>

            <strong>{customer.fullName}</strong>

            <p>{customer.email || "No email recorded"}</p>

            <p>{customer.phone || "No phone recorded"}</p>
          </article>

          <article className="gs-panel">
            <h3>Customer account</h3>

            <p>{customer.locationName}</p>

            <span className="gs-state">
              {customer.status}
            </span>

            <p className="gs-muted">
              Added: {dateLabel(customer.createdAt)}
            </p>
          </article>
        </div>

        <section className="gs-panel">
          <h3>Customer notes</h3>

          <p>
            {customer.notes ||
              "No additional notes recorded."}
          </p>
        </section>

        <div className="gs-actions">
          {customer.status === "active" && (
            <button
              className="gd-primary"
              disabled={busy}
              onClick={edit}
            >
              Edit customer
            </button>
          )}

          {manager && (
            <button
              className="gd-secondary"
              disabled={busy}
              onClick={changeStatus}
            >
              {customer.status === "active"
                ? "Archive customer"
                : "Restore customer"}
            </button>
          )}

          <button
            className="gd-secondary"
            onClick={() =>
              setHistoryOpen(value => !value)
            }
          >
            <FileText size={16} />

            {historyOpen
              ? "Hide history"
              : "View linked history"}
          </button>
        </div>

        {historyOpen && (
          <LinkedHistory
            api={api}
            staff={staff}
            customer={customer}
          />
        )}

        <p className="gs-muted">
          Archiving preserves the customer&apos;s document
          history. Billing history requires separate
          invoice authorization.
        </p>
      </section>
    </Modal>
  );
}

/* =========================================================
   MAIN CUSTOMER DIRECTORY
   ========================================================= */

export function DesktopCustomers({
  api,
  staff,
}: Props) {
  const [search, setSearch] = useState("");

  const [filters, setFilters] =
    useState<CrmFilters>({ ...initialFilters });

  const [editing, setEditing] = useState<
    CrmCustomer | "new" | null
  >(null);

  const [selected, setSelected] =
    useState<CrmCustomer | null>(null);

  const [busy, setBusy] = useState(false);

  const [notice, setNotice] = useState("");

  const [error, setError] = useState("");

  const [needsReview, setNeedsReview] =
    useState(false);

  const writeLock = useRef(false);

  const loader = useCallback(
    () => loadCustomers(api, staff, filters),
    [api, staff, filters],
  );

  const resource = useResource(loader);

  const data = resource.data;

  function refresh() {
    setSelected(null);
    resource.refresh();
  }

  async function submit(
    mode: CustomerMode,
    input: CustomerInput,
  ) {
    if (
      writeLock.current ||
      needsReview
    ) {
      return;
    }

    writeLock.current = true;

    setBusy(true);
    setError("");
    setNotice("");

    try {
      await saveCustomer(
        api,
        staff,
        mode,
        input,
      );

      setNotice(
        mode === "create"
          ? "Customer created successfully."
          : mode === "update"
            ? "Customer details updated."
            : mode === "archive"
              ? "Customer archived. History has been retained."
              : "Customer restored successfully.",
      );

      setEditing(null);
      setSelected(null);

      resource.refresh();

    } catch (issue) {
      setError(errorText(issue));

      /*
       * Customer creation has no server-side
       * idempotency key. Do not blindly repeat an
       * uncertain write.
       */

      setNeedsReview(true);

      resource.refresh();

    } finally {
      writeLock.current = false;
      setBusy(false);
    }
  }

  function changeStatus(
    customer: CrmCustomer,
  ) {
    const mode =
      customer.status === "active"
        ? "archive"
        : "restore";

    if (
      !window.confirm(
        `${mode === "archive" ? "Archive" : "Restore"} ${customer.fullName}?`,
      )
    ) {
      return;
    }

    setSelected(null);

    void submit(
      mode,
      customerInput(customer),
    );
  }

  const disabled = busy || needsReview;

  return (
    <section className="gs-workspace">
      <header className="gs-heading">
        <div>
          <span className="gs-kicker">
            CUSTOMER RELATIONSHIPS
          </span>

          <h2>Customer CRM</h2>

          <p>
            Manage customer contacts, retail relationships
            and linked billing history.
          </p>
        </div>

        <div className="gs-actions">
          <button
            className="gd-secondary"
            disabled={busy || resource.loading}
            onClick={refresh}
          >
            <RefreshCw size={16} />
            Refresh
          </button>

          <button
            className="gd-primary"
            disabled={
              disabled ||
              !data?.locations.length
            }
            onClick={() => {
              setSelected(null);
              setEditing("new");
            }}
          >
            <Plus size={17} />
            Add customer
          </button>
        </div>
      </header>

      <Notice>{notice}</Notice>
      <Notice error>{error}</Notice>

      {needsReview && (
        <section className="gs-recovery">
          <strong>Review the directory before retrying</strong>

          <p className="gs-muted">
            Check whether the previous change was saved.
            A repeated create request could produce a
            duplicate customer.
          </p>

          <div className="gs-actions">
            <button
              className="gd-secondary"
              onClick={refresh}
              disabled={resource.loading}
            >
              Refresh records
            </button>

            <button
              className="gd-primary"
              disabled={
                resource.loading ||
                Boolean(resource.error) ||
                !data
              }
              onClick={() => {
                if (
                  window.confirm(
                    "Have you checked the latest directory and confirmed it is safe to continue?",
                  )
                ) {
                  setNeedsReview(false);
                  setEditing(null);
                  setSelected(null);
                }
              }}
            >
              Records reviewed
            </button>
          </div>
        </section>
      )}

      {editing && data && (
        <CustomerEditor
          key={
            editing === "new"
              ? "new"
              : `${editing.id}:${editing.updatedAt}`
          }
          customer={editing === "new" ? null : editing}
          locations={data.locations}
          busy={disabled}
          close={() => setEditing(null)}
          submit={(mode, input) =>
            void submit(mode, input)
          }
        />
      )}

      <section className="gs-panel">
        <form
          className="gs-search"
          onSubmit={event => {
            event.preventDefault();

            setFilters(current => ({
              ...current,
              search: search.trim(),
              offset: 0,
            }));

            setSelected(null);
          }}
        >
          <div className="gs-search-input">
            <Search size={17} />

            <input
              value={search}
              aria-label="Search customers"
              placeholder="Customer name, email or phone"
              maxLength={100}
              onChange={event =>
                setSearch(event.target.value)
              }
            />
          </div>

          <select
            aria-label="Customer status"
            value={filters.status}
            onChange={event =>
              setFilters(current => ({
                ...current,
                status:
                  event.target.value as CrmFilters["status"],
                offset: 0,
              }))
            }
          >
            <option value="active">Active customers</option>
            <option value="archived">Archived customers</option>
            <option value="all">All customers</option>
          </select>

          <select
            aria-label="Customer location"
            value={filters.locationId}
            onChange={event =>
              setFilters(current => ({
                ...current,
                locationId: event.target.value,
                offset: 0,
              }))
            }
          >
            <option value="">All authorized stores</option>

            {data?.locations.map(location => (
              <option
                key={location.id}
                value={location.id}
              >
                {location.name}
              </option>
            ))}
          </select>

          <button
            className="gd-primary"
            type="submit"
          >
            Search
          </button>

          <button
            className="gd-secondary"
            type="button"
            onClick={() => {
              setSearch("");
              setFilters({ ...initialFilters });
            }}
          >
            Clear
          </button>
        </form>
      </section>

      <div className="gs-metric-grid">
        <article className="gs-metric">
          <span>Customers on this page</span>

          <strong>
            {data ? data.items.length : "—"}
          </strong>
        </article>

        <article className="gs-metric">
          <span>Active on this page</span>

          <strong>
            {data
              ? data.items.filter(
                  item => item.status === "active",
                ).length
              : "—"}
          </strong>
        </article>

        <article className="gs-metric">
          <span>Authorized stores</span>

          <strong>
            {data ? data.locations.length : "—"}
          </strong>
        </article>
      </div>

      <section className="gs-panel">
        <h3>Customer directory</h3>

        <Feedback
          loading={resource.loading}
          error={resource.error}
          refresh={resource.refresh}
        />

        {data && (
          <>
            <div className="gs-table-scroll">
              <table className="gs-table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Contact information</th>
                    <th>Store</th>
                    <th>Registered</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>

                <tbody>
                  {data.items.map(customer => (
                    <tr key={customer.id}>
                      <td>
                        <strong>{customer.fullName}</strong>
                      </td>

                      <td>
                        {customer.phone || "—"}

                        <small>{customer.email || ""}</small>
                      </td>

                      <td>{customer.locationName}</td>

                      <td>
                        {dateLabel(customer.createdAt)}
                      </td>

                      <td>
                        <span className="gs-state">
                          {customer.status}
                        </span>
                      </td>

                      <td>
                        <button
                          className="gd-secondary"
                          disabled={resource.loading}
                          onClick={() =>
                            setSelected(customer)
                          }
                        >
                          View customer
                        </button>
                      </td>
                    </tr>
                  ))}

                  {!data.items.length && (
                    <tr>
                      <td colSpan={6}>
                        No matching customers.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <nav
              className="gs-pagination"
              aria-label="Customer directory pages"
            >
              <button
                className="gd-secondary"
                disabled={
                  filters.offset === 0 ||
                  resource.loading
                }
                onClick={() =>
                  setFilters(current => ({
                    ...current,
                    offset: Math.max(0, current.offset - 25),
                  }))
                }
              >
                <ArrowLeft size={15} />
                Previous
              </button>

              <span>
                Page {Math.floor(filters.offset / 25) + 1}
              </span>

              <button
                className="gd-secondary"
                disabled={
                  !data.hasMore ||
                  resource.loading ||
                  filters.offset + 25 > 10000
                }
                onClick={() =>
                  setFilters(current => ({
                    ...current,
                    offset: current.offset + 25,
                  }))
                }
              >
                Next
                <ArrowRight size={15} />
              </button>
            </nav>
          </>
        )}
      </section>

      {selected && (
        <CustomerProfile
          key={`${selected.id}:${selected.updatedAt}`}
          api={api}
          staff={staff}
          customer={selected}
          busy={disabled}
          close={() => setSelected(null)}
          edit={() => {
            setEditing(selected);
            setSelected(null);
          }}
          changeStatus={() =>
            changeStatus(selected)
          }
        />
      )}
    </section>
  );
}