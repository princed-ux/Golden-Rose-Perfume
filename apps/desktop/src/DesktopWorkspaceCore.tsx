import {
  useCallback,
  useEffect,
  useState,
} from "react";

import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Boxes,
  ChartNoAxesCombined,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FileText,
  LayoutDashboard,
  LogOut,
  Package,
  PanelLeft,
  ReceiptText,
  RefreshCw,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Truck,
  UsersRound,
  Wallet,
  Warehouse,
  type LucideIcon,
} from "lucide-react";

import type {
  DesktopApi,
  StaffIdentity,
} from "./api";

import {
  ROLE_MODULES,
  WORKSPACE_MODULES,
  money,
  type WorkspaceModuleId,
} from "./domain";

import {
  delegatedNavigation,
  type DelegatedModuleId,
} from "../../../src/domain/workspace-delegation";

import { Register } from "./Register";
import { AmaraLivePanel } from "./AmaraLivePanel";
import { registerStorage } from "./storage";

import {
  DesktopProducts,
  DesktopInventory,
} from "./StockWorkspace";

import { DesktopSales } from "./SalesWorkspaceCore";
import { DesktopWholesale } from "./WholesaleWorkspaceCore";
import { DesktopBilling } from "./BillingWorkspace";

import {
  DesktopPurchasing,
  DesktopSuppliers,
} from "./PurchasingWorkspace";

import { DesktopCustomers } from "./CustomerWorkspace";

import {
  DesktopExpenses,
  DesktopReports,
} from "./FinanceWorkspace";

import {
  DesktopStaff,
  DesktopPermissions,
  DesktopSettings,
  DesktopAudit,
} from "./AdminWorkspace";

import "./desktop-workspace.css";

/* =========================================================
   GOLDEN ROSE PERFUME
   COMPLETE NATIVE DESKTOP BUSINESS WORKSPACE
   ========================================================= */

type ModuleId =
  | WorkspaceModuleId
  | DelegatedModuleId;

type ModuleDefinition = {
  id: ModuleId;
  label: string;
  description: string;
  section: string;
};

interface WorkspaceProps {
  api: DesktopApi;
  staff: StaffIdentity;
  logout: () => Promise<void>;
  error: string;
}

interface ModuleProps {
  api: DesktopApi;
  staff: StaffIdentity;
}

/* =========================================================
   BUSINESS MODULE DIRECTORY
   ========================================================= */

const modules: readonly ModuleDefinition[] = [
  ...WORKSPACE_MODULES,

  {
    id: "wholesale",
    label: "Wholesale Sales",
    description:
      "Bulk orders, carton sales and customer payments.",
    section: "operations",
  },

  {
    id: "dispatch",
    label: "Dispatch Management",
    description:
      "Goods handover and corresponding inventory movements.",
    section: "operations",
  },

  {
    id: "permissions",
    label: "Staff Permissions",
    description:
      "Manage individual employee responsibilities.",
    section: "administration",
  },
];

const orderedIds: readonly ModuleId[] = [
  "overview",
  "pos",
  "orders",
  "wholesale",
  "dispatch",
  "invoices",
  "expenses",
  "products",
  "inventory",
  "purchases",
  "suppliers",
  "customers",
  "reports",
  "assistant",
  "staff",
  "permissions",
  "settings",
  "audit",
];

const icons: Record<ModuleId, LucideIcon> = {
  overview: LayoutDashboard,
  pos: ShoppingBag,
  orders: ReceiptText,
  wholesale: Boxes,
  dispatch: Truck,
  invoices: FileText,
  expenses: Wallet,
  products: Package,
  inventory: Warehouse,
  purchases: ClipboardList,
  suppliers: Truck,
  customers: UsersRound,
  reports: ChartNoAxesCombined,
  assistant: Sparkles,
  staff: UsersRound,
  permissions: ShieldCheck,
  settings: Settings,
  audit: ClipboardList,
};

const roleNames: Record<
  StaffIdentity["role"],
  string
> = {
  owner: "Owner",
  manager: "Manager",
  cashier: "Cashier",
  inventory_staff: "Inventory Staff",
  sales_staff: "Sales Staff",
  accountant: "Accountant",
};

const sectionNames: Record<string, string> = {
  general: "Workspace",
  operations: "Business operations",
  catalog: "Stock & catalogue",
  customers: "Customers",
  insights: "Business insights",
  administration: "Administration",
};

const homeModules: Record<
  StaffIdentity["role"],
  ModuleId
> = {
  owner: "overview",
  manager: "overview",
  cashier: "pos",
  inventory_staff: "inventory",
  sales_staff: "orders",
  accountant: "invoices",
};

const ownerOnlyModules =
  new Set<ModuleId>([
    "staff",
    "permissions",
    "settings",
    "audit",
    "assistant",
  ]);

/* =========================================================
   RESPONSE VALIDATION
   ========================================================= */

function object(
  value: unknown,
): Record<string, unknown> | null {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  )
    ? value as Record<string, unknown>
    : null;
}

function count(value: unknown): number | null {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
  )
    ? value
    : null;
}

function quantity(value: number | null) {
  return value === null
    ? "—"
    : value.toLocaleString("en-NG");
}

function currency(value: number | null) {
  return value === null
    ? "—"
    : money(value);
}

function lagosToday() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const piece = (type: string) =>
    parts.find(part => part.type === type)?.value ?? "";

  return [
    piece("year"),
    piece("month"),
    piece("day"),
  ].join("-");
}

function shiftDate(value: string, days: number) {
  const date = new Date(`${value}T00:00:00.000Z`);

  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString().slice(0, 10);
}

/* =========================================================
   INDIVIDUAL EMPLOYEE PERMISSIONS
   ========================================================= */

function validPermissionResponse(
  value: unknown,
  staff: StaffIdentity,
): boolean {
  const result = object(value);

  return Boolean(
    result &&
    result.ok === true &&
    result.userId === staff.id &&
    result.role === staff.role &&
    typeof result.wholesaleAllowed === "boolean" &&
    typeof result.dispatchAllowed === "boolean" &&
    typeof result.invoiceAllowed === "boolean",
  );
}

function resolveModules(
  staff: StaffIdentity,
  response: unknown,
): ModuleId[] {
  if (staff.role === "owner") {
    return [...orderedIds];
  }

  const allowed = new Set<ModuleId>(
    ROLE_MODULES[staff.role] ?? [],
  );

  /*
   * Invoice access must respect an explicitly revoked
   * permission. Do not re-add it from role defaults.
   */

  allowed.delete("invoices");

  if (validPermissionResponse(response, staff)) {
    for (const id of delegatedNavigation(
      {
        userId: staff.id,
        role: staff.role,
      },
      response,
    )) {
      allowed.add(id);
    }
  }

  for (const id of ownerOnlyModules) {
    allowed.delete(id);
  }

  return orderedIds.filter(
    id => allowed.has(id),
  );
}

type PermissionStatus =
  | "loading"
  | "ready"
  | "unavailable"
  | "denied";

function useWorkspacePermissions(
  api: DesktopApi,
  staff: StaffIdentity,
) {
  const [response, setResponse] =
    useState<unknown>(null);

  const [status, setStatus] =
    useState<PermissionStatus>("loading");

  const [revision, setRevision] =
    useState(0);

  const { id, role } = staff;

  useEffect(() => {
    let disposed = false;
    let sequence = 0;

    async function refresh() {
      const run = ++sequence;

      try {
        const identity = await api.verify();

        if (
          identity.kind !== "staff" ||
          identity.staff.id !== id ||
          identity.staff.role !== role
        ) {
          if (!disposed && run === sequence) {
            setResponse(null);
            setStatus("denied");
          }

          return;
        }

        const result = await api.auth
          .rpc("gr_staff_permissions", {
            p_action: "own_v2",
            p_payload: {},
          })
          .abortSignal(AbortSignal.timeout(20000));

        if (disposed || run !== sequence) return;

        if (
          result.error ||
          !validPermissionResponse(
            result.data,
            identity.staff,
          )
        ) {
          setResponse(null);
          setStatus("unavailable");
          return;
        }

        setResponse(result.data);
        setStatus("ready");

      } catch (issue) {
        if (disposed || run !== sequence) return;

        const failure = object(issue);

        setResponse(null);

        setStatus(
          failure?.status === 401 ||
          failure?.status === 403
            ? "denied"
            : "unavailable",
        );
      }
    }

    void refresh();

    const interval = window.setInterval(
      () => void refresh(),
      60000,
    );

    const onFocus = () => void refresh();

    window.addEventListener(
      "focus",
      onFocus,
    );

    return () => {
      disposed = true;

      window.clearInterval(interval);

      window.removeEventListener(
        "focus",
        onFocus,
      );
    };
  }, [api, id, role, revision]);

  return {
    allowed:
      status === "denied"
        ? []
        : resolveModules(staff, response),

    status,

    refresh: () =>
      setRevision(value => value + 1),
  };
}

/* =========================================================
   EXECUTIVE DATA CONTRACTS
   ========================================================= */

interface InventorySnapshot {
  activeProducts: number;
  activeVariants: number;
  availableUnits: number;
  lowRecordedRows: number;
  activeStores: number;
}

interface FinanceSnapshot {
  transactions: number;
  totalMinor: number;
  outstandingMinor: number;
}

interface OverviewSnapshot {
  inventory: InventorySnapshot | null;
  today: FinanceSnapshot | null;
  month: FinanceSnapshot | null;
  updatedAt: string;
}

function parseInventory(
  value: unknown,
): InventorySnapshot | null {
  const data = object(value);

  if (!data) return null;

  const activeProducts =
    count(data.activeProducts);

  const activeVariants =
    count(data.activeVariants);

  const availableUnits =
    count(data.availableUnits);

  const lowRecordedRows =
    count(data.lowRecordedRows);

  const activeStores =
    count(data.activeStores);

  if (
    activeProducts === null ||
    activeVariants === null ||
    availableUnits === null ||
    lowRecordedRows === null ||
    activeStores === null
  ) {
    return null;
  }

  return {
    activeProducts,
    activeVariants,
    availableUnits,
    lowRecordedRows,
    activeStores,
  };
}

function parseFinance(
  value: unknown,
): FinanceSnapshot | null {
  const data = object(value);

  const sales = object(data?.sales);
  const invoices = object(data?.invoices);

  const transactions =
    count(sales?.transactions);

  const totalMinor =
    count(sales?.totalMinor);

  const outstandingMinor =
    count(invoices?.outstandingMinor);

  if (
    transactions === null ||
    totalMinor === null ||
    outstandingMinor === null
  ) {
    return null;
  }

  return {
    transactions,
    totalMinor,
    outstandingMinor,
  };
}

/* =========================================================
   AUTHENTICATED EXECUTIVE DATA LOADING
   ========================================================= */

async function inventorySnapshot(
  api: DesktopApi,
) {
  try {
    const { data, error } = await api.auth
      .rpc("gr_workspace_inventory_summary")
      .abortSignal(AbortSignal.timeout(20000));

    return error
      ? null
      : parseInventory(data);

  } catch {
    return null;
  }
}

async function financialSnapshot(
  api: DesktopApi,
  from: string,
  to: string,
) {
  try {
    const { data, error } = await api.auth
      .rpc("gr_financial_overview", {
        p_from: from,
        p_to: to,
        p_location_id: null,
      })
      .abortSignal(AbortSignal.timeout(20000));

    return error
      ? null
      : parseFinance(data);

  } catch {
    return null;
  }
}

function useOverview(
  api: DesktopApi,
  staff: StaffIdentity,
) {
  const [snapshot, setSnapshot] =
    useState<OverviewSnapshot | null>(null);

  const [refreshKey, setRefreshKey] =
    useState(0);

  const [loading, setLoading] =
    useState(true);

  const { id, role } = staff;

  const refresh = useCallback(() => {
    setLoading(true);

    setRefreshKey(value => value + 1);
  }, []);

  useEffect(() => {
    let disposed = false;

    async function load() {
      const today = lagosToday();

      try {
        const access = await api.verify();

        if (
          access.kind !== "staff" ||
          access.staff.id !== id ||
          access.staff.role !== role ||
          !["owner", "manager"].includes(role)
        ) {
          throw new Error(
            "Overview access unavailable.",
          );
        }

        const [inventory, daily, monthly] =
          await Promise.all([
            inventorySnapshot(api),

            role === "owner"
              ? financialSnapshot(
                  api,
                  today,
                  today,
                )
              : Promise.resolve(null),

            role === "owner"
              ? financialSnapshot(
                  api,
                  shiftDate(today, -29),
                  today,
                )
              : Promise.resolve(null),
          ]);

        if (!disposed) {
          setSnapshot({
            inventory,
            today: daily,
            month: monthly,
            updatedAt: new Date().toISOString(),
          });
        }

      } catch {
        if (!disposed) {
          setSnapshot(null);
        }

      } finally {
        if (!disposed) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      disposed = true;
    };
  }, [api, id, role, refreshKey]);

  return {
    snapshot,
    loading,
    refresh,
  };
}

/* =========================================================
   EXECUTIVE METRIC CARD
   ========================================================= */

function Metric({
  label,
  value,
  detail,
  Icon,
  unavailable = false,
}: {
  label: string;
  value: string;
  detail: string;
  Icon: LucideIcon;
  unavailable?: boolean;
}) {
  return (
    <article className="gd-metric">
      <div className="gd-metric-heading">
        <span>{label}</span>

        <Icon
          size={18}
          strokeWidth={1.65}
        />
      </div>

      <strong className="gd-metric-value">
        {value}
      </strong>

      <small
        className={
          unavailable
            ? "gd-muted gd-warning"
            : "gd-muted"
        }
      >
        {detail}
      </small>
    </article>
  );
}

/* =========================================================
   OWNER AND MANAGEMENT OVERVIEW
   ========================================================= */

function Overview({
  api,
  staff,
  allowed,
  navigate,
}: ModuleProps & {
  allowed: readonly ModuleId[];
  navigate: (id: ModuleId) => void;
}) {
  const {
    snapshot,
    loading,
    refresh,
  } = useOverview(api, staff);

  const inventory = snapshot?.inventory;
  const today = snapshot?.today;
  const month = snapshot?.month;

  const quickActions: readonly ModuleId[] = [
    "pos",
    "orders",
    "products",
    "inventory",
    "wholesale",
    "dispatch",
    "invoices",
    "purchases",
    "suppliers",
    "customers",
    "expenses",
    "reports",
    "staff",
    "permissions",
    "settings",
    "audit",
  ];

  return (
    <div className="gd-overview">
      <section className="gd-overview-intro">
        <div>
          <p className="gd-kicker">
            BUSINESS OVERVIEW
          </p>

          <h2>
            Welcome, {staff.name.split(" ")[0] || "there"}.
          </h2>

          <p className="gd-muted">
            Manage your store, stock and daily operations.
          </p>
        </div>

        <div className="gd-inline-actions">
          <button
            className="gd-secondary"
            onClick={refresh}
            disabled={loading}
          >
            <RefreshCw
              size={15}
              className={
                loading
                  ? "gd-spinning"
                  : ""
              }
            />

            {loading ? "Refreshing…" : "Refresh"}
          </button>

          {allowed.includes("pos") && (
            <button
              className="gd-primary"
              onClick={() => navigate("pos")}
            >
              <ShoppingBag size={17} />
              Open register
              <ArrowRight size={15} />
            </button>
          )}
        </div>
      </section>

      {/* OWNER FINANCIAL INFORMATION */}

      {staff.role === "owner" && (
        <section
          className="gd-section"
          aria-label="Executive financial summary"
        >
          <div className="gd-section-heading">
            <h3>Financial performance</h3>

            <span className="gd-muted">
              Africa/Lagos
            </span>
          </div>

          <div className="gd-metric-grid">
            <Metric
              label="POS revenue today"
              value={
                currency(today?.totalMinor ?? null)
              }
              detail={
                today
                  ? `${quantity(today.transactions)} completed sales`
                  : loading
                    ? "Retrieving sales"
                    : "Sales data unavailable"
              }
              Icon={Wallet}
              unavailable={!today && !loading}
            />

            <Metric
              label="POS revenue · 30 days"
              value={
                currency(month?.totalMinor ?? null)
              }
              detail={
                month
                  ? `${quantity(month.transactions)} completed sales`
                  : loading
                    ? "Retrieving sales"
                    : "Sales data unavailable"
              }
              Icon={ChartNoAxesCombined}
              unavailable={!month && !loading}
            />

            <Metric
              label="Invoice outstanding"
              value={
                currency(
                  month?.outstandingMinor ?? null,
                )
              }
              detail={
                month
                  ? "Reported outstanding · 30-day period"
                  : loading
                    ? "Retrieving invoices"
                    : "Invoice data unavailable"
              }
              Icon={FileText}
              unavailable={!month && !loading}
            />
          </div>

          <p className="gd-section-note">
            POS revenue excludes unconfirmed WhatsApp
            enquiries. Wholesale performance and financial
            evidence are available in Reports & Analytics.
            Profit is not estimated here.
          </p>

          {allowed.includes("reports") && (
            <button
              className="gd-secondary"
              onClick={() => navigate("reports")}
            >
              <ChartNoAxesCombined size={16} />

              View financial reports

              <ArrowRight size={15} />
            </button>
          )}
        </section>
      )}

      {/* LIVE STOCK INFORMATION */}

      <section
        className="gd-section"
        aria-label="Inventory summary"
      >
        <div className="gd-section-heading">
          <h3>Inventory & operations</h3>

          <span className="gd-muted">
            Recorded stock
          </span>
        </div>

        <div className="gd-metric-grid">
          <Metric
            label="Active products"
            value={
              quantity(
                inventory?.activeProducts ?? null,
              )
            }
            detail={
              inventory
                ? `${quantity(inventory.activeVariants)} active variants`
                : "Catalogue summary"
            }
            Icon={Package}
            unavailable={!inventory && !loading}
          />

          <Metric
            label="Available stock"
            value={
              quantity(
                inventory?.availableUnits ?? null,
              )
            }
            detail="Recorded available units"
            Icon={Boxes}
            unavailable={!inventory && !loading}
          />

          <Metric
            label="Low stock records"
            value={
              quantity(
                inventory?.lowRecordedRows ?? null,
              )
            }
            detail="Recorded balances requiring attention"
            Icon={Warehouse}
            unavailable={!inventory && !loading}
          />

          <Metric
            label="Active stores"
            value={
              quantity(
                inventory?.activeStores ?? null,
              )
            }
            detail="Authorized business locations"
            Icon={ShoppingBag}
            unavailable={!inventory && !loading}
          />
        </div>
      </section>

      {/* QUICK OPERATIONS */}

      <section className="gd-section">
        <div className="gd-section-heading">
          <h3>Quick operations</h3>
        </div>

        <div className="gd-quick-grid">
          {quickActions
            .filter(id => allowed.includes(id))
            .map(id => {
              const item = modules.find(
                entry => entry.id === id,
              );

              if (!item) return null;

              const Icon = icons[id];

              return (
                <button
                  key={id}
                  className="gd-quick-action"
                  onClick={() => navigate(id)}
                >
                  <span className="gd-quick-icon">
                    <Icon
                      size={20}
                      strokeWidth={1.65}
                    />
                  </span>

                  <span className="gd-quick-label">
                    <strong>{item.label}</strong>
                    <small>{item.description}</small>
                  </span>

                  <ChevronRight size={15} />
                </button>
              );
            })}
        </div>
      </section>

      <p className="gd-data-status" role="status">
        {loading
          ? "Retrieving business information…"
          : snapshot
            ? `Last checked at ${new Date(
                snapshot.updatedAt,
              ).toLocaleTimeString("en-NG", {
                timeZone: "Africa/Lagos",
                hour: "2-digit",
                minute: "2-digit",
              })} WAT`
            : "Business information could not be retrieved."}
      </p>
    </div>
  );
}

/* =========================================================
   AMARA — BUSINESS OPERATIONS HELP
   ========================================================= */

const helpTopics: readonly {
  module: ModuleId;
  question: string;
  answer: string;
}[] = [
  {
    module: "pos",
    question: "How do I process a sale?",
    answer:
      "Open the register, select your store and scan or search for a product. Review quantities, discounts and the payment total before confirming the transaction.",
  },
  {
    module: "products",
    question: "How do I add a fragrance?",
    answer:
      "Open Products, select Add product and complete the product and selling variant details. Save the draft and review it before publishing to the online shop.",
  },
  {
    module: "inventory",
    question: "How do I check available stock?",
    answer:
      "Open Inventory to review recorded stock balances. Stock receiving, adjustments and completed sales update the shared business database.",
  },
  {
    module: "orders",
    question: "How do I retrieve a receipt?",
    answer:
      "Open Sales & Orders, search by receipt number or customer, and select Receipt to retrieve the original transaction and print it again.",
  },
  {
    module: "orders",
    question: "Where are online customer requests?",
    answer:
      "Open Sales & Orders and select WhatsApp enquiries. Review the customer's request before updating its status. Enquiries are not completed sales.",
  },
  {
    module: "wholesale",
    question: "How do I record a bulk order?",
    answer:
      "Open Wholesale Sales, select the business customer and applicable selling units. Review the quantities, agreed prices and payment before saving.",
  },
  {
    module: "dispatch",
    question: "How do I dispatch an order?",
    answer:
      "Open Dispatch Management and verify the order before confirming goods handover. Dispatch confirmation applies the corresponding stock deductions.",
  },
  {
    module: "invoices",
    question: "How do I prepare an invoice?",
    answer:
      "Open Invoices and create a new document. Select an existing customer or enter the recipient manually, add products and save the draft. Once verified, issue the invoice.",
  },
  {
    module: "invoices",
    question: "How do I convert a quotation?",
    answer:
      "Open the saved quotation, record customer acceptance and create the corresponding invoice. Review the resulting draft before issuing it.",
  },
  {
    module: "invoices",
    question: "How do I record an invoice payment?",
    answer:
      "Open an issued invoice. Allocate an existing completed POS receipt or submit offline payment evidence. Offline evidence must be reviewed by a different authorized employee.",
  },
  {
    module: "purchases",
    question: "How do I order stock from a supplier?",
    answer:
      "Open Purchasing, select New purchase and add products, packaging quantities and individual bottle costs. Select the supplier and destination, then save the purchase order for approval.",
  },
  {
    module: "purchases",
    question: "How do I receive a supplier delivery?",
    answer:
      "Open an approved purchase order and enter only the quantity physically received. For cartons or packs, enter the saved package units. The system converts them into individual bottles.",
  },
  {
    module: "purchases",
    question: "How do I configure cartons and packs?",
    answer:
      "Open Purchasing and select Packaging & units. Search for the exact SKU, enter a package name and the number of bottles it contains. Owners and authorized managers can save or deactivate package definitions.",
  },
  {
    module: "suppliers",
    question: "How do I manage my suppliers?",
    answer:
      "Open Suppliers to find existing distributors and contact information. Owners and managers can add, edit, deactivate or reactivate supplier records.",
  },
  {
    module: "customers",
    question: "How do I register a customer?",
    answer:
      "Open Customer CRM, select Add customer and provide the name, retail location and at least one valid contact method. This creates an internal customer record, not a website login.",
  },
  {
    module: "customers",
    question: "How do I review customer history?",
    answer:
      "Find the customer in Customer CRM and open the profile. View linked billing history to inspect documents associated with the customer's ID. Invoice permission is required.",
  },
  {
    module: "expenses",
    question: "How do I record an expense?",
    answer:
      "Open Expenses, select New expense, and provide the location, category, amount and date. Save the record for approval. Recording it does not transfer money.",
  },
  {
    module: "expenses",
    question: "How are expenses approved and paid?",
    answer:
      "An authorized owner or manager approves the pending expense. An owner or accountant can then record the actual payment reference after payment is made.",
  },
  {
    module: "reports",
    question: "How do I view business reports?",
    answer:
      "Open Reports & Analytics and select the required dates and location. The workspace displays the operational information authorized for your role.",
  },
  {
    module: "reports",
    question: "Why is accounting profit unavailable?",
    answer:
      "POS receipts, wholesale payments, expenses and purchase commitments are separate financial measures. Verified acquisition costs and refund reconciliation are needed before calculating accounting profit.",
  },
  {
    module: "staff",
    question: "How do I add a new employee?",
    answer:
      "Open Staff Management, select Add employee and enter the work email, full name, role and store assignment. Create a private invitation or use direct employee account provisioning when the server configuration permits it.",
  },
  {
    module: "staff",
    question: "How do I suspend an employee?",
    answer:
      "Find the employee in Staff Management and select Suspend. Suspension restricts staff access without deleting historical business records. Use Restore when the employee is authorized to return.",
  },
  {
    module: "staff",
    question: "How do I replace a staff password?",
    answer:
      "Select Replace password for the employee. Enter matching temporary passwords and share the new credential privately. The employee must complete password enrollment before returning to the workspace.",
  },
  {
    module: "permissions",
    question: "How do I give a cashier wholesale access?",
    answer:
      "Open Staff Permissions, select the specific cashier by their name or work email, enable Wholesale Sales and save. Other cashiers retain their existing access.",
  },
  {
    module: "permissions",
    question: "How do I remove invoice access?",
    answer:
      "Select the employee in Staff Permissions and turn off Invoices & Quotations. Save the change. Individual revocation takes precedence over the default invoice permission.",
  },
  {
    module: "settings",
    question: "How do I configure the receiving account?",
    answer:
      "Open Business Settings and select Receiving account. Enter the bank name, account holder and ten-digit account number. Verify the details before saving.",
  },
  {
    module: "settings",
    question: "How do I change the WhatsApp checkout contact?",
    answer:
      "Open Business Settings and select WhatsApp & social media. Add or edit the appropriate order contact, enable it and set it as the primary contact when needed.",
  },
  {
    module: "settings",
    question: "How do I add a new retail store?",
    answer:
      "Open Business Settings, select Locations and create a new business location with a unique code. Complete its address and public visibility settings before publishing it.",
  },
  {
    module: "audit",
    question: "How do I review employee activity?",
    answer:
      "Open Audit Logs and select the required date range, business module or staff actor. Audit records are read-only and cannot be edited or deleted through the workspace.",
  },
];

function DesktopAssistant({
  allowed,
  navigate,
}: {
  allowed: readonly ModuleId[];
  navigate: (id: ModuleId) => void;
}) {
  const [search, setSearch] =
    useState("");

  const query =
    search.trim().toLowerCase();

  const visible = helpTopics.filter(topic =>
    allowed.includes(topic.module) &&
    (
      topic.question.toLowerCase().includes(query) ||
      topic.answer.toLowerCase().includes(query)
    ),
  );

  return (
    <section className="gd-section gd-assistant">
      <div className="gd-overview-intro">
        <div>
          <p className="gd-kicker">
            GOLDEN ROSE ASSISTANT
          </p>

          <h2>How can I help?</h2>

          <p className="gd-muted">
            Guidance for your authorized business operations.
          </p>
        </div>

        <Sparkles size={32} />
      </div>

      <div className="gs-search">
        <input
          aria-label="Search Amara guidance"
          placeholder="Search for help with your workspace"
          value={search}
          onChange={event =>
            setSearch(event.target.value)
          }
        />
      </div>

      {visible.map(topic => (
        <article
          key={`${topic.module}:${topic.question}`}
          className="gd-help-topic"
        >
          <h3>{topic.question}</h3>
          <p>{topic.answer}</p>

          <button
            className="gd-secondary"
            onClick={() => navigate(topic.module)}
          >
            Open module
            <ArrowRight size={15} />
          </button>
        </article>
      ))}

      {!visible.length && (
        <p className="gd-muted">
          {query
            ? "No matching help topics for your authorized modules."
            : "Contact your business owner for assistance with your assigned responsibilities."}
        </p>
      )}

      <p className="gd-section-note">
        These are static workspace instructions. Use the live Amara panel above for business analysis.
      </p>
    </section>
  );
}

/* =========================================================
   NATIVE MODULE DISPATCHER
   ========================================================= */

function NativeModule({
  active,
  api,
  staff,
  allowed,
  navigate,
}: ModuleProps & {
  active: ModuleId;
  allowed: readonly ModuleId[];
  navigate: (id: ModuleId) => void;
}) {
  const props = { api, staff };

  if (!allowed.includes(active)) {
    return (
      <p className="gd-alert" role="alert">
        Your account is not authorized to use this module.
      </p>
    );
  }

  switch (active) {
    case "overview":
      return (
        <Overview
          {...props}
          allowed={allowed}
          navigate={navigate}
        />
      );

    case "products":
      return (
        <DesktopProducts
          {...props}
          key={`${staff.id}:products`}
        />
      );

    case "inventory":
      return (
        <DesktopInventory
          {...props}
          key={`${staff.id}:inventory`}
        />
      );

    case "orders":
      return (
        <DesktopSales
          {...props}
          key={`${staff.id}:orders`}
        />
      );

    case "wholesale":
      return (
        <DesktopWholesale
          {...props}
          key={`${staff.id}:wholesale`}
          mode="sales"
        />
      );

    case "dispatch":
      return (
        <DesktopWholesale
          {...props}
          key={`${staff.id}:dispatch`}
          mode="dispatch"
        />
      );

    case "invoices":
      return (
        <DesktopBilling
          {...props}
          key={`${staff.id}:billing`}
        />
      );

    case "purchases":
      return (
        <DesktopPurchasing
          {...props}
          key={`${staff.id}:purchasing`}
        />
      );

    case "suppliers":
      return (
        <DesktopSuppliers
          {...props}
          key={`${staff.id}:suppliers`}
        />
      );

    case "customers":
      return (
        <DesktopCustomers
          {...props}
          key={`${staff.id}:customers`}
        />
      );

    case "expenses":
      return (
        <DesktopExpenses
          {...props}
          key={`${staff.id}:expenses`}
        />
      );

    case "reports":
      return (
        <DesktopReports
          {...props}
          key={`${staff.id}:reports`}
        />
      );

    case "staff":
      return (
        <DesktopStaff
          {...props}
          key={`${staff.id}:staff`}
        />
      );

    case "permissions":
      return (
        <DesktopPermissions
          {...props}
          key={`${staff.id}:permissions`}
        />
      );

    case "settings":
      return (
        <DesktopSettings
          {...props}
          key={`${staff.id}:settings`}
        />
      );

    case "audit":
      return (
        <DesktopAudit
          {...props}
          key={`${staff.id}:audit`}
        />
      );

    case "assistant":
      if (staff.role !== "owner") return <p role="alert">Owner access required.</p>;
      return (
        <div className="gd-section">
          <AmaraLivePanel api={api} staff={staff} key={staff.id} />
          <details>
            <summary>Workspace help and shortcuts</summary>
            <DesktopAssistant allowed={allowed} navigate={navigate} />
          </details>
        </div>
      );

    case "pos":
      /*
       * POS is rendered by the dedicated full-width
       * register branch in DesktopWorkspace.
       */
      return null;
  }
}

/* =========================================================
   MAIN DESKTOP WORKSPACE
   ========================================================= */

export function DesktopWorkspace({
  api,
  staff,
  logout,
  error,
}: WorkspaceProps) {
  const {
    allowed,
    status,
    refresh,
  } = useWorkspacePermissions(
    api,
    staff,
  );

  const [selected, setSelected] =
    useState<ModuleId>(
      homeModules[staff.role],
    );

  const [collapsed, setCollapsed] =
    useState(true);

  const [launchError, setLaunchError] =
    useState("");

  const active = allowed.includes(selected)
    ? selected
    : allowed.includes(homeModules[staff.role])
      ? homeModules[staff.role]
      : allowed[0];

  const registerExit = allowed.includes("overview") ? "overview" : allowed.find(id => id !== "pos");

  const selectedModule = modules.find(
    item => item.id === active,
  );

  function navigate(id: ModuleId) {
    if (
      status === "denied" ||
      !allowed.includes(id)
    ) {
      setLaunchError(
        "Your account does not have access to this module.",
      );

      return;
    }

    setLaunchError("");
    setSelected(id);
  }

  /* =======================================================
     HIGH-PRIVILEGE OWNERSHIP ADMINISTRATION

     Retain the existing web ownership workflows for
     exceptional operations such as managing additional
     business owners. Never put the token in a URL.
     ======================================================= */

  async function openOwnershipAdministration() {
    setLaunchError("");

    try {
      const access = await api.verify();

      if (
        access.kind !== "staff" ||
        access.staff.id !== staff.id ||
        access.staff.role !== "owner"
      ) {
        throw new Error(
          "An active owner session is required.",
        );
      }

      const url = new URL(
        "/workspace/staff",
        api.config.workspaceUrl,
      ).href;

      const { isTauri } =
        await import("@tauri-apps/api/core");

      if (isTauri()) {
        const { openUrl } =
          await import("@tauri-apps/plugin-opener");

        await openUrl(url);

      } else {
        window.open(
          url,
          "_blank",
          "noopener,noreferrer",
        );
      }

    } catch (issue) {
      setLaunchError(
        issue instanceof Error
          ? issue.message
          : "Unable to open ownership administration.",
      );
    }
  }

  /* =======================================================
     SAFE RETURN FROM THE POS REGISTER
     ======================================================= */

  function leaveRegister() {
    try {
      const saved =
        registerStorage(staff.id).load();

      if (saved.draft.pending) {
        setLaunchError(
          "Resolve the pending transaction before leaving the register.",
        );

        return;
      }

      if (
        saved.draft.lines.length > 0 &&
        !window.confirm(
          "Return to the workspace? Your current basket will remain saved on this device.",
        )
      ) {
        return;
      }

      if (registerExit) navigate(registerExit);

    } catch {
      setLaunchError(
        "The saved register could not be checked safely. Remain in the register until the transaction state is resolved.",
      );
    }
  }

  /* =======================================================
     SESSION ACCESS RESTRICTION
     ======================================================= */

  if (status === "denied") {
    return (
      <div className="gd-workspace-main">
        <main className="gd-content">
          <section className="gd-module-detail">
            <ShieldCheck size={32} />

            <h2>Staff access requires verification</h2>

            <p className="gd-muted">
              Your staff identity, role or session has
              changed. Sign in again or ask the business
              owner to review your account.
            </p>

            <p className="gd-muted">
              Existing saved transaction requests have
              not been cleared.
            </p>

            <div className="gd-inline-actions">
              <button
                className="gd-secondary"
                onClick={refresh}
              >
                Verify again
              </button>

              <button
                className="gd-primary"
                onClick={() => void logout()}
              >
                Sign out
              </button>
            </div>
          </section>
        </main>
      </div>
    );
  }

  /* =======================================================
     FULL-WIDTH NATIVE POS REGISTER
     ======================================================= */

  if (active === "pos") {
    return (
      <div className="gd-pos-workspace">
        <div className="gd-pos-toolbar">
          {registerExit && <button
            className="gd-toolbar-button"
            onClick={leaveRegister}
          >
            <ArrowLeft size={15} />
            Back to workspace
          </button>}

          <span>Point of Sale</span>

          <span className="gd-pos-identity">
            {roleNames[staff.role]}
          </span>
        </div>

        {(error || launchError) && (
          <p className="gd-alert" role="alert">
            {error || launchError}
          </p>
        )}

        <main className="gd-register-container">
          <Register
            key={staff.id}
            api={api}
            staff={staff}
            logout={logout}
          />
        </main>
      </div>
    );
  }

  /* =======================================================
     GROUPED AUTHORIZED NAVIGATION
     ======================================================= */

  const visibleModules =
    orderedIds.flatMap(id => {
      const item = modules.find(
        entry => entry.id === id,
      );

      return item && allowed.includes(id)
        ? [item]
        : [];
    });

  const sections = Array.from(
    new Set(
      visibleModules.map(
        item => item.section,
      ),
    ),
  );

  /* =======================================================
     LIGHT-ONLY DESKTOP LAYOUT
     ======================================================= */

  return (
    <div
      className={
        "gd-workspace" +
        (
          collapsed
            ? " gd-workspace--collapsed"
            : ""
        )
      }
    >
      {/* COMPACT SIDEBAR */}

      <aside className="gd-sidebar">
        <div className="gd-brand">
          <img
            src="/golden-rose-logo.png"
            alt="Golden Rose Perfume"
          />

          {!collapsed && (
            <div>
              <strong>Golden Rose</strong>
              <small>Business workspace</small>
            </div>
          )}
        </div>

        <nav
          className="gd-navigation"
          aria-label="Authorized modules"
        >
          {sections.map(section => (
            <div
              className="gd-navigation-group"
              key={section}
            >
              {!collapsed && (
                <p>
                  {sectionNames[section] ?? section}
                </p>
              )}

              {visibleModules
                .filter(item => item.section === section)
                .map(item => {
                  const Icon = icons[item.id];

                  return (
                    <button
                      key={item.id}
                      title={item.label}
                      aria-label={item.label}
                      aria-current={
                        active === item.id
                          ? "page"
                          : undefined
                      }
                      onClick={() =>
                        navigate(item.id)
                      }
                    >
                      <Icon
                        size={19}
                        strokeWidth={1.65}
                      />

                      {!collapsed && (
                        <span>{item.label}</span>
                      )}
                    </button>
                  );
                })}
            </div>
          ))}
        </nav>

        <button
          className="gd-sidebar-toggle"
          onClick={() =>
            setCollapsed(value => !value)
          }
          title={
            collapsed
              ? "Expand navigation"
              : "Collapse navigation"
          }
          aria-label={
            collapsed
              ? "Expand navigation"
              : "Collapse navigation"
          }
          aria-expanded={!collapsed}
        >
          {collapsed
            ? <ChevronRight size={18} />
            : <ChevronLeft size={18} />}

          {!collapsed && (
            <span>Collapse</span>
          )}
        </button>
      </aside>

      <div className="gd-workspace-main">

        {/* DESKTOP APPLICATION TOPBAR */}

        <header className="gd-topbar">
          <div className="gd-topbar-title">
            <button
              className="gd-toolbar-button gd-menu-button"
              onClick={() =>
                setCollapsed(value => !value)
              }
              aria-label="Toggle navigation"
              aria-expanded={!collapsed}
            >
              <PanelLeft size={19} />
            </button>

            <h1>
              {selectedModule?.label ?? "Workspace"}
            </h1>
          </div>

          <div className="gd-topbar-actions">
            {allowed.includes("assistant") && (
              <button
                className="gd-toolbar-button"
                title="Ask Amara"
                onClick={() =>
                  navigate("assistant")
                }
              >
                <Sparkles size={18} />
                <span>Amara</span>
              </button>
            )}

            <div className="gd-employee">
              <span className="gd-avatar">
                {staff.name
                  .trim()
                  .charAt(0)
                  .toUpperCase() || "G"}
              </span>

              <div>
                <strong>{staff.name}</strong>

                <small>
                  {roleNames[staff.role]}
                </small>
              </div>
            </div>

            <button
              className="gd-toolbar-button"
              onClick={() => void logout()}
              title="Sign out"
            >
              <LogOut size={17} />
              <span>Sign out</span>
            </button>
          </div>
        </header>

        {/* NATIVE MODULE CONTENT */}

        <main className="gd-content">
          {(error || launchError) && (
            <p className="gd-alert" role="alert">
              {error || launchError}
            </p>
          )}

          {status === "unavailable" && (
            <div
              className="gd-permission-notice"
              role="status"
            >
              <p>
                Individual permissions could not be
                refreshed. Unverified delegated access
                remains restricted.
              </p>

              <button
                className="gd-secondary"
                onClick={refresh}
              >
                Retry access verification
              </button>
            </div>
          )}

          {status === "loading" && (
            <p
              className="gd-permission-notice"
              role="status"
            >
              Checking individual employee permissions…
            </p>
          )}

          {active ? <NativeModule
            key={`${staff.id}:${active}`}
            active={active}
            api={api}
            staff={staff}
            allowed={allowed}
            navigate={navigate}
          /> : <p className="gd-muted" role="status">No workspace modules are assigned to this account.</p>}

          {active === "staff" &&
            staff.role === "owner" && (
              <section className="gs-panel">
                <h3>Business ownership</h3>

                <p className="gs-muted">
                  Employee management is native to the
                  desktop. Exceptional business ownership
                  operations continue to use the existing
                  protected website workflow.
                </p>

                <button
                  className="gd-secondary"
                  onClick={() =>
                    void openOwnershipAdministration()
                  }
                >
                  Ownership administration
                  <ArrowUpRight size={16} />
                </button>
              </section>
            )}
        </main>

        {/* APPLICATION STATUS */}

        <footer className="gd-statusbar">
          <span>
            <ShieldCheck size={13} />

            {status === "ready"
              ? "Authorized staff workspace"
              : "Workspace access verification pending"}
          </span>

          <span>
            Native desktop module
            {" · "}
            Golden Rose
          </span>
        </footer>
      </div>
    </div>
  );
}