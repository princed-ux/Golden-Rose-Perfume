import {
  useCallback,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Building2,
  Copy,
  Globe2,
  KeyRound,
  Mail,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  UsersRound,
  Wallet,
} from "lucide-react";

import type {
  DesktopApi,
  StaffIdentity,
} from "./api";

import {
  ROLE_MODULES,
  WORKSPACE_MODULES,
} from "./domain";

import {
  employeeRoles,
  loadStaffDirectory,
  updateEmployee,
  issueInvitation,
  cancelInvitation,
  loadEmployeeAccounts,
  manageEmployeeAccount,
  loadPermissionDirectory,
  saveEmployeePermissions,
  effectivePermission,
  editableModules,
  loadBusinessSettings,
  saveAdminSetting,
  loadAuditHistory,
  auditModules,
  type Employee,
  type EmployeeRole,
  type EmployeeProfileInput,
  type StaffLocation,
  type PermissionEmployee,
  type PermissionOverrides,
  type EditableModule,
  type BusinessProfile,
  type BusinessLocation,
  type WhatsAppContact,
  type SocialLink,
  type AuditFilters,
} from "./admin-api";

import {
  lagosDate,
  shiftReportDate,
  validDate,
} from "./management-api";

import { useResource } from "./stock-hooks";
import { Modal } from "./dialogs";

import "./stock-workspace.css";

interface Props {
  api: DesktopApi;
  staff: StaffIdentity;
}

type Payload = Record<string, unknown>;

type SaveSetting = (
  action: Parameters<typeof saveAdminSetting>[2],
  payload: Payload,
) => void;

/* =========================================================
   SHARED ADMINISTRATION COMPONENTS
   ========================================================= */

function field(form: FormData, name: string) {
  return String(form.get(name) ?? "").trim();
}

function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "The administration operation could not be confirmed.";
}

function dateLabel(value: string) {
  return new Intl.DateTimeFormat("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Lagos",
  }).format(new Date(value));
}

function Notice({
  children,
  error = false,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  if (!children) return null;

  return (
    <div
      className={
        "gs-notice" +
        (error ? " gs-notice--error" : "")
      }
      role={error ? "alert" : "status"}
    >
      {children}
    </div>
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
        <Notice>Retrieving administration records…</Notice>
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
}: {
  label: string;
  value: string | number;
}) {
  return (
    <article className="gs-metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </article>
  );
}

function OwnerOnly() {
  return (
    <Notice error>
      Only the authorized business owner can access
      this administration module.
    </Notice>
  );
}

/* =========================================================
   ADMINISTRATION MUTATION PROTECTION

   Non-idempotent requests are not automatically retried.
   Unknown outcomes require the owner to inspect the
   refreshed records before sending another request.
   ========================================================= */

function useAdminAction() {
  const lock = useRef(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [review, setReview] = useState(false);

  async function execute<T>(
    operation: () => Promise<T>,
    completed: (value: T) => void,
    success: string,
    refresh: () => void,
  ) {
    if (lock.current || review) return;

    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");

    try {
      const result = await operation();

      setNotice(success);
      completed(result);

    } catch (issue) {
      setError(errorText(issue));
      setReview(true);

    } finally {
      try {
        refresh();
      } finally {
        lock.current = false;
        setBusy(false);
      }
    }
  }

  return {
    busy,
    error,
    notice,
    review,
    blocked: busy || review,
    execute,

    acknowledge() {
      setReview(false);
      setError("");
    },
  };
}

function ActionFeedback({
  action,
  ready,
  refresh,
}: {
  action: ReturnType<typeof useAdminAction>;
  ready: boolean;
  refresh: () => void;
}) {
  return (
    <>
      <Notice>{action.notice}</Notice>
      <Notice error>{action.error}</Notice>

      {action.review && (
        <section className="gs-recovery">
          <strong>Review the latest records</strong>

          <p className="gs-muted">
            Check whether the previous request was saved.
            Do not submit another request until its outcome
            has been established.
          </p>

          <div className="gs-actions">
            <button
              className="gd-secondary"
              onClick={refresh}
            >
              Refresh records
            </button>

            <button
              className="gd-primary"
              disabled={!ready || action.busy}
              onClick={() => {
                if (
                  window.confirm(
                    "Have you inspected the current records and confirmed that it is safe to continue?",
                  )
                ) {
                  action.acknowledge();
                }
              }}
            >
              Records reviewed
            </button>
          </div>
        </section>
      )}
    </>
  );
}

/* =========================================================
   EMPLOYEE ROLE AND LOCATION FIELDS
   ========================================================= */

function AssignmentFields({
  locations,
  employee,
}: {
  locations: StaffLocation[];
  employee?: Employee;
}) {
  return (
    <>
      <label>
        Employee role

        <select
          name="role"
          defaultValue={employee?.role ?? "cashier"}
          required
        >
          {Object.entries(employeeRoles).map(
            ([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ),
          )}
        </select>
      </label>

      <label>
        Assigned retail store

        <select
          name="locationId"
          required
          defaultValue={
            employee?.locationId ||
            locations.find(item => item.active)?.id ||
            ""
          }
        >
          <option value="">Select store</option>

          {locations
            .filter(
              item =>
                item.active ||
                item.id === employee?.locationId,
            )
            .map(item => (
              <option
                key={item.id}
                value={item.id}
                disabled={!item.active}
              >
                {item.name}
                {!item.active ? " — inactive" : ""}
              </option>
            ))}
        </select>
      </label>
    </>
  );
}

function PasswordFields() {
  return (
    <>
      <label>
        Temporary password

        <input
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={72}
          required
        />
      </label>

      <label>
        Confirm temporary password

        <input
          name="confirmation"
          type="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={72}
          required
        />
      </label>

      <p className="gs-muted gs-full">
        Share temporary passwords privately.
        They expire in 24 hours and must be replaced
        by the employee during enrollment.
      </p>
    </>
  );
}

/* =========================================================
   EMPLOYEE CREATE / INVITATION FORM
   ========================================================= */

function EmployeeEditor({
  locations,
  directAvailable,
  disabled,
  close,
  create,
}: {
  locations: StaffLocation[];
  directAvailable: boolean;
  disabled: boolean;
  close: () => void;
  create: (
    profile: EmployeeProfileInput,
    password?: {
      password: string;
      confirmation: string;
    },
  ) => void;
}) {
  const [mode, setMode] =
    useState<"invite" | "account">("invite");

  const [error, setError] = useState("");

  function submit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (disabled) return;

    const form = new FormData(event.currentTarget);

    const profile: EmployeeProfileInput = {
      fullName: field(form, "fullName"),
      email: field(form, "email").toLowerCase(),
      username: field(form, "username").toLowerCase(),
      role: field(form, "role") as EmployeeRole,
      locationId: field(form, "locationId"),
    };

    if (mode === "account") {
      if (!directAvailable) return;

      const password = String(
        form.get("password") ?? "",
      );

      const confirmation = String(
        form.get("confirmation") ?? "",
      );

      if (
        password.length < 8 ||
        new TextEncoder().encode(password).length > 72 ||
        password !== confirmation
      ) {
        setError(
          "Enter matching passwords of at least eight characters and no more than 72 UTF-8 bytes.",
        );
        return;
      }

      /*
       * Clear password fields after reading them.
       * Do not preserve passwords in React state.
       */
      for (const name of [
        "password",
        "confirmation",
      ]) {
        const input =
          event.currentTarget.elements.namedItem(name);

        if (input instanceof HTMLInputElement) {
          input.value = "";
        }
      }

      setError("");
      create(profile, {
        password,
        confirmation,
      });

      return;
    }

    setError("");
    create(profile);
  }

  return (
    <section className="gs-panel">
      <div className="gs-section-heading">
        <h3>Add employee</h3>

        <button
          className="gd-secondary"
          disabled={disabled}
          onClick={close}
        >
          Close
        </button>
      </div>

      <div className="gs-actions">
        <button
          className={
            mode === "invite"
              ? "gd-primary"
              : "gd-secondary"
          }
          disabled={disabled}
          onClick={() => setMode("invite")}
        >
          <Mail size={16} />
          Employee invitation
        </button>

        <button
          className={
            mode === "account"
              ? "gd-primary"
              : "gd-secondary"
          }
          disabled={disabled || !directAvailable}
          onClick={() => setMode("account")}
        >
          <KeyRound size={16} />
          Create login credentials
        </button>
      </div>

      {!directAvailable && (
        <Notice>
          Direct password provisioning is unavailable.
          The invitation workflow remains available.
          Check the trusted server and email-confirmation
          configuration for direct employee accounts.
        </Notice>
      )}

      <Notice error>{error}</Notice>

      <form onSubmit={submit}>
        <fieldset disabled={disabled}>
          <div className="gs-form-grid">
            <label>
              Full name

              <input
                name="fullName"
                minLength={2}
                maxLength={120}
                required
                placeholder="Employee's full name"
              />
            </label>

            <label>
              Work email

              <input
                name="email"
                type="email"
                maxLength={254}
                required
                autoComplete="off"
              />
            </label>

            <label>
              Username (optional)

              <input
                name="username"
                maxLength={32}
                pattern="[a-zA-Z0-9][a-zA-Z0-9._-]{2,31}"
                placeholder="e.g. cashier01"
                autoComplete="off"
              />
            </label>

            <AssignmentFields locations={locations} />

            {mode === "account" && (
              <PasswordFields />
            )}
          </div>

          <p className="gs-muted">
            {mode === "invite"
              ? "Create a private, single-use invitation valid for 24 hours. The employee completes their account setup using their work email."
              : "Create a staff account with a temporary password. Existing enrollment and email-verification requirements remain enforced."}
          </p>

          <button
            className="gd-primary"
            type="submit"
          >
            <UsersRound size={17} />

            {mode === "invite"
              ? "Create invitation"
              : "Create employee account"}
          </button>
        </fieldset>
      </form>
    </section>
  );
}

/* =========================================================
   EMPLOYEE ASSIGNMENT EDITOR
   ========================================================= */

function EmployeeAssignment({
  employee,
  locations,
  disabled,
  close,
  save,
}: {
  employee: Employee;
  locations: StaffLocation[];
  disabled: boolean;
  close: () => void;
  save: (
    assignment: {
      role: EmployeeRole;
      locationId: string;
    },
  ) => void;
}) {
  return (
    <Modal
      title={`Edit ${employee.fullName}`}
      busy={disabled}
      close={close}
    >
      <section className="gs-panel">
        <p>{employee.email}</p>

        <form
          onSubmit={event => {
            event.preventDefault();

            const form = new FormData(
              event.currentTarget,
            );

            if (
              window.confirm(
                "Apply this role and store assignment? Existing employee sessions may require reauthentication.",
              )
            ) {
              save({
                role: field(form, "role") as EmployeeRole,
                locationId: field(form, "locationId"),
              });
            }
          }}
        >
          <fieldset disabled={disabled}>
            <div className="gs-form-grid">
              <AssignmentFields
                employee={employee}
                locations={locations}
              />
            </div>

            <button
              className="gd-primary"
              type="submit"
            >
              Save assignment
            </button>
          </fieldset>
        </form>
      </section>
    </Modal>
  );
}

/* =========================================================
   PASSWORD REPLACEMENT
   ========================================================= */

function ReplacePassword({
  employee,
  disabled,
  close,
  save,
}: {
  employee: Employee;
  disabled: boolean;
  close: () => void;
  save: (password: string, confirmation: string) => void;
}) {
  const [error, setError] = useState("");

  function submit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    const form = new FormData(event.currentTarget);

    const password =
      String(form.get("password") ?? "");

    const confirmation =
      String(form.get("confirmation") ?? "");

    if (
      password.length < 8 ||
      new TextEncoder().encode(password).length > 72 ||
      password !== confirmation
    ) {
      setError("Check the matching password fields.");
      return;
    }

    if (
      !window.confirm(
        `Replace the temporary password for ${employee.fullName}? The account will require password enrollment again.`,
      )
    ) {
      return;
    }

    event.currentTarget.reset();
    setError("");

    save(password, confirmation);
  }

  return (
    <Modal
      title="Replace employee password"
      busy={disabled}
      close={close}
    >
      <section className="gs-panel">
        <strong>{employee.fullName}</strong>
        <p>{employee.email}</p>

        <Notice error>{error}</Notice>

        <form onSubmit={submit}>
          <fieldset disabled={disabled}>
            <div className="gs-form-grid">
              <PasswordFields />
            </div>

            <button
              className="gd-primary"
              type="submit"
            >
              Replace temporary password
            </button>
          </fieldset>
        </form>
      </section>
    </Modal>
  );
}

/* =========================================================
   NATIVE STAFF MANAGEMENT
   ========================================================= */

function StaffManagement({
  api,
  staff,
}: Props) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");

  const [adding, setAdding] = useState(false);

  const [editing, setEditing] =
    useState<Employee | null>(null);

  const [resetting, setResetting] =
    useState<Employee | null>(null);

  const [invitation, setInvitation] =
    useState<{
      email: string;
      url: string;
    } | null>(null);

  const [copyNotice, setCopyNotice] =
    useState("");

  const [accountNotice, setAccountNotice] =
    useState("");

  const staffLoader = useCallback(
    () => loadStaffDirectory(api, staff),
    [api, staff],
  );

  const accountLoader = useCallback(
    () => loadEmployeeAccounts(api, staff),
    [api, staff],
  );

  const directory = useResource(staffLoader);
  const accounts = useResource(accountLoader);

  const action = useAdminAction();

  const data = directory.data;

  const directAvailable =
    accounts.data?.confirmation === "required" &&
    !accounts.error &&
    !accounts.loading;

  const disabled =
    action.blocked ||
    directory.loading ||
    Boolean(directory.error);

  function refresh() {
    directory.refresh();
    accounts.refresh();
  }

  function create(
    profile: EmployeeProfileInput,
    password?: {
      password: string;
      confirmation: string;
    },
  ) {
    setAccountNotice("");

    if (password) {
      void action.execute(
        () =>
          manageEmployeeAccount(
            api,
            staff,
            "account.create",
            {
              ...profile,
              ...password,
            },
          ),

        result => {
          setAccountNotice(result);
          setAdding(false);
        },

        "Employee account operation confirmed.",
        refresh,
      );

    } else {
      void action.execute(
        () =>
          issueInvitation(api, staff, {
            action: "invite",
            profile,
          }),

        result => {
          setInvitation(result);
          setAdding(false);
          setCopyNotice("");
        },

        "Employee invitation created.",
        refresh,
      );
    }
  }

  const employees = data?.employees ?? [];

  const visible = employees.filter(employee =>
    (
      status === "all" ||
      employee.status === status
    ) &&
    [
      employee.fullName,
      employee.email,
      employee.username ?? "",
      employeeRoles[employee.role],
    ].some(value =>
      value.toLowerCase().includes(
        search.trim().toLowerCase(),
      ),
    ),
  );

  return (
    <section className="gs-workspace">
      <header className="gs-heading">
        <div>
          <span className="gs-kicker">
            EMPLOYEE ADMINISTRATION
          </span>

          <h2>Staff management</h2>

          <p>
            Manage employee accounts, roles,
            store assignments and staff access.
          </p>
        </div>

        <div className="gs-actions">
          <button
            className="gd-secondary"
            disabled={directory.loading || action.busy}
            onClick={refresh}
          >
            <RefreshCw size={16} />
            Refresh
          </button>

          <button
            className="gd-primary"
            disabled={
              disabled ||
              !data?.locations.some(item => item.active)
            }
            onClick={() => setAdding(value => !value)}
          >
            <Plus size={17} />
            Add employee
          </button>
        </div>
      </header>

      <div className="gs-metric-grid">
        <Metric
          label="Active employees"
          value={
            data
              ? employees.filter(
                  item => item.status === "active",
                ).length
              : "—"
          }
        />

        <Metric
          label="Suspended employees"
          value={
            data
              ? employees.filter(
                  item => item.status === "suspended",
                ).length
              : "—"
          }
        />

        <Metric
          label="Pending invitations"
          value={
            data
              ? data.invitations.filter(
                  item => item.status === "pending",
                ).length
              : "—"
          }
        />

        <Metric
          label="Internal role types"
          value={6}
        />
      </div>

      <ActionFeedback
        action={action}
        ready={
          Boolean(data) &&
          !directory.loading &&
          !directory.error
        }
        refresh={refresh}
      />

      <Notice>{accountNotice}</Notice>

      <section className="gs-panel">
        <h3>Employee account readiness</h3>

        <p className="gs-muted">
          Owner, Manager, Cashier, Inventory Staff,
          Sales Staff and Accountant are the six internal
          roles. Customer accounts are not staff accounts.
        </p>

        <p>
          Direct employee credentials:{" "}
          <strong>
            {accounts.loading
              ? "Checking configuration"
              : directAvailable
                ? "Available"
                : "Unavailable"}
          </strong>
        </p>

        <p>
          Work-email confirmation:{" "}
          <strong>
            {accounts.data?.confirmation ?? "Not verified"}
          </strong>
        </p>

        {accounts.error && (
          <Notice error>{accounts.error}</Notice>
        )}

        <p className="gs-muted">
          Individual module access is managed separately
          through Staff Permissions. Changing an employee&apos;s
          role is not required to grant a supported module.
        </p>
      </section>

      {adding && data && (
        <EmployeeEditor
          locations={data.locations}
          disabled={disabled}
          directAvailable={directAvailable}
          close={() => setAdding(false)}
          create={create}
        />
      )}

      <Feedback
        loading={directory.loading}
        error={directory.error}
        refresh={directory.refresh}
      />

      {data && (
        <>
          <section className="gs-panel">
            <div className="gs-search">
              <div className="gs-search-input">
                <Search size={17} />

                <input
                  value={search}
                  aria-label="Search employees"
                  placeholder="Name, work email or role"
                  onChange={event =>
                    setSearch(event.target.value)
                  }
                />
              </div>

              <select
                value={status}
                aria-label="Employee status"
                onChange={event =>
                  setStatus(event.target.value)
                }
              >
                <option value="all">All employees</option>
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
                <option value="revoked">Revoked</option>
              </select>
            </div>

            <div className="gs-table-scroll">
              <table className="gs-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Role</th>
                    <th>Assigned store</th>
                    <th>Access</th>
                    <th>Account state</th>
                    <th>Actions</th>
                  </tr>
                </thead>

                <tbody>
                  {visible.map(employee => (
                    <tr key={employee.id}>
                      <td>
                        <strong>{employee.fullName}</strong>
                        <small>{employee.email}</small>
                      </td>

                      <td>{employeeRoles[employee.role]}</td>

                      <td>
                        {data.locations.find(
                          item => item.id === employee.locationId,
                        )?.name ?? "Unassigned"}
                      </td>

                      <td>
                        <span className="gs-state">
                          {employee.status}
                        </span>
                      </td>

                      <td>
                        {accounts.data?.states[employee.id]
                          ?.replaceAll("_", " ") ??
                          "Not verified"}
                      </td>

                      <td>
                        {employee.status === "revoked" ? (
                          <small>
                            Rehire through a new invitation.
                          </small>
                        ) : (
                          <div className="gs-actions">
                            <button
                              className="gd-secondary"
                              disabled={disabled}
                              onClick={() =>
                                setEditing(employee)
                              }
                            >
                              Edit assignment
                            </button>

                            <button
                              className="gd-secondary"
                              disabled={disabled || !directAvailable}
                              onClick={() =>
                                setResetting(employee)
                              }
                            >
                              Replace password
                            </button>

                            {accounts.data?.states[employee.id] ===
                              "awaiting_verification" && (
                                <button
                                  className="gd-secondary"
                                  disabled={
                                    disabled ||
                                    !directAvailable
                                  }
                                  onClick={() =>
                                    void action.execute(
                                      () =>
                                        manageEmployeeAccount(
                                          api,
                                          staff,
                                          "account.resend",
                                          { id: employee.id },
                                        ),
                                      setAccountNotice,
                                      "Confirmation request completed.",
                                      refresh,
                                    )
                                  }
                                >
                                  Resend confirmation
                                </button>
                              )}

                            <button
                              className="gd-secondary"
                              disabled={disabled}
                              onClick={() => {
                                const operation =
                                  employee.status === "active"
                                    ? "suspend"
                                    : "restore";

                                if (
                                  window.confirm(
                                    `${operation === "suspend" ? "Suspend" : "Restore"} access for ${employee.fullName}?`,
                                  )
                                ) {
                                  void action.execute(
                                    () =>
                                      updateEmployee(
                                        api,
                                        staff,
                                        operation,
                                        employee.id,
                                      ),
                                    () => undefined,
                                    "Employee access updated.",
                                    refresh,
                                  );
                                }
                              }}
                            >
                              {employee.status === "active"
                                ? "Suspend"
                                : "Restore"}
                            </button>

                            <button
                              className="gd-secondary"
                              disabled={disabled}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    `Revoke all staff access for ${employee.fullName}? This preserves historical activity. Rehiring requires a new invitation.`,
                                  )
                                ) {
                                  void action.execute(
                                    () =>
                                      updateEmployee(
                                        api,
                                        staff,
                                        "revoke",
                                        employee.id,
                                      ),
                                    () => undefined,
                                    "Employee access revoked.",
                                    refresh,
                                  );
                                }
                              }}
                            >
                              Revoke access
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}

                  {!visible.length && (
                    <tr>
                      <td colSpan={6}>
                        No matching employee records.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="gs-panel">
            <h3>Recent employee invitations</h3>

            <p className="gs-muted">
              The existing service returns up to
              100 recent invitations.
            </p>

            <div className="gs-table-scroll">
              <table className="gs-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Role</th>
                    <th>Expires</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>

                <tbody>
                  {data.invitations.map(item => (
                    <tr key={item.id}>
                      <td>
                        <strong>{item.fullName}</strong>
                        <small>{item.email}</small>
                      </td>

                      <td>{employeeRoles[item.role]}</td>
                      <td>{dateLabel(item.expiresAt)}</td>

                      <td>
                        <span className="gs-state">
                          {item.status}
                        </span>
                      </td>

                      <td>
                        {["pending", "expired"]
                          .includes(item.status) && (
                            <div className="gs-actions">
                              <button
                                className="gd-secondary"
                                disabled={disabled}
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      "Issue a fresh invitation and invalidate the previous invitation code?",
                                    )
                                  ) {
                                    void action.execute(
                                      () =>
                                        issueInvitation(
                                          api,
                                          staff,
                                          {
                                            action: "reissue",
                                            id: item.id,
                                          },
                                        ),
                                      result => {
                                        setInvitation(result);
                                        setCopyNotice("");
                                      },
                                      "Invitation reissued.",
                                      refresh,
                                    );
                                  }
                                }}
                              >
                                Reissue
                              </button>

                              {item.status === "pending" && (
                                <button
                                  className="gd-secondary"
                                  disabled={disabled}
                                  onClick={() => {
                                    if (
                                      window.confirm(
                                        "Cancel this employee invitation?",
                                      )
                                    ) {
                                      void action.execute(
                                        () =>
                                          cancelInvitation(
                                            api,
                                            staff,
                                            item.id,
                                          ),
                                        () => undefined,
                                        "Invitation cancelled.",
                                        refresh,
                                      );
                                    }
                                  }}
                                >
                                  Cancel invitation
                                </button>
                              )}
                            </div>
                          )}
                      </td>
                    </tr>
                  ))}

                  {!data.invitations.length && (
                    <tr>
                      <td colSpan={5}>
                        No employee invitations recorded.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="gs-panel">
            <h3>Recent employee activity</h3>

            <div className="gs-table-scroll">
              <table className="gs-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Performed by</th>
                    <th>Employee / subject</th>
                    <th>Action</th>
                  </tr>
                </thead>

                <tbody>
                  {data.audit.map(event => (
                    <tr key={event.id}>
                      <td>{dateLabel(event.createdAt)}</td>
                      <td>{event.actor}</td>
                      <td>{event.subject}</td>
                      <td>
                        {event.action.replaceAll("_", " ")}
                      </td>
                    </tr>
                  ))}

                  {!data.audit.length && (
                    <tr>
                      <td colSpan={4}>
                        No employee activity recorded.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {editing && data && (
        <EmployeeAssignment
          employee={editing}
          locations={data.locations}
          disabled={action.busy}
          close={() => setEditing(null)}
          save={assignment =>
            void action.execute(
              () =>
                updateEmployee(
                  api,
                  staff,
                  "update",
                  editing.id,
                  assignment,
                ),
              () => setEditing(null),
              "Employee assignment saved.",
              refresh,
            )
          }
        />
      )}

      {resetting && (
        <ReplacePassword
          employee={resetting}
          disabled={action.busy}
          close={() => setResetting(null)}
          save={(password, confirmation) =>
            void action.execute(
              () =>
                manageEmployeeAccount(
                  api,
                  staff,
                  "account.replace",
                  {
                    id: resetting.id,
                    password,
                    confirmation,
                  },
                ),
              result => {
                setAccountNotice(result);
                setResetting(null);
              },
              "Password replacement operation confirmed.",
              refresh,
            )
          }
        />
      )}

      {invitation && (
        <Modal
          title="Private employee invitation"
          close={() => {
            setInvitation(null);
            setCopyNotice("");
          }}
        >
          <section className="gs-panel">
            <p>Employee: {invitation.email}</p>

            <label>
              Single-use invitation link

              <textarea
                readOnly
                rows={4}
                value={invitation.url}
                onFocus={event =>
                  event.currentTarget.select()
                }
              />
            </label>

            <button
              className="gd-primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(
                    invitation.url,
                  );

                  setCopyNotice("Invitation link copied.");

                } catch {
                  setCopyNotice(
                    "Clipboard unavailable. Select and copy the link manually.",
                  );
                }
              }}
            >
              <Copy size={16} />
              Copy invitation link
            </button>

            <Notice>{copyNotice}</Notice>

            <p className="gs-muted">
              Share this privately with the intended employee.
              The desktop has not automatically emailed this
              invitation. Closing this dialog clears the raw
              invitation link from the interface.
            </p>
          </section>
        </Modal>
      )}
    </section>
  );
}

export function DesktopStaff(props: Props) {
  return props.staff.role === "owner"
    ? <StaffManagement {...props} />
    : <OwnerOnly />;
}

/* =========================================================
   INDIVIDUAL STAFF PERMISSION SWITCHES
   ========================================================= */

const delegatedLabels: Record<EditableModule, string> = {
  wholesale: "Wholesale Sales",
  dispatch: "Dispatch Management",
  invoices: "Invoices & Quotations",
};

function PermissionSwitch({
  label,
  enabled,
  disabled,
  change,
}: {
  label: string;
  enabled: boolean;
  disabled: boolean;
  change: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={enabled}
      disabled={disabled}
      onClick={change}
      style={{
        width: 46,
        height: 26,
        minWidth: 46,
        borderRadius: 30,
        padding: 3,
        display: "flex",
        justifyContent: enabled
          ? "flex-end"
          : "flex-start",
        alignItems: "center",
        border: "1px solid #d6d3d1",
        background: enabled
          ? "#8d6b3e"
          : "#e7e5e4",
        opacity: disabled ? 0.55 : 1,
        cursor: disabled ? "not-allowed" : "pointer",
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 18,
          height: 18,
          borderRadius: "50%",
          background: "#fff",
          boxShadow: "0 1px 3px #0002",
        }}
      />
    </button>
  );
}

function PermissionEditor({
  employee,
  disabled,
  save,
}: {
  employee: PermissionEmployee;
  disabled: boolean;
  save: (overrides: PermissionOverrides) => void;
}) {
  const [overrides, setOverrides] =
    useState<PermissionOverrides>({
      ...employee.overrides,
    });

  const changed = editableModules.some(
    key =>
      overrides[key] !== employee.overrides[key],
  );

  const blocked =
    disabled ||
    employee.status !== "active";

  const inheritedModules = WORKSPACE_MODULES
    .filter(item =>
      item.id !== "invoices" &&
      item.id !== "assistant",
    );

  return (
    <section className="gs-panel">
      <div className="gs-section-heading">
        <div>
          <h3>{employee.displayName}</h3>

          <p className="gs-muted">
            {employee.email ?? "No work email"}
            {" · "}
            {employeeRoles[employee.role]}
            {" · "}
            {employee.locationName ?? "Unassigned"}
          </p>
        </div>

        <span className="gs-state">
          {employee.status}
        </span>
      </div>

      <h3>Individual module access</h3>

      {editableModules.map(moduleId => {
        const enabled = effectivePermission(
          employee,
          moduleId,
          overrides,
        );

        return (
          <div
            className="gs-section-heading"
            key={moduleId}
            style={{
              padding: "14px 0",
              borderBottom: "1px solid #e7e5e4",
            }}
          >
            <div>
              <strong>{delegatedLabels[moduleId]}</strong>

              <p className="gs-muted">
                {enabled ? "Enabled" : "Disabled"}
                {" · "}
                {overrides[moduleId]
                  ? "Individual setting"
                  : "Role default"}
              </p>
            </div>

            <div className="gs-actions">
              {overrides[moduleId] && (
                <button
                  className="gd-secondary"
                  disabled={blocked}
                  onClick={() =>
                    setOverrides(current => {
                      const next = { ...current };
                      delete next[moduleId];
                      return next;
                    })
                  }
                >
                  Reset
                </button>
              )}

              <PermissionSwitch
                label={`${delegatedLabels[moduleId]} for ${employee.displayName}`}
                enabled={enabled}
                disabled={blocked}
                change={() =>
                  setOverrides(current => ({
                    ...current,
                    [moduleId]: enabled
                      ? "deny"
                      : "allow",
                  }))
                }
              />
            </div>
          </div>
        );
      })}

      <div className="gs-section-heading">
        <div>
          <strong>Amara Assistant</strong>

          <p className="gs-muted">
            Always available to internal staff.
          </p>
        </div>

        <PermissionSwitch
          label="Amara Assistant"
          enabled
          disabled
          change={() => undefined}
        />
      </div>

      <div className="gs-actions">
        <button
          className="gd-primary"
          disabled={blocked || !changed}
          onClick={() => {
            if (
              window.confirm(
                `Save the individual permissions for ${employee.displayName}?`,
              )
            ) {
              save(overrides);
            }
          }}
        >
          <ShieldCheck size={17} />
          Save permissions
        </button>

        <button
          className="gd-secondary"
          disabled={blocked || !changed}
          onClick={() =>
            setOverrides({ ...employee.overrides })
          }
        >
          Discard changes
        </button>

        <button
          className="gd-secondary"
          disabled={
            blocked ||
            Object.keys(overrides).length === 0
          }
          onClick={() => setOverrides({})}
        >
          Restore role defaults
        </button>
      </div>

      {employee.status !== "active" && (
        <Notice>
          Restore the employee&apos;s active staff account
          before changing individual permissions.
        </Notice>
      )}

      <details className="gs-variant">
        <summary>Other existing role permissions</summary>

        <p className="gs-muted">
          These modules still use the deployed server&apos;s
          role-based authorization. Individual switches
          are not yet available for them.
        </p>

        {inheritedModules.map(item => {
          const permitted =
            ROLE_MODULES[employee.role].includes(item.id);

          return (
            <div
              className="gs-section-heading"
              key={item.id}
            >
              <span>{item.label}</span>

              <small className="gs-muted">
                {permitted
                  ? "Role access enabled"
                  : "Role access restricted"}
              </small>
            </div>
          );
        })}
      </details>
    </section>
  );
}

function PermissionsManagement({
  api,
  staff,
}: Props) {
  const [search, setSearch] = useState("");

  const [selected, setSelected] =
    useState("");

  const loader = useCallback(
    () => loadPermissionDirectory(api, staff),
    [api, staff],
  );

  const directory = useResource(loader);

  const action = useAdminAction();

  const data = directory.data;

  const employees = data?.items.filter(item =>
    [
      item.displayName,
      item.email ?? "",
      employeeRoles[item.role],
    ].some(value =>
      value.toLowerCase().includes(
        search.trim().toLowerCase(),
      ),
    ),
  ) ?? [];

  const employee =
    data?.items.find(
      item => item.userId === selected,
    );

  return (
    <section className="gs-workspace">
      <header className="gs-heading">
        <div>
          <span className="gs-kicker">
            INDIVIDUAL EMPLOYEE ACCESS
          </span>

          <h2>Staff permissions</h2>

          <p>
            Grant supported responsibilities to individual
            employees without changing their existing roles.
          </p>
        </div>

        <button
          className="gd-secondary"
          disabled={directory.loading || action.busy}
          onClick={directory.refresh}
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </header>

      <ActionFeedback
        action={action}
        ready={
          Boolean(data) &&
          !directory.loading &&
          !directory.error
        }
        refresh={directory.refresh}
      />

      <section className="gs-panel">
        <div className="gs-search-input">
          <Search size={17} />

          <input
            placeholder="Search employee by name or work email"
            aria-label="Search employee permissions"
            value={search}
            onChange={event =>
              setSearch(event.target.value)
            }
          />
        </div>

        <Feedback
          loading={directory.loading}
          error={directory.error}
          refresh={directory.refresh}
        />

        <div className="gs-form-grid">
          {employees.map(item => (
            <button
              className="gd-quick-action"
              key={item.userId}
              aria-pressed={selected === item.userId}
              disabled={action.busy}
              onClick={() => {
                if (
                  selected &&
                  selected !== item.userId &&
                  !window.confirm(
                    "Switch employees? Unsaved permission selections will be discarded.",
                  )
                ) {
                  return;
                }

                setSelected(item.userId);
              }}
            >
              <span className="gd-quick-label">
                <strong>{item.displayName}</strong>

                <small>
                  {item.email}
                  {" · "}
                  {employeeRoles[item.role]}
                </small>
              </span>

              <ArrowRight size={16} />
            </button>
          ))}
        </div>

        {data && !employees.length && (
          <Notice>No matching employees.</Notice>
        )}
      </section>

      {employee && (
        <PermissionEditor
          key={`${employee.userId}:${employee.revision}:${employee.status}`}
          employee={employee}
          disabled={
            action.blocked ||
            directory.loading ||
            Boolean(directory.error)
          }
          save={overrides =>
            void action.execute(
              () =>
                saveEmployeePermissions(
                  api,
                  staff,
                  employee,
                  overrides,
                ),
              () => undefined,
              "Individual employee permissions saved.",
              directory.refresh,
            )
          }
        />
      )}

      <section className="gs-panel">
        <h3>Access safeguards</h3>

        <p>
          The owner cannot be locked out through this page.
          Business settings and permission administration
          remain owner-only.
        </p>

        <p className="gs-muted">
          The backend verifies access independently of
          the displayed navigation. Existing sessions
          refresh delegated access when the application
          regains focus and during periodic checks.
        </p>
      </section>
    </section>
  );
}

export function DesktopPermissions(props: Props) {
  return props.staff.role === "owner"
    ? <PermissionsManagement {...props} />
    : <OwnerOnly />;
}

/* =========================================================
   BUSINESS SETTINGS FORM HELPERS
   ========================================================= */

function TextField({
  name,
  label,
  value = "",
  max,
  min = 0,
  required = false,
  type = "text",
  placeholder,
  multiline = false,
}: {
  name: string;
  label: string;
  value?: string;
  max: number;
  min?: number;
  required?: boolean;
  type?: string;
  placeholder?: string;
  multiline?: boolean;
}) {
  return (
    <label className={multiline ? "gs-full" : undefined}>
      {label}

      {multiline ? (
        <textarea
          name={name}
          defaultValue={value}
          minLength={min}
          maxLength={max}
          required={required}
          placeholder={placeholder}
          rows={3}
        />
      ) : (
        <input
          name={name}
          type={type}
          defaultValue={value}
          minLength={min}
          maxLength={max}
          required={required}
          placeholder={placeholder}
        />
      )}
    </label>
  );
}

function CheckboxField({
  name,
  label,
  checked,
}: {
  name: string;
  label: string;
  checked: boolean;
}) {
  return (
    <label
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
      }}
    >
      <input
        type="checkbox"
        name={name}
        defaultChecked={checked}
      />

      {label}
    </label>
  );
}

function formPayload(form: FormData): Payload {
  return Object.fromEntries(
    Array.from(form.entries()).map(
      ([key, value]) => [
        key,
        typeof value === "string"
          ? value.trim()
          : "",
      ],
    ),
  );
}

/* =========================================================
   BUSINESS PROFILE
   ========================================================= */

function ProfileSettings({
  profile,
  disabled,
  save,
}: {
  profile: BusinessProfile;
  disabled: boolean;
  save: SaveSetting;
}) {
  return (
    <section className="gs-panel">
      <h3>
        <Building2 size={19} />
        Business profile
      </h3>

      <form
        onSubmit={event => {
          event.preventDefault();

          save("profile.save", {
            ...formPayload(
              new FormData(event.currentTarget),
            ),
            updatedAt: profile.updated_at,
          });
        }}
      >
        <fieldset disabled={disabled}>
          <div className="gs-form-grid">
            <TextField
              name="name"
              label="Business name"
              value={profile.name}
              max={120}
              min={2}
              required
            />

            <TextField
              name="phone"
              label="Business telephone"
              value={profile.phone}
              max={32}
              type="tel"
            />

            <TextField
              name="email"
              label="Business email"
              value={profile.email}
              max={254}
              type="email"
            />

            <TextField
              name="address"
              label="Business address"
              value={profile.address}
              max={300}
              multiline
            />

            <TextField
              name="description"
              label="About the business"
              value={profile.description}
              max={500}
              multiline
            />
          </div>

          <button className="gd-primary" type="submit">
            Save business profile
          </button>
        </fieldset>
      </form>
    </section>
  );
}

/* =========================================================
   STOREFRONT SETTINGS
   ========================================================= */

function StorefrontSettings({
  profile,
  disabled,
  save,
}: {
  profile: BusinessProfile;
  disabled: boolean;
  save: SaveSetting;
}) {
  return (
    <section className="gs-panel">
      <h3>
        <Globe2 size={19} />
        Website & storefront
      </h3>

      <form
        onSubmit={event => {
          event.preventDefault();

          const form = new FormData(
            event.currentTarget,
          );

          save("storefront.save", {
            ...formPayload(form),
            updatedAt: profile.updated_at,
            show_public_phone: form.has("show_public_phone"),
            show_public_email: form.has("show_public_email"),
          });
        }}
      >
        <fieldset disabled={disabled}>
          <div className="gs-form-grid">
            <TextField
              name="storefront_message"
              label="Storefront message"
              value={profile.storefront_message}
              max={180}
              multiline
            />

            <TextField
              name="delivery_note"
              label="Delivery information"
              value={profile.delivery_note}
              max={500}
              multiline
            />

            <TextField
              name="returns_note"
              label="Returns information"
              value={profile.returns_note}
              max={500}
              multiline
            />

            <CheckboxField
              name="show_public_phone"
              label="Display business telephone on website"
              checked={profile.show_public_phone}
            />

            <CheckboxField
              name="show_public_email"
              label="Display business email on website"
              checked={profile.show_public_email}
            />
          </div>

          <button className="gd-primary" type="submit">
            Save storefront preferences
          </button>
        </fieldset>
      </form>
    </section>
  );
}

/* =========================================================
   OWNER RECEIVING ACCOUNT
   ========================================================= */

function PaymentSettings({
  profile,
  disabled,
  save,
}: {
  profile: BusinessProfile;
  disabled: boolean;
  save: SaveSetting;
}) {
  return (
    <section className="gs-panel">
      <h3>
        <Wallet size={19} />
        Receiving account
      </h3>

      <p className="gs-muted">
        Configure the business bank details used for
        manual bank-transfer payments. This does not
        connect an online payment processor.
      </p>

      <form
        onSubmit={event => {
          event.preventDefault();

          const payload = formPayload(
            new FormData(event.currentTarget),
          );

          if (
            window.confirm(
              "Confirm the receiving bank details are correct. These details may be displayed to staff and customers when recording transfers.",
            )
          ) {
            save("bank.save", {
              ...payload,
              updatedAt: profile.updated_at,
            });
          }
        }}
      >
        <fieldset disabled={disabled}>
          <div className="gs-form-grid">
            <TextField
              name="bank_name"
              label="Bank name"
              value={profile.bank_name}
              max={100}
            />

            <TextField
              name="bank_account_name"
              label="Account holder"
              value={profile.bank_account_name}
              max={150}
            />

            <label>
              Account number

              <input
                name="bank_account_number"
                defaultValue={profile.bank_account_number}
                inputMode="numeric"
                pattern="[0-9]{10}"
                maxLength={10}
              />
            </label>
          </div>

          <button className="gd-primary" type="submit">
            Save receiving account
          </button>

          <button
            className="gd-secondary"
            type="button"
            onClick={() => {
              if (
                window.confirm(
                  "Remove the business receiving account? Manual transfer checkout may be unavailable until a new account is configured.",
                )
              ) {
                save("bank.save", {
                  bank_name: "",
                  bank_account_name: "",
                  bank_account_number: "",
                  updatedAt: profile.updated_at,
                });
              }
            }}
          >
            Clear receiving account
          </button>
        </fieldset>
      </form>
    </section>
  );
}

/* =========================================================
   LOCATION MANAGEMENT
   ========================================================= */

function LocationSettings({
  location,
  disabled,
  save,
}: {
  location: BusinessLocation;
  disabled: boolean;
  save: SaveSetting;
}) {
  return (
    <details className="gs-variant">
      <summary>
        {location.name}
        {" · "}
        {location.code}
        {" · "}
        {location.active ? "Active" : "Inactive"}
      </summary>

      <form
        onSubmit={event => {
          event.preventDefault();

          const form = new FormData(
            event.currentTarget,
          );

          save("location.save", {
            ...formPayload(form),
            id: location.id,
            is_public: form.has("is_public"),
          });
        }}
      >
        <fieldset disabled={disabled}>
          <div className="gs-form-grid">
            <TextField
              name="address"
              label="Street address"
              value={location.address}
              max={300}
              multiline
            />

            <TextField
              name="city"
              label="City"
              value={location.city}
              max={100}
            />

            <TextField
              name="state_region"
              label="State / region"
              value={location.stateRegion}
              max={100}
            />

            <TextField
              name="country"
              label="Country"
              value={location.country}
              max={100}
              min={2}
              required
            />

            <TextField
              name="phone"
              label="Store telephone"
              value={location.phone}
              max={32}
              type="tel"
            />

            <TextField
              name="hours"
              label="Opening hours"
              value={location.hours}
              max={160}
            />

            {location.active &&
              location.type === "store" && (
                <CheckboxField
                  name="is_public"
                  label="Show this retail store on the public website"
                  checked={location.isPublic}
                />
              )}
          </div>

          <button className="gd-primary" type="submit">
            Save location details
          </button>
        </fieldset>
      </form>
    </details>
  );
}

function NewLocation({
  disabled,
  save,
}: {
  disabled: boolean;
  save: SaveSetting;
}) {
  return (
    <details className="gs-variant">
      <summary>Add business location</summary>

      <form
        onSubmit={event => {
          event.preventDefault();

          if (
            window.confirm(
              "Create this new business location? It will be available to the authorized business workspace.",
            )
          ) {
            save(
              "location.create",
              formPayload(
                new FormData(event.currentTarget),
              ),
            );
          }
        }}
      >
        <fieldset disabled={disabled}>
          <div className="gs-form-grid">
            <TextField
              name="name"
              label="Location name"
              min={2}
              max={150}
              required
              placeholder="e.g. Lekki Store"
            />

            <label>
              Unique location code

              <input
                name="code"
                pattern="[A-Za-z0-9_-]{2,32}"
                maxLength={32}
                required
                placeholder="GR-STORE-02"
              />
            </label>

            <label>
              Location type

              <select name="type">
                <option value="store">Retail store</option>
                <option value="stockroom">Stockroom</option>
                <option value="warehouse">Warehouse</option>
              </select>
            </label>
          </div>

          <button className="gd-primary" type="submit">
            <Plus size={16} />
            Create location
          </button>
        </fieldset>
      </form>
    </details>
  );
}

/* =========================================================
   WHATSAPP CONTACT MANAGEMENT
   ========================================================= */

function WhatsAppEditor({
  contact,
  disabled,
  save,
}: {
  contact?: WhatsAppContact;
  disabled: boolean;
  save: SaveSetting;
}) {
  return (
    <details className="gs-variant">
      <summary>
        {contact
          ? `${contact.label} · ${contact.isActive ? "Active" : "Inactive"}${contact.isPrimary ? " · Primary" : ""}`
          : "Add WhatsApp contact"}
      </summary>

      <form
        onSubmit={event => {
          event.preventDefault();

          save("whatsapp.save", {
            ...formPayload(
              new FormData(event.currentTarget),
            ),

            operation: contact ? "edit" : "create",
            id: contact?.id ?? "",
          });
        }}
      >
        <fieldset disabled={disabled}>
          <div className="gs-form-grid">
            <TextField
              name="label"
              label="Contact label"
              value={contact?.label}
              min={2}
              max={80}
              required
              placeholder="Online orders"
            />

            <TextField
              name="number"
              label="International WhatsApp number"
              value={contact?.number}
              max={30}
              required
              type="tel"
              placeholder="2348012345678"
            />

            <label>
              Purpose

              <select
                name="purpose"
                defaultValue={contact?.purpose ?? "orders"}
              >
                <option value="orders">Orders</option>
                <option value="support">Support</option>
                <option value="branch">Branch</option>
              </select>
            </label>
          </div>

          <button className="gd-primary" type="submit">
            Save WhatsApp contact
          </button>
        </fieldset>
      </form>

      {contact && (
        <div className="gs-actions">
          {contact.isActive && !contact.isPrimary && (
            <button
              className="gd-secondary"
              disabled={disabled}
              onClick={() =>
                save("whatsapp.save", {
                  operation: "set_primary",
                  id: contact.id,
                })
              }
            >
              Make primary
            </button>
          )}

          <button
            className="gd-secondary"
            disabled={disabled}
            onClick={() => {
              if (
                window.confirm(
                  `${contact.isActive ? "Disable" : "Enable"} this WhatsApp contact?`,
                )
              ) {
                save("whatsapp.save", {
                  operation: contact.isActive
                    ? "disable"
                    : "enable",

                  id: contact.id,
                });
              }
            }}
          >
            {contact.isActive ? "Disable" : "Enable"}
          </button>
        </div>
      )}
    </details>
  );
}

/* =========================================================
   SOCIAL MEDIA MANAGEMENT
   ========================================================= */

const platforms = [
  "instagram",
  "facebook",
  "tiktok",
  "x",
  "youtube",
  "linkedin",
  "website",
  "other",
];

function SocialEditor({
  social,
  disabled,
  save,
}: {
  social?: SocialLink;
  disabled: boolean;
  save: SaveSetting;
}) {
  return (
    <details className="gs-variant">
      <summary>
        {social
          ? `${social.label} · ${social.is_active ? "Active" : "Inactive"}`
          : "Add social media link"}
      </summary>

      <form
        onSubmit={event => {
          event.preventDefault();

          save("social.save", {
            ...formPayload(
              new FormData(event.currentTarget),
            ),
            operation: social ? "edit" : "create",
            id: social?.id ?? "",
          });
        }}
      >
        <fieldset disabled={disabled}>
          <div className="gs-form-grid">
            <label>
              Platform

              <select
                name="platform"
                defaultValue={social?.platform ?? "instagram"}
              >
                {platforms.map(platform => (
                  <option
                    key={platform}
                    value={platform}
                  >
                    {platform}
                  </option>
                ))}
              </select>
            </label>

            <TextField
              name="label"
              label="Display label"
              value={social?.label}
              min={2}
              max={80}
              required
            />

            <TextField
              name="url"
              label="HTTPS link"
              value={social?.url}
              max={500}
              type="url"
              required
            />
          </div>

          <button className="gd-primary" type="submit">
            Save social link
          </button>
        </fieldset>
      </form>

      {social && (
        <div className="gs-actions">
          <button
            className="gd-secondary"
            disabled={disabled}
            onClick={() =>
              save("social.save", {
                operation: social.is_active
                  ? "disable"
                  : "enable",

                id: social.id,
              })
            }
          >
            {social.is_active ? "Disable" : "Enable"}
          </button>

          <button
            className="gd-secondary"
            disabled={disabled}
            onClick={() => {
              if (
                window.confirm(
                  `Remove ${social.label} from the business social links?`,
                )
              ) {
                save("social.save", {
                  operation: "delete",
                  id: social.id,
                });
              }
            }}
          >
            Remove link
          </button>
        </div>
      )}
    </details>
  );
}

/* =========================================================
   NATIVE BUSINESS SETTINGS WORKSPACE
   ========================================================= */

function SettingsManagement({
  api,
  staff,
}: Props) {
  const [tab, setTab] = useState<
    "business" |
    "payments" |
    "locations" |
    "contacts"
  >("business");

  const [revision, setRevision] =
    useState(0);

  const loader = useCallback(
    () => loadBusinessSettings(api, staff),
    [api, staff],
  );

  const resource = useResource(loader);
  const action = useAdminAction();

  const data = resource.data;

  const disabled =
    action.blocked ||
    resource.loading ||
    Boolean(resource.error);

  const save: SaveSetting = (
    operation,
    payload,
  ) => {
    if (disabled) return;

    void action.execute(
      () =>
        saveAdminSetting(
          api,
          staff,
          operation,
          payload,
        ),

      () =>
        setRevision(value => value + 1),

      "Business settings saved.",
      resource.refresh,
    );
  };

  const tabs = [
    { id: "business", label: "Business & storefront" },
    { id: "payments", label: "Receiving account" },
    { id: "locations", label: "Locations" },
    { id: "contacts", label: "WhatsApp & social media" },
  ] as const;

  return (
    <section className="gs-workspace">
      <header className="gs-heading">
        <div>
          <span className="gs-kicker">
            OWNER CONFIGURATION
          </span>

          <h2>Business settings</h2>

          <p>
            Manage shared business information, payment
            details, locations and customer communication.
          </p>
        </div>

        <button
          className="gd-secondary"
          disabled={action.busy || resource.loading}
          onClick={resource.refresh}
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </header>

      <ActionFeedback
        action={action}
        ready={
          Boolean(data) &&
          !resource.loading &&
          !resource.error
        }
        refresh={resource.refresh}
      />

      <Feedback
        loading={resource.loading}
        error={resource.error}
        refresh={resource.refresh}
      />

      {data && (
        <>
          <div className="gs-actions">
            {tabs.map(item => (
              <button
                key={item.id}
                aria-pressed={tab === item.id}
                className={
                  tab === item.id
                    ? "gd-primary"
                    : "gd-secondary"
                }
                disabled={action.busy}
                onClick={() => {
                  if (
                    tab !== item.id &&
                    window.confirm(
                      "Switch settings sections? Unsaved form changes will be discarded.",
                    )
                  ) {
                    setTab(item.id);
                  }
                }}
              >
                {item.label}
              </button>
            ))}
          </div>

          {tab === "business" && (
            <>
              <ProfileSettings
                key={`profile:${data.profile.updated_at}`}
                profile={data.profile}
                disabled={disabled}
                save={save}
              />

              <StorefrontSettings
                key={`storefront:${data.profile.updated_at}`}
                profile={data.profile}
                disabled={disabled}
                save={save}
              />
            </>
          )}

          {tab === "payments" && (
            <PaymentSettings
              key={`bank:${data.profile.updated_at}`}
              profile={data.profile}
              disabled={disabled}
              save={save}
            />
          )}

          {tab === "locations" && (
            <section
              className="gs-panel"
              key={`locations:${revision}`}
            >
              <h3>
                <MapPin size={19} />
                Business locations
              </h3>

              {data.locations.map(location => (
                <LocationSettings
                  key={location.id}
                  location={location}
                  disabled={disabled}
                  save={save}
                />
              ))}

              <NewLocation
                disabled={disabled}
                save={save}
              />
            </section>
          )}

          {tab === "contacts" && (
            <>
              <section
                className="gs-panel"
                key={`whatsapp:${revision}`}
              >
                <h3>WhatsApp communication</h3>

                {data.contacts.map(contact => (
                  <WhatsAppEditor
                    key={contact.id}
                    contact={contact}
                    disabled={disabled}
                    save={save}
                  />
                ))}

                <WhatsAppEditor
                  disabled={disabled}
                  save={save}
                />
              </section>

              <section
                className="gs-panel"
                key={`social:${revision}`}
              >
                <h3>Social media links</h3>

                {data.socials.map(social => (
                  <SocialEditor
                    key={social.id}
                    social={social}
                    disabled={disabled}
                    save={save}
                  />
                ))}

                <SocialEditor
                  disabled={disabled}
                  save={save}
                />
              </section>
            </>
          )}

          <p className="gs-muted">
            Changes are saved to the shared Golden Rose
            business database. The website and desktop
            use the same underlying configuration.
          </p>
        </>
      )}
    </section>
  );
}

export function DesktopSettings(props: Props) {
  return props.staff.role === "owner"
    ? <SettingsManagement {...props} />
    : <OwnerOnly />;
}

/* =========================================================
   NATIVE AUDIT HISTORY
   ========================================================= */

function initialAuditFilters(): AuditFilters {
  const today = lagosDate();

  return {
    module: "",
    actor: "",
    from: shiftReportDate(today, -89),
    to: today,
    offset: 0,
  };
}

function AuditManagement({
  api,
  staff,
}: Props) {
  const [filters, setFilters] =
    useState<AuditFilters>(initialAuditFilters);

  const [draft, setDraft] =
    useState<AuditFilters>(initialAuditFilters);

  const [error, setError] = useState("");

  const loader = useCallback(
    () =>
      loadAuditHistory(
        api,
        staff,
        filters,
      ),
    [api, staff, filters],
  );

  const resource = useResource(loader);

  const data = resource.data;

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

    setFilters({
      ...draft,
      offset: 0,
    });
  }

  return (
    <section className="gs-workspace">
      <header className="gs-heading">
        <div>
          <span className="gs-kicker">
            BUSINESS ACCOUNTABILITY
          </span>

          <h2>Audit logs</h2>

          <p>
            Review recorded administrative and business
            activity, including employee actions and
            changes to protected records.
          </p>
        </div>

        <button
          className="gd-secondary"
          disabled={resource.loading}
          onClick={resource.refresh}
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </header>

      <section className="gs-panel">
        <h3>
          <Activity size={18} />
          Audit filters
        </h3>

        <form onSubmit={apply}>
          <div className="gs-form-grid">
            <label>
              Business module

              <select
                value={draft.module}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    module: event.target.value,
                  }))
                }
              >
                {Object.entries(auditModules).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ),
                )}
              </select>
            </label>

            <label>
              Performed by

              <select
                value={draft.actor}
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    actor: event.target.value,
                  }))
                }
              >
                <option value="">All staff actors</option>

                {data?.actors.map(actor => (
                  <option
                    key={actor.id}
                    value={actor.id}
                  >
                    {actor.name} · {actor.role}
                  </option>
                ))}
              </select>
            </label>

            <label>
              From

              <input
                type="date"
                value={draft.from}
                max={draft.to}
                required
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
                value={draft.to}
                min={draft.from}
                required
                onChange={event =>
                  setDraft(current => ({
                    ...current,
                    to: event.target.value,
                  }))
                }
              />
            </label>
          </div>

          <Notice error>{error}</Notice>

          <div className="gs-actions">
            <button
              type="submit"
              className="gd-primary"
            >
              Apply filters
            </button>

            <button
              type="button"
              className="gd-secondary"
              onClick={() => {
                const initial = initialAuditFilters();

                setFilters(initial);
                setDraft(initial);
                setError("");
              }}
            >
              Reset filters
            </button>
          </div>
        </form>
      </section>

      <Feedback
        loading={resource.loading}
        error={resource.error}
        refresh={resource.refresh}
      />

      {data && (
        <>
          <div className="gs-metric-grid">
            <Metric
              label="Matching audit events"
              value={data.total}
            />

            <Metric
              label="Events on this page"
              value={data.events.length}
            />

            <Metric
              label="Recorded staff actors"
              value={data.actors.length}
            />
          </div>

          <section className="gs-panel">
            <div className="gs-section-heading">
              <h3>Recorded business activity</h3>

              <span className="gs-muted">
                {data.from} to {data.to}
                {" · "}
                Africa/Lagos
              </span>
            </div>

            <div className="gs-table-scroll">
              <table className="gs-table">
                <thead>
                  <tr>
                    <th>Date & time</th>
                    <th>Module</th>
                    <th>Action</th>
                    <th>Performed by</th>
                    <th>Subject / reference</th>
                  </tr>
                </thead>

                <tbody>
                  {data.events.map(event => (
                    <tr key={event.id}>
                      <td>{dateLabel(event.occurredAt)}</td>

                      <td>
                        {
                          auditModules[
                            event.module as keyof typeof auditModules
                          ] ?? event.module
                        }
                      </td>

                      <td>
                        {event.action
                          .replaceAll("_", " ")
                          .replaceAll(".", " · ")}
                      </td>

                      <td>
                        {data.actors.find(
                          actor => actor.id === event.actorId,
                        )?.name ??
                          event.actorId ??
                          "System / unknown"}
                      </td>

                      <td>
                        <span
                          title={event.subject ?? ""}
                          style={{
                            overflowWrap: "anywhere",
                          }}
                        >
                          {event.subject ?? "—"}
                        </span>
                      </td>
                    </tr>
                  ))}

                  {!data.events.length && (
                    <tr>
                      <td colSpan={5}>
                        No recorded events match these filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <nav
              className="gs-pagination"
              aria-label="Audit history pages"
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
                    offset: Math.max(
                      0,
                      current.offset - 50,
                    ),
                  }))
                }
              >
                <ArrowLeft size={15} />
                Previous
              </button>

              <span>
                Page {Math.floor(data.offset / 50) + 1}
              </span>

              <button
                className="gd-secondary"
                disabled={
                  resource.loading ||
                  data.offset + 50 >= data.total ||
                  data.offset + 50 > 5000
                }
                onClick={() =>
                  setFilters(current => ({
                    ...current,
                    offset: current.offset + 50,
                  }))
                }
              >
                Next
                <ArrowRight size={15} />
              </button>
            </nav>
          </section>
        </>
      )}

      <Notice>
        Audit records are read-only in this application.
        The current audit service covers owner access,
        staff management, purchasing, expenses, billing,
        CRM and import activity. It does not yet provide
        a unified history of every POS, settings, permission
        and wholesale operation.
      </Notice>
    </section>
  );
}

export function DesktopAudit(props: Props) {
  return props.staff.role === "owner"
    ? <AuditManagement {...props} />
    : <OwnerOnly />;
}