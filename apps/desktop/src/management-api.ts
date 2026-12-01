import {
  ApiError,
  type DesktopApi,
  type StaffIdentity,
} from "./api";

import {
  UUID,
  canViewModule,
} from "./domain";

import type {
  CrmCustomer,
  CrmDirectory,
  CrmFilters,
} from "../../../app/workspace/customers/data";

import type {
  Expense,
  BusinessLocation,
} from "../../../src/lib/golden-rose/operations";

import {
  billingFilters,
  type BillingDocument,
} from "../../../src/lib/golden-rose/billing";

import {
  customerActivity,
} from "../../../src/lib/golden-rose/customer-activity";

import {
  loadBilling,
  loadBillingDocument,
} from "./business-api";

export type {
  CrmCustomer,
  CrmDirectory,
  CrmFilters,
  Expense,
  BusinessLocation,
};

type RecordValue = Record<string, unknown>;

type ManagementModule =
  | "customers"
  | "expenses"
  | "reports";

export type CustomerMode =
  | "create"
  | "update"
  | "archive"
  | "restore";

export interface CustomerInput {
  id: string;
  locationId: string;
  updatedAt: string;
  fullName: string;
  email: string;
  phone: string;
  notes: string;
}

export interface ExpenseRegister {
  expenses: Expense[];
  locations: BusinessLocation[];
}

export interface ExpenseInput {
  locationId: string;
  category: string;
  description: string;
  expenseDate: string;
  amountMinor: number;
}

export interface ReportFilters {
  from: string;
  to: string;
  locationId: string;
}

export interface FinancialReport {
  from: string;
  to: string;
  locationId: string | null;
  currency: "NGN";
  timeZone: string;
  profitAvailable: boolean;

  locations: {
    id: string;
    name: string;
  }[];

  sales: {
    transactions: number;
    totalMinor: number;
    subtotalMinor: number;
    discountMinor: number;
    taxMinor: number;
    qaCodedTransactions: number;
  };

  expenses: {
    approvedMinor: number;
    paidRecordedMinor: number;
    pendingMinor: number;
  };

  purchasing: {
    draftOrders: number;
    approvedOrders: number;
    commitmentsMinor: number;
    receipts: number;
    receivedUnits: number;
  };

  invoices: {
    issuedCount: number;
    issuedMinor: number;
    outstandingMinor: number;
  };

  paymentBreakdown: {
    cashMinor: number;
    transferMinor: number;
    cardMinor: number;
    splitTransactions: number;
    cashTenderedMinor: number;
    cashChangeMinor: number;
    totalMinor: number;
  } | null;

  trend: {
    period: string;
    totalMinor: number;
    transactions: number;
  }[];

  storeSales: {
    name: string;
    totalMinor: number;
    transactions: number;
  }[];
}

export interface CostCoverage {
  from: string;
  to: string;
  locationId: string | null;
  currency: "NGN";
  saleLineCount: number;
  coveredLineCount: number;
  missingLineCount: number;
  provisionalCatalogueCostMinor: number;
  provisionalGrossMarginMinor: number | null;
  qaCodedTransactions: number;
  isAccountingProfit: boolean;
  costBasis: string;
  historicalBackfillApplied: boolean;
}

export interface Reconciliation {
  from: string;
  to: string;
  locationId: string | null;
  currency: "NGN";

  completedSales: number;
  completedRevenueMinor: number;
  qaCodedSales: number;
  approvedExpensesMinor: number;
  paidRecordedExpensesMinor: number;
  invoiceOutstandingMinor: number;
  purchaseCommitmentsMinor: number;

  saleLines: number;
  validCostSnapshots: number;
  missingCostSnapshots: number;
  missingUnitCosts: number;
  costSnapshotMismatches: number;
  salesWithoutLines: number;
  saleTotalMismatches: number;
  knownSnapshotCostMinor: number;

  costSnapshotsComplete: boolean;
  refundLedgerConnected: boolean;
  profitAvailable: boolean;
}

export type WholesalePeriod = 1 | 7 | 30 | 90;

export interface WholesaleReport {
  ok: true;
  currency: "NGN";
  timeZone: string;
  days: WholesalePeriod;
  from: string;
  to: string;
  asOf: string;

  orders: {
    count: number;
    totalMinor: number;
    dispatchedCount: number;
    pendingCount: number;
  };

  dispatches: {
    count: number;
    valueMinor: number;
    bottles: number;
  };

  payments: {
    count: number;
    totalMinor: number;
    cashMinor: number;
    transferMinor: number;
    cardMinor: number;
  };

  outstanding: {
    totalMinor: number;
    unpaidCount: number;
    partiallyPaidCount: number;
    paidCount: number;
    pendingDispatchCount: number;
    dispatchedOutstandingMinor: number;
    paymentMismatchCount: number;
  };

  locations: {
    id: string;
    name: string;
    active: boolean;
    orderCount: number;
    orderMinor: number;
    dispatchCount: number;
    dispatchMinor: number;
    receivedMinor: number;
    outstandingMinor: number;
  }[];

  profitAvailable: boolean;
  refundLedgerConnected: boolean;
  invoiceLedgerConnected: boolean;
}

/* =========================================================
   SHARED RESPONSE VALIDATION
   ========================================================= */

function record(value: unknown): value is RecordValue {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

function uuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

function text(value: unknown): value is string {
  return typeof value === "string";
}

function nullableText(value: unknown) {
  return value === null || text(value);
}

function integer(
  value: unknown,
  minimum = 0,
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= minimum
  );
}

function timestamp(value: unknown): value is string {
  return (
    text(value) &&
    Number.isFinite(Date.parse(value))
  );
}

export function validDate(
  value: unknown,
): value is string {
  if (
    !text(value) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return false;
  }

  const parsed = new Date(value + "T00:00:00Z");

  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

export function lagosDate() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());

  const part = (type: string) =>
    parts.find(item => item.type === type)?.value ?? "";

  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function shiftReportDate(
  date: string,
  days: number,
) {
  const value = new Date(date + "T00:00:00Z");

  value.setUTCDate(value.getUTCDate() + days);

  return value.toISOString().slice(0, 10);
}

function nonnegativeFields(
  value: unknown,
  fields: readonly string[],
): boolean {
  return (
    record(value) &&
    fields.every(field => integer(value[field]))
  );
}

function validLocation(
  value: unknown,
): boolean {
  return (
    record(value) &&
    uuid(value.id) &&
    text(value.name)
  );
}

/* =========================================================
   AUTHENTICATED BUSINESS SERVICES
   ========================================================= */

async function verify(
  api: DesktopApi,
  staff: StaffIdentity,
  module: ManagementModule,
) {
  const current = await api.verify();

  if (
    current.kind !== "staff" ||
    current.staff.id !== staff.id ||
    current.staff.role !== staff.role ||
    !canViewModule(staff.role, module)
  ) {
    throw new ApiError(
      "Your current staff account does not authorize this operation.",
      403,
    );
  }
}

function serviceError(error: {
  code?: string;
  message?: string;
}) {
  if (
    error.code === "GR403" ||
    error.code === "42501"
  ) {
    return new ApiError(
      "Your active staff role or assigned store does not authorize this operation.",
      403,
    );
  }

  if (error.code === "GR409") {
    return new ApiError(
      "This record has changed. Refresh before editing it again.",
      409,
    );
  }

  if (error.code === "23505") {
    return new ApiError(
      "A matching record already exists. Check the directory.",
      409,
    );
  }

  if (
    [
      "22023",
      "22P02",
      "22007",
      "P0002",
      "GR404",
      "GR422",
    ].includes(error.code ?? "")
  ) {
    return new ApiError(
      error.message?.slice(0, 250) ||
        "Check the supplied information.",
      422,
    );
  }

  return new ApiError(
    "The business service could not confirm the operation. Refresh and inspect the saved records before retrying.",
  );
}

async function request(
  api: DesktopApi,
  staff: StaffIdentity,
  module: ManagementModule,
  functionName: string,
  args: RecordValue,
): Promise<unknown> {
  await verify(api, staff, module);

  const { data, error } = await api.auth
    .rpc(functionName, args)
    .abortSignal(AbortSignal.timeout(25000));

  if (error) throw serviceError(error);

  return data;
}

/* =========================================================
   CUSTOMER RELATIONSHIP MANAGEMENT
   ========================================================= */

function validCustomer(
  value: unknown,
): value is CrmCustomer {
  return (
    record(value) &&
    uuid(value.id) &&
    uuid(value.locationId) &&
    text(value.locationName) &&
    text(value.fullName) &&
    nullableText(value.email) &&
    nullableText(value.phone) &&
    text(value.notes) &&
    (
      value.status === "active" ||
      value.status === "archived"
    ) &&
    timestamp(value.createdAt) &&
    timestamp(value.updatedAt)
  );
}

export async function loadCustomers(
  api: DesktopApi,
  staff: StaffIdentity,
  filters: CrmFilters,
): Promise<CrmDirectory> {
  if (
    !integer(filters.offset) ||
    filters.offset > 10000 ||
    !["active", "archived", "all"]
      .includes(filters.status) ||
    (
      filters.locationId &&
      !uuid(filters.locationId)
    )
  ) {
    throw new ApiError(
      "Invalid customer filters.",
      422,
    );
  }

  const data = await request(
    api,
    staff,
    "customers",
    "gr_crm_manage",
    {
      p_action: "list",
      p_payload: {
        ...filters,
        search: filters.search.trim().slice(0, 100),
        limit: 25,
      },
    },
  );

  if (
    !record(data) ||
    data.ok !== true ||
    !Array.isArray(data.items) ||
    data.items.length > 25 ||
    !data.items.every(validCustomer) ||
    !Array.isArray(data.locations) ||
    !data.locations.every(item =>
      record(item) &&
      uuid(item.id) &&
      text(item.name) &&
      text(item.code),
    ) ||
    typeof data.hasMore !== "boolean" ||
    data.offset !== filters.offset ||
    data.limit !== 25
  ) {
    throw new ApiError(
      "The customer directory could not be verified.",
    );
  }

  return {
    items: data.items,
    locations: data.locations,
    hasMore: data.hasMore,
    offset: filters.offset,
    limit: 25,
  };
}

export async function saveCustomer(
  api: DesktopApi,
  staff: StaffIdentity,
  mode: CustomerMode,
  input: CustomerInput,
): Promise<string> {
  if (
    !["create", "update", "archive", "restore"]
      .includes(mode)
  ) {
    throw new ApiError(
      "Unknown customer operation.",
      422,
    );
  }

  if (
    mode !== "create" &&
    (
      !uuid(input.id) ||
      !timestamp(input.updatedAt)
    )
  ) {
    throw new ApiError(
      "Refresh this customer before making changes.",
      409,
    );
  }

  if (!uuid(input.locationId)) {
    throw new ApiError(
      "Select an authorized retail store.",
      422,
    );
  }

  if (
    ["archive", "restore"].includes(mode) &&
    !["owner", "manager"].includes(staff.role)
  ) {
    throw new ApiError(
      "Customer status changes require management access.",
      403,
    );
  }

  const payload: RecordValue = {
    id: input.id,
    locationId: input.locationId,
    updatedAt: input.updatedAt,
  };

  if (mode === "create" || mode === "update") {
    const fullName = input.fullName.trim();
    const email = input.email.trim().toLowerCase();
    const phone = input.phone.trim();
    const notes = input.notes.trim();

    if (
      fullName.length < 2 ||
      fullName.length > 120 ||
      notes.length > 2000 ||
      (!email && !phone) ||
      (
        email &&
        (
          email.length > 254 ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        )
      ) ||
      (
        phone &&
        (
          phone.length > 25 ||
          !/^[+0-9][0-9 ()-]{6,24}$/.test(phone)
        )
      )
    ) {
      throw new ApiError(
        "Enter a valid customer name and at least one valid contact method.",
        422,
      );
    }

    Object.assign(payload, {
      fullName,
      email,
      phone,
      notes,
    });
  }

  const result = await request(
    api,
    staff,
    "customers",
    "gr_crm_manage",
    {
      p_action: mode,
      p_payload: payload,
    },
  );

  if (
    !record(result) ||
    result.ok !== true ||
    !record(result.customer) ||
    !uuid(result.customer.id) ||
    result.customer.locationId !== input.locationId ||
    (
      mode !== "create" &&
      result.customer.id !== input.id
    ) ||
    result.customer.status !==
      (mode === "archive" ? "archived" : "active")
  ) {
    throw new ApiError(
      "The customer save could not be verified. Check the directory before retrying.",
    );
  }

  return result.customer.id;
}

/* =========================================================
   VERIFIED CUSTOMER DOCUMENT HISTORY

   The current billing service has no customer-ID query.
   Read one bounded billing-register page, then match by
   exact customer identity. Never match purchases by name.
   ========================================================= */

export async function loadCustomerHistory(
  api: DesktopApi,
  staff: StaffIdentity,
  customer: CrmCustomer,
  page: number,
) {
  await verify(api, staff, "customers");

  if (
    !uuid(customer.id) ||
    !uuid(customer.locationId) ||
    !integer(page) ||
    page > 10000
  ) {
    throw new ApiError(
      "Invalid customer history request.",
      422,
    );
  }

  const register = await loadBilling(
    api,
    staff,
    {
      ...billingFilters,
      storeId: customer.locationId,
      page,
    },
  );

  const documents: BillingDocument[] = [];

  for (
    let offset = 0;
    offset < register.documents.length;
    offset += 5
  ) {
    const batch = register.documents.slice(
      offset,
      offset + 5,
    );

    const results = await Promise.all(
      batch.map(item =>
        loadBillingDocument(api, staff, item.id),
      ),
    );

    documents.push(...results);
  }

  const linked = customerActivity(
    documents,
    customer.id,
    customer.locationId,
  );

  return {
    ...linked,
    page,
    more: register.more,
  };
}

/* =========================================================
   BUSINESS EXPENSES
   ========================================================= */

function validExpense(
  value: unknown,
): value is Expense {
  return (
    record(value) &&
    uuid(value.id) &&
    uuid(value.locationId) &&
    text(value.locationName) &&
    text(value.category) &&
    text(value.description) &&
    validDate(value.expenseDate) &&
    integer(value.amountMinor, 1) &&
    [
      "pending",
      "approved",
      "recorded_paid",
      "voided",
    ].includes(String(value.status)) &&
    nullableText(value.paymentReference) &&
    timestamp(value.createdAt)
  );
}

export async function loadExpenses(
  api: DesktopApi,
  staff: StaffIdentity,
): Promise<ExpenseRegister> {
  const data = await request(
    api,
    staff,
    "expenses",
    "gr_operations",
    {
      p_action: "list",
      p_payload: {},
    },
  );

  if (
    !record(data) ||
    !Array.isArray(data.expenses) ||
    !data.expenses.every(validExpense) ||
    !Array.isArray(data.locations) ||
    !data.locations.every(item =>
      record(item) &&
      uuid(item.id) &&
      text(item.name) &&
      text(item.type),
    )
  ) {
    throw new ApiError(
      "Expense records could not be verified.",
    );
  }

  return {
    expenses: data.expenses,
    locations: data.locations,
  };
}

async function expenseWrite(
  api: DesktopApi,
  staff: StaffIdentity,
  action: string,
  payload: RecordValue,
) {
  const result = await request(
    api,
    staff,
    "expenses",
    "gr_operations",
    {
      p_action: action,
      p_payload: payload,
    },
  );

  if (
    !record(result) ||
    result.ok !== true ||
    !uuid(result.id) ||
    (
      payload.id &&
      payload.id !== result.id
    )
  ) {
    throw new ApiError(
      "Expense confirmation is incomplete. Check the live register.",
    );
  }

  return result.id;
}

export async function createExpense(
  api: DesktopApi,
  staff: StaffIdentity,
  input: ExpenseInput,
) {
  if (
    !["owner", "manager", "accountant"]
      .includes(staff.role) ||
    !uuid(input.locationId) ||
    input.category.trim().length < 2 ||
    input.category.length > 60 ||
    input.description.trim().length < 3 ||
    input.description.length > 500 ||
    !validDate(input.expenseDate) ||
    !integer(input.amountMinor, 1) ||
    input.amountMinor > 999999999999999
  ) {
    throw new ApiError(
      "Check the expense amount, category, date and location.",
      422,
    );
  }

  return expenseWrite(
    api,
    staff,
    "expense.create",
    { ...input },
  );
}

export async function approveExpense(
  api: DesktopApi,
  staff: StaffIdentity,
  id: string,
) {
  if (
    !uuid(id) ||
    !["owner", "manager"].includes(staff.role)
  ) {
    throw new ApiError(
      "Expense approval requires management access.",
      403,
    );
  }

  return expenseWrite(
    api,
    staff,
    "expense.approve",
    { id },
  );
}

export async function recordExpensePayment(
  api: DesktopApi,
  staff: StaffIdentity,
  id: string,
  reference: string,
) {
  const value = reference.trim();

  if (
    !uuid(id) ||
    !["owner", "accountant"].includes(staff.role) ||
    value.length < 5 ||
    value.length > 120
  ) {
    throw new ApiError(
      "An authorized employee and valid payment reference are required.",
      422,
    );
  }

  return expenseWrite(
    api,
    staff,
    "expense.record_paid",
    {
      id,
      reference: value,
    },
  );
}

/* =========================================================
   REPORTING CONTRACT VALIDATION
   ========================================================= */

function validReportBase(
  value: unknown,
): value is RecordValue {
  return (
    record(value) &&
    value.currency === "NGN" &&
    validDate(value.from) &&
    validDate(value.to) &&
    value.from <= value.to &&
    (
      value.locationId === null ||
      uuid(value.locationId)
    )
  );
}

function reportArgs(filters: ReportFilters) {
  if (
    !validDate(filters.from) ||
    !validDate(filters.to) ||
    filters.from > filters.to ||
    (
      filters.locationId &&
      !uuid(filters.locationId)
    )
  ) {
    throw new ApiError(
      "Select a valid reporting period and location.",
      422,
    );
  }

  const duration =
    (
      Date.parse(filters.to + "T00:00:00Z") -
      Date.parse(filters.from + "T00:00:00Z")
    ) / 86400000;

  if (duration > 3653) {
    throw new ApiError(
      "Select a reporting range of no more than ten years.",
      422,
    );
  }

  return {
    p_from: filters.from,
    p_to: filters.to,
    p_location_id: filters.locationId || null,
  };
}

function verifyReportPeriod(
  data: RecordValue,
  filters: ReportFilters,
) {
  if (
    data.from !== filters.from ||
    data.to !== filters.to ||
    (
      filters.locationId &&
      data.locationId !== filters.locationId
    )
  ) {
    throw new ApiError(
      "The report does not match the selected period or location.",
    );
  }
}

/* =========================================================
   FINANCIAL OVERVIEW
   ========================================================= */

export async function loadFinancialReport(
  api: DesktopApi,
  staff: StaffIdentity,
  filters: ReportFilters,
): Promise<FinancialReport> {
  const data = await request(
    api,
    staff,
    "reports",
    "gr_financial_overview",
    reportArgs(filters),
  );

  if (
    !validReportBase(data) ||
    data.timeZone !== "Africa/Lagos" ||
    typeof data.profitAvailable !== "boolean" ||
    !Array.isArray(data.locations) ||
    !data.locations.every(validLocation) ||
    !nonnegativeFields(data.sales, [
      "transactions",
      "totalMinor",
      "subtotalMinor",
      "discountMinor",
      "taxMinor",
      "qaCodedTransactions",
    ]) ||
    !nonnegativeFields(data.expenses, [
      "approvedMinor",
      "paidRecordedMinor",
      "pendingMinor",
    ]) ||
    !nonnegativeFields(data.purchasing, [
      "draftOrders",
      "approvedOrders",
      "commitmentsMinor",
      "receipts",
      "receivedUnits",
    ]) ||
    !nonnegativeFields(data.invoices, [
      "issuedCount",
      "issuedMinor",
      "outstandingMinor",
    ]) ||
    !Array.isArray(data.trend) ||
    !data.trend.every(item =>
      record(item) &&
      text(item.period) &&
      integer(item.totalMinor) &&
      integer(item.transactions),
    ) ||
    !Array.isArray(data.storeSales) ||
    !data.storeSales.every(item =>
      record(item) &&
      text(item.name) &&
      integer(item.totalMinor) &&
      integer(item.transactions),
    ) ||
    !(
      data.paymentBreakdown === null ||
      nonnegativeFields(data.paymentBreakdown, [
        "cashMinor",
        "transferMinor",
        "cardMinor",
        "splitTransactions",
        "cashTenderedMinor",
        "cashChangeMinor",
        "totalMinor",
      ])
    )
  ) {
    throw new ApiError(
      "Financial reporting returned an incomplete response.",
    );
  }

  verifyReportPeriod(data, filters);

  return data as unknown as FinancialReport;
}

/* =========================================================
   COST SNAPSHOT COVERAGE
   ========================================================= */

export async function loadCostCoverage(
  api: DesktopApi,
  staff: StaffIdentity,
  filters: ReportFilters,
): Promise<CostCoverage> {
  const data = await request(
    api,
    staff,
    "reports",
    "gr_pos_cost_coverage",
    reportArgs(filters),
  );

  if (
    !validReportBase(data) ||
    !nonnegativeFields(data, [
      "saleLineCount",
      "coveredLineCount",
      "missingLineCount",
      "provisionalCatalogueCostMinor",
      "qaCodedTransactions",
    ]) ||
    !(
      data.provisionalGrossMarginMinor === null ||
      (
        typeof data.provisionalGrossMarginMinor === "number" &&
        Number.isSafeInteger(data.provisionalGrossMarginMinor)
      )
    ) ||
    typeof data.isAccountingProfit !== "boolean" ||
    typeof data.historicalBackfillApplied !== "boolean" ||
    !text(data.costBasis)
  ) {
    throw new ApiError(
      "Cost coverage could not be verified.",
    );
  }

  verifyReportPeriod(data, filters);

  const coverage = data as unknown as CostCoverage;

  if (
    coverage.coveredLineCount +
      coverage.missingLineCount !==
      coverage.saleLineCount
  ) {
    throw new ApiError(
      "Cost coverage counts do not reconcile.",
    );
  }

  return coverage;
}

/* =========================================================
   ACCOUNTING RECONCILIATION
   ========================================================= */

export async function loadReconciliation(
  api: DesktopApi,
  staff: StaffIdentity,
  filters: ReportFilters,
): Promise<Reconciliation> {
  const data = await request(
    api,
    staff,
    "reports",
    "gr_financial_reconciliation",
    reportArgs(filters),
  );

  if (
    !validReportBase(data) ||
    !nonnegativeFields(data, [
      "completedSales",
      "completedRevenueMinor",
      "qaCodedSales",
      "approvedExpensesMinor",
      "paidRecordedExpensesMinor",
      "invoiceOutstandingMinor",
      "purchaseCommitmentsMinor",
      "saleLines",
      "validCostSnapshots",
      "missingCostSnapshots",
      "missingUnitCosts",
      "costSnapshotMismatches",
      "salesWithoutLines",
      "saleTotalMismatches",
      "knownSnapshotCostMinor",
    ]) ||
    typeof data.costSnapshotsComplete !== "boolean" ||
    typeof data.refundLedgerConnected !== "boolean" ||
    typeof data.profitAvailable !== "boolean"
  ) {
    throw new ApiError(
      "Financial reconciliation could not be verified.",
    );
  }

  verifyReportPeriod(data, filters);

  return data as unknown as Reconciliation;
}

/* =========================================================
   OWNER-ONLY WHOLESALE FINANCIAL REPORT
   ========================================================= */

export async function loadWholesaleReport(
  api: DesktopApi,
  staff: StaffIdentity,
  days: WholesalePeriod,
): Promise<WholesaleReport> {
  if (
    staff.role !== "owner" ||
    ![1, 7, 30, 90].includes(days)
  ) {
    throw new ApiError(
      "Wholesale financial reporting requires owner access.",
      403,
    );
  }

  const data = await request(
    api,
    staff,
    "reports",
    "gr_wholesale_finance",
    { p_days: days },
  );

  if (
    !record(data) ||
    data.ok !== true ||
    data.currency !== "NGN" ||
    data.timeZone !== "Africa/Lagos" ||
    data.days !== days ||
    !validDate(data.from) ||
    !validDate(data.to) ||
    !timestamp(data.asOf) ||
    !nonnegativeFields(data.orders, [
      "count",
      "totalMinor",
      "dispatchedCount",
      "pendingCount",
    ]) ||
    !nonnegativeFields(data.dispatches, [
      "count",
      "valueMinor",
      "bottles",
    ]) ||
    !nonnegativeFields(data.payments, [
      "count",
      "totalMinor",
      "cashMinor",
      "transferMinor",
      "cardMinor",
    ]) ||
    !nonnegativeFields(data.outstanding, [
      "totalMinor",
      "unpaidCount",
      "partiallyPaidCount",
      "paidCount",
      "pendingDispatchCount",
      "dispatchedOutstandingMinor",
      "paymentMismatchCount",
    ]) ||
    !Array.isArray(data.locations) ||
    !data.locations.every(item =>
      record(item) &&
      uuid(item.id) &&
      text(item.name) &&
      typeof item.active === "boolean" &&
      nonnegativeFields(item, [
        "orderCount",
        "orderMinor",
        "dispatchCount",
        "dispatchMinor",
        "receivedMinor",
        "outstandingMinor",
      ]),
    ) ||
    typeof data.profitAvailable !== "boolean" ||
    typeof data.refundLedgerConnected !== "boolean" ||
    typeof data.invoiceLedgerConnected !== "boolean"
  ) {
    throw new ApiError(
      "Wholesale reporting returned incomplete information.",
    );
  }

  return data as unknown as WholesaleReport;
}