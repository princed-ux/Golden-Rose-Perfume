import {
  useCallback,
  useRef,
  useState,
  type FormEvent,
} from "react";

import {
  BarChart3,
  CalendarDays,
  ClipboardCheck,
  Plus,
  RefreshCw,
  Search,
  Wallet,
} from "lucide-react";

import type {
  DesktopApi,
  StaffIdentity,
} from "./api";

import {
  money,
  nairaToKobo,
} from "./domain";

import {
  loadExpenses,
  createExpense,
  approveExpense,
  recordExpensePayment,
  loadFinancialReport,
  loadCostCoverage,
  loadReconciliation,
  loadWholesaleReport,
  lagosDate,
  shiftReportDate,
  validDate,
  type Expense,
  type ExpenseRegister,
  type ReportFilters,
  type WholesalePeriod,
  type FinancialReport,
} from "./management-api";

import { useResource } from "./stock-hooks";

import "./stock-workspace.css";

interface Props {
  api: DesktopApi;
  staff: StaffIdentity;
}

function read(form: FormData, key: string) {
  return String(form.get(key) ?? "").trim();
}

function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "The operation could not be confirmed.";
}

function count(value: number) {
  return value.toLocaleString("en-NG");
}

function amount(value: number | null) {
  return value === null ||
    !Number.isSafeInteger(value)
    ? "—"
    : money(value);
}

function sum(values: readonly number[]) {
  const result = values.reduce(
    (total, value) => total + value,
    0,
  );

  return Number.isSafeInteger(result)
    ? result
    : null;
}

const expenseStatus: Record<
  Expense["status"],
  string
> = {
  pending: "Awaiting approval",
  approved: "Approved",
  recorded_paid: "Payment recorded",
  voided: "Voided",
};

function Notice({
  children,
  error = false,
}: {
  children: string;
  error?: boolean;
}) {
  return children ? (
    <p
      className={
        "gs-notice" +
        (error ? " gs-notice--error" : "")
      }
      role={error ? "alert" : "status"}
    >
      {children}
    </p>
  ) : null;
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
        <Notice>Retrieving business information…</Notice>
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

function Metric({
  label,
  value,
  description,
}: {
  label: string;
  value: string;
  description?: string;
}) {
  return (
    <article className="gs-metric">
      <span>{label}</span>

      <strong>{value}</strong>

      {description && (
        <small className="gs-muted">
          {description}
        </small>
      )}
    </article>
  );
}

/* =========================================================
   EXPENSE CREATION
   ========================================================= */

function ExpenseEditor({
  register,
  busy,
  close,
  save,
}: {
  register: ExpenseRegister;
  busy: boolean;
  close: () => void;
  save: (input: {
    locationId: string;
    category: string;
    description: string;
    expenseDate: string;
    amountMinor: number;
  }) => void;
}) {
  const [error, setError] = useState("");

  function submit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (busy) return;

    const values = new FormData(event.currentTarget);

    const amountMinor = nairaToKobo(
      read(values, "amount"),
    );

    const expenseDate = read(values, "expenseDate");

    if (
      amountMinor === null ||
      amountMinor <= 0 ||
      !validDate(expenseDate)
    ) {
      setError(
        "Enter a valid expense amount and date.",
      );
      return;
    }

    const input = {
      locationId: read(values, "locationId"),
      category: read(values, "category"),
      description: read(values, "description"),
      expenseDate,
      amountMinor,
    };

    if (!input.locationId) {
      setError("Select an expense location.");
      return;
    }

    if (
      !window.confirm(
        `Record an expense of ${money(amountMinor)} for approval?`,
      )
    ) {
      return;
    }

    setError("");
    save(input);
  }

  return (
    <section className="gs-panel">
      <div className="gs-section-heading">
        <div>
          <h3>New business expense</h3>

          <p className="gs-muted">
            Record actual business expenditure for review.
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

      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <div className="gs-form-grid">
            <label>
              Business location

              <select
                name="locationId"
                required
                defaultValue={
                  register.locations.length === 1
                    ? register.locations[0].id
                    : ""
                }
              >
                <option value="">Select location</option>

                {register.locations.map(location => (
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
              Expense category

              <input
                name="category"
                list="gd-expense-categories"
                placeholder="e.g. Electricity"
                minLength={2}
                maxLength={60}
                required
              />

              <datalist id="gd-expense-categories">
                {[
                  "Rent",
                  "Electricity",
                  "Internet",
                  "Transport",
                  "Delivery",
                  "Salaries",
                  "Marketing",
                  "Packaging",
                  "Maintenance",
                  "Office supplies",
                  "Other",
                ].map(category => (
                  <option
                    value={category}
                    key={category}
                  />
                ))}
              </datalist>
            </label>

            <label>
              Amount (₦)

              <input
                name="amount"
                inputMode="decimal"
                placeholder="e.g. 25000.00"
                required
              />
            </label>

            <label>
              Expense date

              <input
                name="expenseDate"
                type="date"
                defaultValue={lagosDate()}
                required
              />
            </label>

            <label className="gs-full">
              Description / purpose

              <textarea
                name="description"
                rows={3}
                placeholder="Describe the expense and its business purpose"
                minLength={3}
                maxLength={500}
                required
              />
            </label>
          </div>

          <p className="gs-muted">
            A new expense begins in the pending state.
            Recording an expense does not transfer money.
          </p>

          <button
            className="gd-primary"
            type="submit"
          >
            <Wallet size={17} />
            Submit expense
          </button>
        </fieldset>
      </form>
    </section>
  );
}

/* =========================================================
   EXPENSE DETAILS AND APPROVAL
   ========================================================= */

function ExpenseDetails({
  expense,
  staff,
  disabled,
  close,
  approve,
  recordPayment,
}: {
  expense: Expense;
  staff: StaffIdentity;
  disabled: boolean;
  close: () => void;
  approve: () => void;
  recordPayment: (reference: string) => void;
}) {
  const mayApprove =
    staff.role === "owner" ||
    staff.role === "manager";

  const mayRecordPayment =
    staff.role === "owner" ||
    staff.role === "accountant";

  return (
    <section className="gs-panel">
      <div className="gs-section-heading">
        <div>
          <h3>{expense.category}</h3>

          <p className="gs-muted">
            {expense.locationName}
            {" · "}
            {expense.expenseDate}
          </p>
        </div>

        <button
          className="gd-secondary"
          onClick={close}
        >
          Close details
        </button>
      </div>

      <div className="gs-metric-grid">
        <Metric
          label="Expense amount"
          value={money(expense.amountMinor)}
        />

        <Metric
          label="Status"
          value={expenseStatus[expense.status]}
        />
      </div>

      <h3>Expense description</h3>

      <p>{expense.description}</p>

      {expense.paymentReference && (
        <p>
          Payment reference: {expense.paymentReference}
        </p>
      )}

      {expense.status === "pending" && mayApprove && (
        <div className="gs-actions">
          <button
            className="gd-primary"
            disabled={disabled}
            onClick={() => {
              if (
                window.confirm(
                  `Approve this expense of ${money(expense.amountMinor)}?`,
                )
              ) {
                approve();
              }
            }}
          >
            <ClipboardCheck size={17} />
            Approve expense
          </button>
        </div>
      )}

      {expense.status === "approved" &&
        mayRecordPayment && (
          <form
            onSubmit={event => {
              event.preventDefault();

              const values = new FormData(
                event.currentTarget,
              );

              if (
                window.confirm(
                  "Confirm the payment has actually been made and the supplied reference is correct?",
                )
              ) {
                recordPayment(
                  read(values, "reference"),
                );
              }
            }}
          >
            <fieldset disabled={disabled}>
              <label>
                Actual payment reference

                <input
                  name="reference"
                  placeholder="Bank transaction or payment reference"
                  minLength={5}
                  maxLength={120}
                  required
                />
              </label>

              <p className="gs-muted">
                This records employee-provided evidence.
                It does not independently verify a bank transfer.
              </p>

              <button
                className="gd-primary"
                type="submit"
              >
                Record payment
              </button>
            </fieldset>
          </form>
        )}
    </section>
  );
}

/* =========================================================
   NATIVE EXPENSE REGISTER
   ========================================================= */

export function DesktopExpenses({
  api,
  staff,
}: Props) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [locationId, setLocationId] = useState("");

  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const [creating, setCreating] = useState(false);

  const [selected, setSelected] =
    useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const [needsReview, setNeedsReview] =
    useState(false);

  const lock = useRef(false);

  const loader = useCallback(
    () => loadExpenses(api, staff),
    [api, staff],
  );

  const resource = useResource(loader);

  const register = resource.data;

  const expenses = register?.expenses ?? [];

  const filtered = expenses.filter(expense =>
    (
      status === "all" ||
      expense.status === status
    ) &&
    (
      !locationId ||
      expense.locationId === locationId
    ) &&
    (
      !from ||
      expense.expenseDate >= from
    ) &&
    (
      !to ||
      expense.expenseDate <= to
    ) &&
    [
      expense.category,
      expense.description,
      expense.locationName,
      expense.paymentReference ?? "",
    ].some(value =>
      value.toLowerCase().includes(
        search.trim().toLowerCase(),
      ),
    ),
  );

  const selectedExpense = expenses.find(
    item => item.id === selected,
  );

  const disabled =
    busy || needsReview || resource.loading;

  async function execute(
    operation: () => Promise<string>,
    success: string,
  ) {
    if (lock.current || needsReview) return;

    lock.current = true;

    setBusy(true);
    setNotice("");
    setError("");

    try {
      const id = await operation();

      setNotice(success);
      setSelected(id);
      setCreating(false);

      resource.refresh();

    } catch (issue) {
      setError(errorText(issue));

      /*
       * Existing expense creation does not have an
       * idempotency key. Never retry a potentially
       * committed creation automatically.
       */

      setNeedsReview(true);
      resource.refresh();

    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const pendingMinor = sum(
    filtered
      .filter(item => item.status === "pending")
      .map(item => item.amountMinor),
  );

  const approvedMinor = sum(
    filtered
      .filter(item => item.status === "approved")
      .map(item => item.amountMinor),
  );

  const paidMinor = sum(
    filtered
      .filter(item => item.status === "recorded_paid")
      .map(item => item.amountMinor),
  );

  return (
    <section className="gs-workspace">
      <header className="gs-heading">
        <div>
          <span className="gs-kicker">
            BUSINESS EXPENDITURE
          </span>

          <h2>Expenses</h2>

          <p>
            Record, review and track authorized
            business expenditure.
          </p>
        </div>

        <div className="gs-actions">
          <button
            className="gd-secondary"
            disabled={busy || resource.loading}
            onClick={resource.refresh}
          >
            <RefreshCw size={16} />
            Refresh
          </button>

          <button
            className="gd-primary"
            disabled={
              disabled ||
              !register?.locations.length
            }
            onClick={() => {
              setSelected(null);
              setCreating(value => !value);
            }}
          >
            <Plus size={17} />

            {creating
              ? "Close expense editor"
              : "New expense"}
          </button>
        </div>
      </header>

      <Notice>{notice}</Notice>
      <Notice error>{error}</Notice>

      {needsReview && (
        <section className="gs-recovery">
          <strong>Expense confirmation requires review</strong>

          <p className="gs-muted">
            Inspect the latest register before repeating a
            request. Do not create another expense if the
            original one has already been saved.
          </p>

          <button
            className="gd-secondary"
            disabled={
              resource.loading ||
              Boolean(resource.error) ||
              !register
            }
            onClick={() => {
              if (
                window.confirm(
                  "Have you reviewed the refreshed expense records?",
                )
              ) {
                setNeedsReview(false);
                setCreating(false);
                setSelected(null);
              }
            }}
          >
            Records reviewed
          </button>
        </section>
      )}

      <div className="gs-metric-grid">
        <Metric
          label="Matching expenses"
          value={register ? count(filtered.length) : "—"}
        />

        <Metric
          label="Awaiting approval"
          value={register ? amount(pendingMinor) : "—"}
        />

        <Metric
          label="Approved, not recorded paid"
          value={register ? amount(approvedMinor) : "—"}
        />

        <Metric
          label="Payments recorded"
          value={register ? amount(paidMinor) : "—"}
        />
      </div>

      <p className="gs-muted">
        Expense totals reflect the selected register filters.
      </p>

      {creating && register && (
        <ExpenseEditor
          register={register}
          busy={disabled}
          close={() => setCreating(false)}
          save={input =>
            void execute(
              () => createExpense(api, staff, input),
              "Expense submitted for approval.",
            )
          }
        />
      )}

      {selectedExpense && (
        <ExpenseDetails
          key={`${selectedExpense.id}:${selectedExpense.status}`}
          expense={selectedExpense}
          staff={staff}
          disabled={disabled}
          close={() => setSelected(null)}
          approve={() =>
            void execute(
              () =>
                approveExpense(
                  api,
                  staff,
                  selectedExpense.id,
                ),
              "Expense approved successfully.",
            )
          }
          recordPayment={reference =>
            void execute(
              () =>
                recordExpensePayment(
                  api,
                  staff,
                  selectedExpense.id,
                  reference,
                ),
              "Expense payment reference recorded.",
            )
          }
        />
      )}

      <section className="gs-panel">
        <div className="gs-search">
          <div className="gs-search-input">
            <Search size={17} />

            <input
              value={search}
              aria-label="Search expenses"
              placeholder="Category, description or reference"
              onChange={event =>
                setSearch(event.target.value)
              }
            />
          </div>

          <select
            aria-label="Expense status"
            value={status}
            onChange={event =>
              setStatus(event.target.value)
            }
          >
            <option value="all">All statuses</option>

            {Object.entries(expenseStatus).map(
              ([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ),
            )}
          </select>

          <select
            aria-label="Expense location"
            value={locationId}
            onChange={event =>
              setLocationId(event.target.value)
            }
          >
            <option value="">All authorized locations</option>

            {register?.locations.map(location => (
              <option
                value={location.id}
                key={location.id}
              >
                {location.name}
              </option>
            ))}
          </select>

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
            className="gd-secondary"
            onClick={() => {
              setSearch("");
              setStatus("all");
              setLocationId("");
              setFrom("");
              setTo("");
            }}
          >
            Clear
          </button>
        </div>

        <Feedback
          loading={resource.loading}
          error={resource.error}
          refresh={resource.refresh}
        />

        {register && (
          <div className="gs-table-scroll">
            <table className="gs-table">
              <thead>
                <tr>
                  <th>Category / description</th>
                  <th>Location</th>
                  <th>Date</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>

              <tbody>
                {filtered.map(expense => (
                  <tr key={expense.id}>
                    <td>
                      <strong>{expense.category}</strong>
                      <small>{expense.description}</small>
                    </td>

                    <td>{expense.locationName}</td>
                    <td>{expense.expenseDate}</td>
                    <td>{money(expense.amountMinor)}</td>

                    <td>
                      <span className="gs-state">
                        {expenseStatus[expense.status]}
                      </span>
                    </td>

                    <td>
                      <button
                        className="gd-secondary"
                        disabled={resource.loading}
                        onClick={() => {
                          setCreating(false);
                          setSelected(expense.id);
                        }}
                      >
                        Review
                      </button>
                    </td>
                  </tr>
                ))}

                {!filtered.length && (
                  <tr>
                    <td colSpan={6}>
                      No expenses match the selected filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}

/* =========================================================
   NATIVE SALES TREND VISUALIZATION

   No external chart dependency. Values remain accessible
   through the labelled bars and accompanying data table.
   ========================================================= */

function SalesTrend({
  report,
}: {
  report: FinancialReport;
}) {
  const [showTable, setShowTable] = useState(false);

  const peak = report.trend.reduce(
    (maximum, point) =>
      Math.max(maximum, point.totalMinor),
    0,
  );

  return (
    <section className="gs-panel">
      <div className="gs-section-heading">
        <div>
          <h3>POS revenue trend</h3>

          <p className="gs-muted">
            Completed retail transactions only.
          </p>
        </div>

        <button
          className="gd-secondary"
          onClick={() =>
            setShowTable(value => !value)
          }
        >
          {showTable ? "Hide data table" : "View data table"}
        </button>
      </div>

      {!report.trend.length ? (
        <Notice>No sales trend data was returned.</Notice>
      ) : (
        <div
          style={{
            overflowX: "auto",
            padding: "12px 0",
          }}
        >
          <div
            role="img"
            aria-label={`POS revenue from ${report.from} to ${report.to}. Maximum period revenue ${money(peak)}.`}
            style={{
              display: "flex",
              alignItems: "flex-end",
              gap: 5,
              minWidth: Math.max(
                520,
                report.trend.length * 28,
              ),
              height: 230,
              padding: "12px 8px",
              borderBottom: "1px solid #e7e5e4",
            }}
          >
            {report.trend.map((point, index) => {
              const percentage =
                peak > 0
                  ? point.totalMinor / peak * 100
                  : 0;

              return (
                <div
                  key={`${point.period}:${index}`}
                  title={`${point.period}: ${money(point.totalMinor)} — ${point.transactions} sales`}
                  style={{
                    flex: "1 0 22px",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "flex-end",
                    minWidth: 22,
                    height: "100%",
                    gap: 5,
                  }}
                >
                  <div
                    style={{
                      height: `${Math.max(
                        point.totalMinor > 0 ? 1 : 0,
                        percentage * 0.82,
                      )}%`,
                      background: "#aa8550",
                      borderRadius: "4px 4px 0 0",
                      minHeight:
                        point.totalMinor > 0 ? 3 : 0,
                    }}
                  />

                  <small
                    style={{
                      color: "#57534e",
                      fontSize: 10,
                      textAlign: "center",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {point.period.length === 10
                      ? point.period.slice(5)
                      : point.period.slice(2)}
                  </small>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {showTable && (
        <div className="gs-table-scroll">
          <table className="gs-table">
            <thead>
              <tr>
                <th>Period</th>
                <th>Transactions</th>
                <th>Revenue</th>
              </tr>
            </thead>

            <tbody>
              {report.trend.map((point, index) => (
                <tr key={`${point.period}:${index}`}>
                  <td>{point.period}</td>
                  <td>{count(point.transactions)}</td>
                  <td>{money(point.totalMinor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* =========================================================
   RETAIL FINANCIAL REPORT
   ========================================================= */

function RetailReport({
  report,
  owner,
}: {
  report: FinancialReport;
  owner: boolean;
}) {
  const payments = report.paymentBreakdown;

  const allocationMatches = payments
    ? payments.cashMinor +
        payments.transferMinor +
        payments.cardMinor === payments.totalMinor &&
      payments.totalMinor === report.sales.totalMinor
    : false;

  return (
    <section className="gs-workspace">
      <section className="gs-panel">
        <div className="gs-section-heading">
          <h3>Report scope</h3>

          <span className="gs-state">
            Africa/Lagos
          </span>
        </div>

        <p>
          {report.from} to {report.to}
        </p>

        <p className="gs-muted">
          {report.locationId
            ? report.locations.find(
                item => item.id === report.locationId,
              )?.name || "Assigned location"
            : "All authorized locations"}
        </p>
      </section>

      {!owner && (
        <Notice>
          Executive revenue totals and payment-channel
          analysis are reserved for the business owner
          in this desktop interface.
        </Notice>
      )}

      {owner && (
        <>
          <div className="gs-metric-grid">
            <Metric
              label="Completed POS revenue"
              value={money(report.sales.totalMinor)}
            />

            <Metric
              label="Completed POS transactions"
              value={count(report.sales.transactions)}
            />

            <Metric
              label="Discounts applied"
              value={money(report.sales.discountMinor)}
            />

            <Metric
              label="Tax recorded"
              value={money(report.sales.taxMinor)}
            />
          </div>

          {report.sales.qaCodedTransactions > 0 && (
            <Notice>
              {`${report.sales.qaCodedTransactions} transaction(s) are QA-coded. Reported totals include these records; they have not been silently removed.`}
            </Notice>
          )}

          <SalesTrend report={report} />

          <section className="gs-panel">
            <h3>Payment breakdown</h3>

            {payments ? (
              <>
                <div className="gs-metric-grid">
                  <Metric
                    label="Cash retained"
                    value={money(payments.cashMinor)}
                  />

                  <Metric
                    label="Bank transfer"
                    value={money(payments.transferMinor)}
                  />

                  <Metric
                    label="Card / POS terminal"
                    value={money(payments.cardMinor)}
                  />

                  <Metric
                    label="Split-payment sales"
                    value={count(payments.splitTransactions)}
                  />
                </div>

                <div className="gs-form-grid">
                  <Metric
                    label="Cash tendered"
                    value={money(payments.cashTenderedMinor)}
                  />

                  <Metric
                    label="Cash change returned"
                    value={money(payments.cashChangeMinor)}
                  />
                </div>

                <Notice error={!allocationMatches}>
                  {allocationMatches
                    ? "Payment allocations reconcile with completed POS revenue."
                    : "Payment allocation totals do not reconcile. Review the transaction ledger."}
                </Notice>
              </>
            ) : (
              <Notice>
                Payment breakdown is currently unavailable.
              </Notice>
            )}
          </section>

          <section className="gs-panel">
            <h3>Store sales performance</h3>

            <div className="gs-table-scroll">
              <table className="gs-table">
                <thead>
                  <tr>
                    <th>Store</th>
                    <th>Completed sales</th>
                    <th>POS revenue</th>
                  </tr>
                </thead>

                <tbody>
                  {report.storeSales.map((store, index) => (
                    <tr key={`${store.name}:${index}`}>
                      <td>{store.name}</td>
                      <td>{count(store.transactions)}</td>
                      <td>{money(store.totalMinor)}</td>
                    </tr>
                  ))}

                  {!report.storeSales.length && (
                    <tr>
                      <td colSpan={3}>
                        No completed store sales in this period.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      <section className="gs-panel">
        <h3>Expenses</h3>

        <div className="gs-metric-grid">
          <Metric
            label="Approved expense amount"
            value={money(report.expenses.approvedMinor)}
          />

          <Metric
            label="Recorded paid expenses"
            value={money(report.expenses.paidRecordedMinor)}
          />

          <Metric
            label="Pending expense amount"
            value={money(report.expenses.pendingMinor)}
          />
        </div>

        <p className="gs-muted">
          These are separate expense lifecycle measures.
          They should not be added together without checking
          whether their underlying records overlap.
        </p>
      </section>

      <section className="gs-panel">
        <h3>Purchasing performance</h3>

        <div className="gs-metric-grid">
          <Metric
            label="Draft purchase orders"
            value={count(report.purchasing.draftOrders)}
          />

          <Metric
            label="Approved orders"
            value={count(report.purchasing.approvedOrders)}
          />

          <Metric
            label="Purchase commitments"
            value={money(report.purchasing.commitmentsMinor)}
          />

          <Metric
            label="Recorded deliveries"
            value={count(report.purchasing.receipts)}
          />

          <Metric
            label="Individual units received"
            value={count(report.purchasing.receivedUnits)}
          />
        </div>
      </section>

      <section className="gs-panel">
        <h3>Invoice performance</h3>

        <div className="gs-metric-grid">
          <Metric
            label="Issued invoices"
            value={count(report.invoices.issuedCount)}
          />

          {owner && (
            <Metric
              label="Issued invoice value"
              value={money(report.invoices.issuedMinor)}
            />
          )}

          <Metric
            label="Reported outstanding balance"
            value={money(report.invoices.outstandingMinor)}
          />
        </div>

        <p className="gs-muted">
          Invoice value is not additional POS revenue.
          Allocating an existing POS receipt must not
          count the same payment twice.
        </p>
      </section>

      <section className="gs-panel">
        <h3>Accounting profit</h3>

        <Notice>
          Verified net profit is not currently available.
          Purchase commitments, invoice balances and POS
          receipts are separate accounting measures.
          Complete acquisition-cost and refund reconciliation
          is required before releasing a profit figure.
        </Notice>
      </section>
    </section>
  );
}

/* =========================================================
   COST COVERAGE AND FINANCIAL INTEGRITY
   ========================================================= */

function IntegrityReport({
  api,
  staff,
  filters,
}: Props & {
  filters: ReportFilters;
}) {
  const costLoader = useCallback(
    () => loadCostCoverage(api, staff, filters),
    [api, staff, filters],
  );

  const reconciliationLoader = useCallback(
    () => loadReconciliation(api, staff, filters),
    [api, staff, filters],
  );

  const costs = useResource(costLoader);

  const reconciliation =
    useResource(reconciliationLoader);

  const cost = costs.data;

  const evidence = reconciliation.data;

  const owner = staff.role === "owner";

  return (
    <section className="gs-workspace">
      <section className="gs-panel">
        <div className="gs-section-heading">
          <h3>Cost integrity</h3>

          <button
            className="gd-secondary"
            disabled={costs.loading}
            onClick={costs.refresh}
          >
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>

        <Feedback
          loading={costs.loading}
          error={costs.error}
          refresh={costs.refresh}
        />

        {cost && (
          <>
            <p className="gs-muted">
              {cost.from} to {cost.to}
            </p>

            <div className="gs-metric-grid">
              <Metric
                label="POS sale lines"
                value={count(cost.saleLineCount)}
              />

              <Metric
                label="Covered sale lines"
                value={count(cost.coveredLineCount)}
              />

              <Metric
                label="Missing cost coverage"
                value={count(cost.missingLineCount)}
              />

              <Metric
                label="QA-coded transactions"
                value={count(cost.qaCodedTransactions)}
              />
            </div>

            {owner && (
              <div className="gs-metric-grid">
                <Metric
                  label="Provisional catalogue cost"
                  value={money(
                    cost.provisionalCatalogueCostMinor,
                  )}
                />

                <Metric
                  label="Provisional gross margin"
                  value={amount(
                    cost.provisionalGrossMarginMinor,
                  )}
                  description="Not accounting profit"
                />
              </div>
            )}

            <p className="gs-muted">{cost.costBasis}</p>

            {cost.saleLineCount === 0 ? (
              <Notice>
                No sale lines are available to assess
                cost completeness.
              </Notice>
            ) : (
              <Notice error={cost.missingLineCount > 0}>
                {cost.missingLineCount > 0
                  ? "Some sales lack usable cost coverage. Historical costs must not be invented."
                  : "All sale lines in this period have recorded cost coverage. This does not establish verified acquisition cost."}
              </Notice>
            )}
          </>
        )}
      </section>

      <section className="gs-panel">
        <div className="gs-section-heading">
          <h3>Financial reconciliation</h3>

          <button
            className="gd-secondary"
            disabled={reconciliation.loading}
            onClick={reconciliation.refresh}
          >
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>

        <Feedback
          loading={reconciliation.loading}
          error={reconciliation.error}
          refresh={reconciliation.refresh}
        />

        {evidence && (
          <>
            <p className="gs-muted">
              {evidence.from} to {evidence.to}
            </p>

            <div className="gs-metric-grid">
              {[
                {
                  label: "Valid cost snapshots",
                  value: evidence.validCostSnapshots,
                },
                {
                  label: "Missing cost snapshots",
                  value: evidence.missingCostSnapshots,
                },
                {
                  label: "Missing unit costs",
                  value: evidence.missingUnitCosts,
                },
                {
                  label: "Cost snapshot mismatches",
                  value: evidence.costSnapshotMismatches,
                },
                {
                  label: "Sales without lines",
                  value: evidence.salesWithoutLines,
                },
                {
                  label: "Sale total mismatches",
                  value: evidence.saleTotalMismatches,
                },
              ].map(item => (
                <Metric
                  key={item.label}
                  label={item.label}
                  value={count(item.value)}
                />
              ))}
            </div>

            {owner && (
              <Metric
                label="Known snapshot cost"
                value={money(evidence.knownSnapshotCostMinor)}
              />
            )}

            <div className="gs-table-scroll">
              <table className="gs-table">
                <thead>
                  <tr>
                    <th>Accounting control</th>
                    <th>Status</th>
                  </tr>
                </thead>

                <tbody>
                  <tr>
                    <td>Cost snapshots complete</td>

                    <td>
                      {evidence.costSnapshotsComplete
                        ? "Complete"
                        : "Incomplete"}
                    </td>
                  </tr>

                  <tr>
                    <td>Refund ledger connected</td>

                    <td>
                      {evidence.refundLedgerConnected
                        ? "Connected"
                        : "Not connected"}
                    </td>
                  </tr>

                  <tr>
                    <td>Verified profit calculation</td>
                    <td>Not released</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <Notice
              error={
                evidence.saleTotalMismatches > 0 ||
                evidence.costSnapshotMismatches > 0
              }
            >
              Financial evidence is shown as recorded.
              No automatic correction or profit estimate
              has been applied.
            </Notice>
          </>
        )}
      </section>
    </section>
  );
}

/* =========================================================
   OWNER WHOLESALE FINANCIAL REPORT
   ========================================================= */

function WholesaleFinance({
  api,
  staff,
}: Props) {
  const [days, setDays] =
    useState<WholesalePeriod>(30);

  const loader = useCallback(
    () => loadWholesaleReport(api, staff, days),
    [api, staff, days],
  );

  const resource = useResource(loader);
  const report = resource.data;

  return (
    <section className="gs-workspace">
      <section className="gs-panel">
        <div className="gs-section-heading">
          <h3>Wholesale financial performance</h3>

          <div className="gs-actions">
            {([1, 7, 30, 90] as const).map(value => (
              <button
                className={
                  days === value
                    ? "gd-primary"
                    : "gd-secondary"
                }
                key={value}
                aria-pressed={days === value}
                onClick={() => setDays(value)}
              >
                {value === 1 ? "Today" : `${value} days`}
              </button>
            ))}

            <button
              className="gd-secondary"
              disabled={resource.loading}
              onClick={resource.refresh}
            >
              <RefreshCw size={15} />
              Refresh
            </button>
          </div>
        </div>

        <p className="gs-muted">
          Wholesale reports cover all authorized business
          locations. The period filter here is independent
          of the retail report date range.
        </p>
      </section>

      <Feedback
        loading={resource.loading}
        error={resource.error}
        refresh={resource.refresh}
      />

      {report && (
        <>
          <p className="gs-muted">
            {report.from} to {report.to} · Africa/Lagos
          </p>

          <div className="gs-metric-grid">
            <Metric
              label="Wholesale order value"
              value={money(report.orders.totalMinor)}
              description={`${report.orders.count} orders created`}
            />

            <Metric
              label="Dispatched goods value"
              value={money(report.dispatches.valueMinor)}
              description={`${report.dispatches.count} completed handovers`}
            />

            <Metric
              label="Payments received in period"
              value={money(report.payments.totalMinor)}
              description={`${report.payments.count} recorded payments`}
            />

            <Metric
              label="Outstanding across all orders"
              value={money(report.outstanding.totalMinor)}
              description="Balance as of report generation"
            />
          </div>

          <section className="gs-panel">
            <h3>Wholesale payment channels</h3>

            <div className="gs-metric-grid">
              <Metric
                label="Cash"
                value={money(report.payments.cashMinor)}
              />

              <Metric
                label="Bank transfer"
                value={money(report.payments.transferMinor)}
              />

              <Metric
                label="Card / POS terminal"
                value={money(report.payments.cardMinor)}
              />
            </div>
          </section>

          <section className="gs-panel">
            <h3>Dispatch and customer balances</h3>

            <div className="gs-metric-grid">
              <Metric
                label="Bottles dispatched in period"
                value={count(report.dispatches.bottles)}
              />

              <Metric
                label="Orders awaiting dispatch"
                value={count(
                  report.outstanding.pendingDispatchCount,
                )}
              />

              <Metric
                label="Unpaid orders"
                value={count(report.outstanding.unpaidCount)}
              />

              <Metric
                label="Partially paid orders"
                value={count(
                  report.outstanding.partiallyPaidCount,
                )}
              />

              <Metric
                label="Fully paid orders"
                value={count(report.outstanding.paidCount)}
              />

              <Metric
                label="Outstanding on dispatched orders"
                value={money(
                  report.outstanding.dispatchedOutstandingMinor,
                )}
              />
            </div>
          </section>

          <section className="gs-panel">
            <h3>Wholesale performance by location</h3>

            <div className="gs-table-scroll">
              <table className="gs-table">
                <thead>
                  <tr>
                    <th>Location</th>
                    <th>Orders</th>
                    <th>Order value</th>
                    <th>Dispatched value</th>
                    <th>Received payments</th>
                    <th>Outstanding</th>
                  </tr>
                </thead>

                <tbody>
                  {report.locations.map(location => (
                    <tr key={location.id}>
                      <td>
                        {location.name}

                        {!location.active && (
                          <small>Inactive location</small>
                        )}
                      </td>

                      <td>{count(location.orderCount)}</td>
                      <td>{money(location.orderMinor)}</td>
                      <td>{money(location.dispatchMinor)}</td>
                      <td>{money(location.receivedMinor)}</td>
                      <td>{money(location.outstandingMinor)}</td>
                    </tr>
                  ))}

                  {!report.locations.length && (
                    <tr>
                      <td colSpan={6}>
                        No wholesale location records.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <Notice
              error={
                report.outstanding.paymentMismatchCount > 0
              }
            >
              {report.outstanding.paymentMismatchCount > 0
                ? "Wholesale payment ledger discrepancies require review."
                : "No wholesale payment ledger discrepancies were reported."}
            </Notice>

            <p className="gs-muted">
              Order value, dispatched value and payments
              received are not interchangeable. Wholesale
              invoice and refund reconciliation are not yet
              connected to the accounting profit calculation.
            </p>
          </section>
        </>
      )}
    </section>
  );
}

/* =========================================================
   REPORT FILTERS AND NATIVE REPORT ENTRY POINT
   ========================================================= */

function defaultFilters(): ReportFilters {
  const today = lagosDate();

  return {
    from: shiftReportDate(today, -29),
    to: today,
    locationId: "",
  };
}

export function DesktopReports({
  api,
  staff,
}: Props) {
  const owner = staff.role === "owner";

  const [tab, setTab] = useState<
    "retail" | "wholesale" | "integrity"
  >("retail");

  const [filters, setFilters] =
    useState<ReportFilters>(defaultFilters);

  const [draft, setDraft] =
    useState<ReportFilters>(defaultFilters);

  const [error, setError] = useState("");

  const loader = useCallback(
    () => loadFinancialReport(api, staff, filters),
    [api, staff, filters],
  );

  const report = useResource(loader);

  function preset(days: number) {
    const today = lagosDate();

    const next = {
      ...filters,
      from: shiftReportDate(today, -(days - 1)),
      to: today,
    };

    setDraft(next);
    setFilters(next);
    setError("");
  }

  function apply(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (
      !validDate(draft.from) ||
      !validDate(draft.to) ||
      draft.from > draft.to
    ) {
      setError("Select a valid chronological date range.");
      return;
    }

    setError("");
    setFilters({ ...draft });
  }

  return (
    <section className="gs-workspace">
      <header className="gs-heading">
        <div>
          <span className="gs-kicker">
            BUSINESS INTELLIGENCE
          </span>

          <h2>Reports & analytics</h2>

          <p>
            Review verified business activity, financial
            records and inventory cost evidence.
          </p>
        </div>
      </header>

      <div className="gs-actions">
        <button
          className={
            tab === "retail"
              ? "gd-primary"
              : "gd-secondary"
          }
          aria-pressed={tab === "retail"}
          onClick={() => setTab("retail")}
        >
          <BarChart3 size={17} />
          {owner ? "Financial overview" : "Operational reports"}
        </button>

        {owner && (
          <button
            className={
              tab === "wholesale"
                ? "gd-primary"
                : "gd-secondary"
            }
            aria-pressed={tab === "wholesale"}
            onClick={() => setTab("wholesale")}
          >
            Wholesale reports
          </button>
        )}

        <button
          className={
            tab === "integrity"
              ? "gd-primary"
              : "gd-secondary"
          }
          aria-pressed={tab === "integrity"}
          onClick={() => setTab("integrity")}
        >
          <ClipboardCheck size={17} />
          Cost & reconciliation
        </button>
      </div>

      {tab !== "wholesale" && (
        <section className="gs-panel">
          <div className="gs-section-heading">
            <h3>
              <CalendarDays size={17} />
              Reporting period
            </h3>

            <div className="gs-actions">
              {[
                { days: 1, label: "Today" },
                { days: 7, label: "7 days" },
                { days: 30, label: "30 days" },
                { days: 90, label: "90 days" },
                { days: 365, label: "1 year" },
              ].map(item => (
                <button
                  className="gd-secondary"
                  key={item.days}
                  onClick={() => preset(item.days)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <form
            className="gs-search"
            onSubmit={apply}
          >
            <label>
              From

              <input
                type="date"
                required
                value={draft.from}
                max={draft.to}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    from: event.target.value,
                  }))
                }
              />
            </label>

            <label>
              To

              <input
                type="date"
                required
                value={draft.to}
                min={draft.from}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    to: event.target.value,
                  }))
                }
              />
            </label>

            <label>
              Location

              <select
                value={draft.locationId}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    locationId: event.target.value,
                  }))
                }
              >
                <option value="">
                  All authorized locations
                </option>

                {report.data?.locations.map(location => (
                  <option
                    key={location.id}
                    value={location.id}
                  >
                    {location.name}
                  </option>
                ))}
              </select>
            </label>

            <button
              className="gd-primary"
              type="submit"
            >
              Apply filters
            </button>

            <button
              className="gd-secondary"
              type="button"
              disabled={report.loading}
              onClick={report.refresh}
            >
              <RefreshCw size={15} />
              Refresh
            </button>
          </form>

          <Notice error>{error}</Notice>
        </section>
      )}

      {tab === "retail" ? (
        <>
          <Feedback
            loading={report.loading}
            error={report.error}
            refresh={report.refresh}
          />

          {report.data && (
            <RetailReport
              report={report.data}
              owner={owner}
            />
          )}
        </>
      ) : tab === "wholesale" && owner ? (
        <WholesaleFinance
          api={api}
          staff={staff}
        />
      ) : (
        <IntegrityReport
          key={`${filters.from}:${filters.to}:${filters.locationId}`}
          api={api}
          staff={staff}
          filters={filters}
        />
      )}
    </section>
  );
}