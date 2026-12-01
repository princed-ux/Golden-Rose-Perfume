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
  BillingAction,
  BillingDocument,
  BillingFilters,
  BillingPayload,
  BillingRegisterData,
  BillingRow,
} from "../../../src/lib/golden-rose/billing";

import type {
  Supplier,
  BusinessLocation,
  PurchaseOrder,
  PurchaseLine,
} from "../../../src/lib/golden-rose/operations";

/* =========================================================
   GOLDEN ROSE DESKTOP — BUSINESS OPERATIONS
   Authenticated RPCs only. No privileged credentials.
   ========================================================= */

export type {
  Supplier,
  BusinessLocation,
  BillingDocument,
  BillingFilters,
  BillingRow,
  BillingRegisterData,
};

type RecordValue = Record<string, unknown>;

type BusinessModule =
  | "invoices"
  | "purchases"
  | "suppliers";

type RpcName =
  | "gr_billing"
  | "gr_operations"
  | "gr_packaged_purchases"
  | "gr_packaging";

export interface PackagedLine extends PurchaseLine {
  enteredUnit: string;
  enteredQuantity: number;
  unitsPerEntry: number;
  packageAware: boolean;
}

export interface PackagedOrder
  extends Omit<PurchaseOrder, "lines"> {
  lines: PackagedLine[];
}

export interface PurchaseRegister {
  suppliers: Supplier[];
  locations: BusinessLocation[];
  purchases: PackagedOrder[];
}

export interface PackageOption {
  id: string;
  unitName: string;
  unitsPerPackage: number;
  active: boolean;
}

export interface PackagingProduct {
  id: string;
  sku: string;
  name: string;
  sizeMl: number | null;
  packages: PackageOption[];
}

export interface PackagingRegister {
  items: PackagingProduct[];
  canManage: boolean;
}

export interface PurchaseInput {
  requestKey: string;
  supplierId: string;
  locationId: string;
  expectedDate: string | null;
  note: string;
  lines: {
    sku: string;
    quantity: number;
    baseUnitCostMinor: number;
    packageId: string | null;
  }[];
}

export type PurchaseMutation =
  | {
      action: "create";
      payload: PurchaseInput;
    }
  | {
      action: "receive";
      payload: {
        lineId: string;
        requestKey: string;
        quantity: number;
        packageAware: boolean;
      };
    };

export interface BillingMutation {
  action: BillingAction;
  payload: BillingPayload & {
    requestKey: string;
  };
}

/* =========================================================
   VALIDATION
   ========================================================= */

function object(value: unknown): value is RecordValue {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

function id(value: unknown): value is string {
  return (
    typeof value === "string" &&
    UUID.test(value)
  );
}

function integer(
  value: unknown,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max
  );
}

function text(value: unknown): value is string {
  return typeof value === "string";
}

function validDate(value: unknown): boolean {
  if (!text(value) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(value + "T00:00:00Z");

  return (
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

function validSupplier(
  value: unknown,
): value is Supplier {
  return (
    object(value) &&
    id(value.id) &&
    text(value.name) &&
    text(value.contactName) &&
    text(value.email) &&
    text(value.phone) &&
    text(value.address) &&
    integer(value.termsDays, 0, 365) &&
    typeof value.active === "boolean"
  );
}

function validLocation(
  value: unknown,
): value is BusinessLocation {
  return (
    object(value) &&
    id(value.id) &&
    text(value.name) &&
    text(value.type)
  );
}

function validPurchaseLine(
  value: unknown,
): value is PackagedLine {
  return (
    object(value) &&
    id(value.id) &&
    text(value.sku) &&
    text(value.productName) &&
    integer(value.quantity, 1, 100000) &&
    integer(value.receivedQuantity) &&
    value.receivedQuantity <= value.quantity &&
    integer(value.unitCostMinor, 1) &&
    text(value.enteredUnit) &&
    integer(value.enteredQuantity, 1) &&
    integer(value.unitsPerEntry, 1) &&
    value.enteredQuantity * value.unitsPerEntry ===
      value.quantity &&
    typeof value.packageAware === "boolean"
  );
}

function validPurchase(
  value: unknown,
): value is PackagedOrder {
  return (
    object(value) &&
    id(value.id) &&
    id(value.supplierId) &&
    id(value.locationId) &&
    text(value.supplierName) &&
    text(value.locationName) &&
    text(value.note) &&
    text(value.createdAt) &&
    (
      value.expectedDate === null ||
      validDate(value.expectedDate)
    ) &&
    [
      "draft",
      "approved",
      "partially_received",
      "received",
      "cancelled",
    ].includes(String(value.status)) &&
    integer(value.totalMinor) &&
    Array.isArray(value.lines) &&
    value.lines.every(validPurchaseLine) &&
    value.lines.reduce(
      (sum, line) =>
        sum + line.quantity * line.unitCostMinor,
      0,
    ) === value.totalMinor
  );
}

function validPackagingProduct(
  value: unknown,
): value is PackagingProduct {
  return (
    object(value) &&
    id(value.id) &&
    text(value.sku) &&
    text(value.name) &&
    (
      value.sizeMl === null ||
      (
        typeof value.sizeMl === "number" &&
        Number.isFinite(value.sizeMl)
      )
    ) &&
    Array.isArray(value.packages) &&
    value.packages.every(item =>
      object(item) &&
      id(item.id) &&
      text(item.unitName) &&
      integer(item.unitsPerPackage, 2, 100000) &&
      typeof item.active === "boolean",
    )
  );
}

/* =========================================================
   STAFF SESSION AND PERMISSIONS
   ========================================================= */

async function verify(
  api: DesktopApi,
  staff: StaffIdentity,
  module: BusinessModule,
) {
  const access = await api.verify();

  if (
    access.kind !== "staff" ||
    access.staff.id !== staff.id ||
    access.staff.role !== staff.role
  ) {
    throw new ApiError(
      "Your staff session could not be verified.",
      403,
    );
  }

  if (module === "invoices") {
    const { data, error } = await api.auth.rpc(
      "gr_staff_permissions",
      {
        p_action: "own_v2",
        p_payload: {},
      },
    );

    if (
      error ||
      !object(data) ||
      data.ok !== true ||
      data.userId !== staff.id ||
      data.role !== staff.role ||
      data.invoiceAllowed !== true
    ) {
      throw new ApiError(
        "Invoice access is not authorized.",
        403,
      );
    }

    return;
  }

  if (!canViewModule(staff.role, module)) {
    throw new ApiError(
      "This module is not available to your role.",
      403,
    );
  }
}

async function rpc(
  api: DesktopApi,
  staff: StaffIdentity,
  module: BusinessModule,
  name: RpcName,
  action: string,
  payload: object = {},
): Promise<unknown> {
  await verify(api, staff, module);

  const { data, error } = await api.auth
    .rpc(name, {
      p_action: action,
      p_payload: payload,
    })
    .abortSignal(AbortSignal.timeout(25000));

  if (error) {
    if (
      [
        "42501",
        "22023",
        "22P02",
        "22007",
        "23505",
        "P0002",
        "GR403",
        "GR404",
        "GR409",
        "GR422",
      ].includes(error.code)
    ) {
      throw new ApiError(
        error.message.slice(0, 300),
        error.code === "42501" ||
        error.code === "GR403"
          ? 403
          : 422,
      );
    }

    throw new ApiError(
      "The business service could not confirm the operation. Check the latest records before retrying.",
    );
  }

  return data;
}

function confirmedId(value: unknown): string {
  if (
    !object(value) ||
    value.ok !== true ||
    !id(value.id)
  ) {
    throw new ApiError(
      "The database returned an incomplete confirmation.",
    );
  }

  return value.id;
}

/* =========================================================
   SUPPLIER DIRECTORY
   ========================================================= */

export async function loadSuppliers(
  api: DesktopApi,
  staff: StaffIdentity,
): Promise<Supplier[]> {
  const data = await rpc(
    api,
    staff,
    "suppliers",
    "gr_operations",
    "list",
  );

  if (
    !object(data) ||
    !Array.isArray(data.suppliers) ||
    !data.suppliers.every(validSupplier)
  ) {
    throw new ApiError(
      "Supplier records could not be verified.",
    );
  }

  return data.suppliers;
}

export async function saveSupplier(
  api: DesktopApi,
  staff: StaffIdentity,
  supplier: {
    id: string | null;
    name: string;
    contactName: string;
    email: string;
    phone: string;
    address: string;
    termsDays: number;
  },
): Promise<string> {
  if (!["owner", "manager"].includes(staff.role)) {
    throw new ApiError(
      "Supplier management requires owner or manager access.",
      403,
    );
  }

  if (
    (supplier.id !== null && !id(supplier.id)) ||
    supplier.name.trim().length < 2 ||
    supplier.name.length > 150 ||
    supplier.contactName.length > 120 ||
    supplier.phone.length > 40 ||
    supplier.address.length > 300 ||
    supplier.email.length > 254 ||
    (
      supplier.email &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
        supplier.email,
      )
    ) ||
    !integer(supplier.termsDays, 0, 365)
  ) {
    throw new ApiError(
      "Check the supplier information.",
      422,
    );
  }

  return confirmedId(
    await rpc(
      api,
      staff,
      "suppliers",
      "gr_operations",
      "supplier.save",
      supplier,
    ),
  );
}

export async function toggleSupplier(
  api: DesktopApi,
  staff: StaffIdentity,
  supplierId: string,
  active: boolean,
) {
  if (
    !id(supplierId) ||
    !["owner", "manager"].includes(staff.role)
  ) {
    throw new ApiError(
      "Supplier status cannot be changed.",
      403,
    );
  }

  const result = confirmedId(
    await rpc(
      api,
      staff,
      "suppliers",
      "gr_operations",
      "supplier.toggle",
      { id: supplierId, active },
    ),
  );

  if (result !== supplierId) {
    throw new ApiError(
      "Supplier confirmation did not match.",
    );
  }
}

/* =========================================================
   PURCHASING AND PACKAGING
   ========================================================= */

export async function loadPurchases(
  api: DesktopApi,
  staff: StaffIdentity,
): Promise<PurchaseRegister> {
  const data = await rpc(
    api,
    staff,
    "purchases",
    "gr_packaged_purchases",
    "list",
  );

  if (
    !object(data) ||
    !Array.isArray(data.suppliers) ||
    !data.suppliers.every(validSupplier) ||
    !Array.isArray(data.locations) ||
    !data.locations.every(validLocation) ||
    !Array.isArray(data.purchases) ||
    !data.purchases.every(validPurchase)
  ) {
    throw new ApiError(
      "Purchase register could not be verified.",
    );
  }

  return {
    suppliers: data.suppliers,
    locations: data.locations,
    purchases: data.purchases,
  };
}

export async function loadPackaging(
  api: DesktopApi,
  staff: StaffIdentity,
  search: string,
): Promise<PackagingRegister> {
  const data = await rpc(
    api,
    staff,
    "purchases",
    "gr_packaging",
    "list",
    {
      search: search.trim().slice(0, 80),
    },
  );

  if (
    !object(data) ||
    !Array.isArray(data.items) ||
    !data.items.every(validPackagingProduct) ||
    typeof data.canManage !== "boolean"
  ) {
    throw new ApiError(
      "Product packaging could not be verified.",
    );
  }

  return {
    items: data.items,
    canManage: data.canManage,
  };
}

export async function savePackaging(
  api: DesktopApi,
  staff: StaffIdentity,
  variantId: string,
  unitName: string,
  unitsPerPackage: number,
) {
  if (
    !id(variantId) ||
    !/^[a-z][a-z0-9 -]{1,31}$/.test(unitName) ||
    ["each", "piece", "unit", "bottle", "ml", "gram", "kg"]
      .includes(unitName) ||
    !integer(unitsPerPackage, 2, 100000) ||
    !["owner", "manager"].includes(staff.role)
  ) {
    throw new ApiError(
      "Invalid packaging details or permission.",
      422,
    );
  }

  return confirmedId(
    await rpc(
      api,
      staff,
      "purchases",
      "gr_packaging",
      "save",
      {
        variantId,
        unitName,
        unitsPerPackage,
      },
    ),
  );
}

export async function deactivatePackaging(
  api: DesktopApi,
  staff: StaffIdentity,
  packageId: string,
) {
  if (
    !id(packageId) ||
    !["owner", "manager"].includes(staff.role)
  ) {
    throw new ApiError(
      "Packaging update is not authorized.",
      403,
    );
  }

  return confirmedId(
    await rpc(
      api,
      staff,
      "purchases",
      "gr_packaging",
      "deactivate",
      { id: packageId },
    ),
  );
}

export function isPurchaseMutation(
  value: unknown,
): value is PurchaseMutation {
  if (!object(value) || !object(value.payload)) {
    return false;
  }

  const payload = value.payload;

  if (!id(payload.requestKey)) return false;

  if (value.action === "receive") {
    return (
      id(payload.lineId) &&
      integer(payload.quantity, 1, 100000) &&
      typeof payload.packageAware === "boolean"
    );
  }

  if (value.action !== "create") return false;

  return (
    id(payload.supplierId) &&
    id(payload.locationId) &&
    (
      payload.expectedDate === null ||
      validDate(payload.expectedDate)
    ) &&
    text(payload.note) &&
    payload.note.length <= 500 &&
    Array.isArray(payload.lines) &&
    payload.lines.length >= 1 &&
    payload.lines.length <= 40 &&
    payload.lines.every(line =>
      object(line) &&
      text(line.sku) &&
      line.sku.length >= 1 &&
      line.sku.length <= 100 &&
      integer(line.quantity, 1, 100000) &&
      integer(line.baseUnitCostMinor, 1, 900000000000) &&
      (line.packageId === null || id(line.packageId)),
    ) &&
    new Set(
      payload.lines.map(line =>
        String(line.sku).toLowerCase(),
      ),
    ).size === payload.lines.length
  );
}

export async function savePurchase(
  api: DesktopApi,
  staff: StaffIdentity,
  mutation: PurchaseMutation,
): Promise<string> {
  if (!isPurchaseMutation(mutation)) {
    throw new ApiError(
      "Check the purchase details.",
      422,
    );
  }

  if (mutation.action === "create") {
    return confirmedId(
      await rpc(
        api,
        staff,
        "purchases",
        "gr_packaged_purchases",
        "create",
        mutation.payload,
      ),
    );
  }

  const {
    packageAware,
    ...payload
  } = mutation.payload;

  const result = await rpc(
    api,
    staff,
    "purchases",
    packageAware
      ? "gr_packaged_purchases"
      : "gr_operations",
    packageAware
      ? "receive"
      : "purchase.receive",
    payload,
  );

  if (
    !object(result) ||
    result.ok !== true ||
    (
      !id(result.id) &&
      !id(result.receiptId)
    )
  ) {
    throw new ApiError(
      "The delivery confirmation could not be verified. Retry the original request.",
    );
  }

  return payload.lineId;
}

export async function approvePurchase(
  api: DesktopApi,
  staff: StaffIdentity,
  purchaseId: string,
) {
  if (
    !id(purchaseId) ||
    !["owner", "manager"].includes(staff.role)
  ) {
    throw new ApiError(
      "Purchase approval requires management access.",
      403,
    );
  }

  const result = confirmedId(
    await rpc(
      api,
      staff,
      "purchases",
      "gr_operations",
      "purchase.approve",
      { id: purchaseId },
    ),
  );

  if (result !== purchaseId) {
    throw new ApiError(
      "Purchase confirmation did not match.",
    );
  }
}

/* =========================================================
   INVOICE AND QUOTATION VALIDATION
   ========================================================= */

const billingStatuses = [
  "draft",
  "accepted",
  "unpaid",
  "partially_paid",
  "paid",
  "voided",
];

function validBillingBase(value: unknown): boolean {
  return (
    object(value) &&
    id(value.id) &&
    id(value.location_id) &&
    text(value.location_name) &&
    ["quotation", "invoice"].includes(String(value.kind)) &&
    ["draft", "accepted", "issued", "voided"]
      .includes(String(value.state)) &&
    billingStatuses.includes(String(value.status)) &&
    validDate(value.issue_date) &&
    (
      value.invoice_number === null ||
      integer(value.invoice_number, 1)
    ) &&
    integer(value.total_minor) &&
    integer(value.paid_minor) &&
    value.paid_minor <= value.total_minor &&
    (
      value.balance_minor === null ||
      (
        integer(value.balance_minor) &&
        value.balance_minor ===
          value.total_minor - value.paid_minor
      )
    ) &&
    value.currency === "NGN"
  );
}

function validBillingRow(
  value: unknown,
): value is BillingRow {
  return (
    object(value) &&
    validBillingBase(value) &&
    text(value.recipient)
  );
}

function validIssuer(value: unknown): boolean {
  return (
    object(value) &&
    text(value.name) &&
    text(value.address) &&
    text(value.contact) &&
    text(value.taxId)
  );
}

function validBillingDocument(
  value: unknown,
): value is BillingDocument {
  if (
    !object(value) ||
    !validBillingBase(value) ||
    !integer(value.revision, 1) ||
    !object(value.customer) ||
    !["recipient", "company", "email", "phone", "address"]
      .every(key => text(
        (value.customer as RecordValue)[key],
      )) ||
    !(value.customer_id === null || id(value.customer_id)) ||
    !(value.original_quote_id === null || id(value.original_quote_id)) ||
    !validDate(value.due_date) ||
    !text(value.terms) ||
    !text(value.notes) ||
    !integer(value.subtotal_minor) ||
    !integer(value.discount_minor) ||
    !integer(value.tax_minor) ||
    value.discount_minor > value.subtotal_minor ||
    !(
      value.tax_bps === null ||
      integer(value.tax_bps, 0, 10000)
    ) ||
    !(value.issuer === null || validIssuer(value.issuer)) ||
    !Array.isArray(value.lines) ||
    !value.lines.length ||
    value.lines.length > 30 ||
    !Array.isArray(value.payments)
  ) {
    return false;
  }

  const linesValid = value.lines.every(line =>
    object(line) &&
    (line.variantId === null || id(line.variantId)) &&
    text(line.description) &&
    (line.sku === null || text(line.sku)) &&
    integer(line.quantity, 1, 10000) &&
    integer(line.unitPriceMinor, 1) &&
    integer(line.lineTotalMinor, 1) &&
    line.lineTotalMinor ===
      line.quantity * line.unitPriceMinor,
  );

  const paymentsValid = value.payments.every(payment =>
    object(payment) &&
    id(payment.id) &&
    ["pos", "offline"].includes(String(payment.source)) &&
    ["pending", "verified", "rejected"]
      .includes(String(payment.status)) &&
    integer(payment.amount_minor, 1) &&
    text(payment.reference) &&
    typeof payment.canReview === "boolean",
  );

  return (
    linesValid &&
    paymentsValid &&
    value.lines.reduce(
      (sum, line) => sum + line.lineTotalMinor,
      0,
    ) === value.subtotal_minor &&
    value.total_minor ===
      value.subtotal_minor -
      value.discount_minor +
      value.tax_minor
  );
}

/* =========================================================
   BILLING REGISTER
   ========================================================= */

export async function loadBilling(
  api: DesktopApi,
  staff: StaffIdentity,
  filters: BillingFilters,
): Promise<BillingRegisterData> {
  const data = await rpc(
    api,
    staff,
    "invoices",
    "gr_billing",
    "list",
    filters,
  );

  if (
    !object(data) ||
    !Array.isArray(data.documents) ||
    !data.documents.every(validBillingRow) ||
    !Array.isArray(data.stores) ||
    !data.stores.every(store =>
      object(store) &&
      id(store.id) &&
      text(store.name) &&
      typeof store.active === "boolean" &&
      (
        store.taxBps === null ||
        integer(store.taxBps, 0, 10000)
      ) &&
      (
        store.identity === null ||
        validIssuer(store.identity)
      ),
    ) ||
    !integer(data.page) ||
    typeof data.more !== "boolean" ||
    typeof data.canConfigure !== "boolean" ||
    typeof data.canReviewPayments !== "boolean" ||
    !validDate(data.today)
  ) {
    throw new ApiError(
      "The billing register could not be verified.",
    );
  }

  return data as unknown as BillingRegisterData;
}

export async function loadBillingDocument(
  api: DesktopApi,
  staff: StaffIdentity,
  documentId: string,
): Promise<BillingDocument> {
  if (!id(documentId)) {
    throw new ApiError("Invalid document reference.");
  }

  const data = await rpc(
    api,
    staff,
    "invoices",
    "gr_billing",
    "get",
    { id: documentId },
  );

  if (
    !validBillingDocument(data) ||
    data.id !== documentId
  ) {
    throw new ApiError(
      "The document could not be verified.",
    );
  }

  return data;
}

const billingWrites: BillingAction[] = [
  "configure",
  "save",
  "accept",
  "convert",
  "issue",
  "void",
  "apply_pos",
  "propose_payment",
  "review_payment",
];

export function isBillingMutation(
  value: unknown,
): value is BillingMutation {
  return (
    object(value) &&
    billingWrites.includes(value.action as BillingAction) &&
    object(value.payload) &&
    id(value.payload.requestKey)
  );
}

export async function saveBilling(
  api: DesktopApi,
  staff: StaffIdentity,
  mutation: BillingMutation,
): Promise<BillingDocument | { configured: true }> {
  if (!isBillingMutation(mutation)) {
    throw new ApiError(
      "Invalid billing operation.",
      422,
    );
  }

  const data = await rpc(
    api,
    staff,
    "invoices",
    "gr_billing",
    mutation.action,
    mutation.payload,
  );

  if (
    mutation.action === "configure" &&
    object(data) &&
    data.configured === true
  ) {
    return { configured: true };
  }

  if (!validBillingDocument(data)) {
    throw new ApiError(
      "Billing confirmation is incomplete. Retain the original request.",
    );
  }

  if (
    mutation.action !== "convert" &&
    mutation.payload.id &&
    mutation.payload.id !== data.id
  ) {
    throw new ApiError(
      "The returned document reference did not match.",
    );
  }

  return data;
}