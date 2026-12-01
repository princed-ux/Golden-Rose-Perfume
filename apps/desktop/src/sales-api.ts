import {
  ApiError,
  validateReceipt,
  type DesktopApi,
  type StaffIdentity,
} from "./api";

import {
  UUID,
  canViewModule,
  type PosReceipt,
} from "./domain";

import {
  isPaymentMethod,
} from "../../../src/lib/golden-rose/pos-payments";

import {
  calculateWholesaleOrder,
  type WholesaleLineInput,
} from "../../../src/lib/golden-rose/wholesale";

export const SALES_PAGE_SIZE = 30;
export const WHOLESALE_PAGE_SIZE = 50;
export const ENQUIRY_PAGE_SIZE = 25;

type JsonRecord = Record<string, unknown>;

export type WholesaleMethod =
  | "cash"
  | "bank_transfer"
  | "card";

export type EnquiryStatus =
  | "prepared"
  | "contacted"
  | "confirmed"
  | "cancelled";

export interface SalesRecord {
  saleId: string;
  saleNumber: number;
  createdAt: string;
  locationId: string;
  locationName: string;
  cashierId: string;
  currency: "NGN";
  method: string;
  customerName?: string | null;
  status: "completed";
  subtotalMinor: number;
  discountMinor: number;
  taxMinor: number;
  totalMinor: number;
  lineCount: number;
  units: number;
}

export interface Enquiry {
  id: string;
  reference: string;
  createdAt: string;
  updatedAt: string;
  status: EnquiryStatus;
  customerName: string;
  phone: string;
  email: string | null;
  delivery: string;
  totalMinor: number;
  currency: "NGN";
  items: {
    name: string;
    quantity: number;
    sizeMl: number | null;
    sku: string | null;
    priceMinor: number;
  }[];
}

export interface PageResult<T> {
  items: T[];
  hasMore: boolean;
}

export interface WholesaleLocation {
  id: string;
  name: string;
  code: string;
}

export interface WholesaleAccess {
  items: WholesaleLocation[];
  canSell: boolean;
  canDispatch: boolean;
}

export interface WholesalePackage {
  id: string;
  unitName: string;
  unitsPerPackage: number;
}

export interface WholesaleProduct {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  sizeMl: number | null;
  priceMinor: number;
  available: number;
  packages: WholesalePackage[];
}

export interface WholesaleOrder {
  id: string;
  location_id: string;
  business_name: string;
  contact: string;
  delivery_address: string;
  notes: string;
  created_at: string;
  dispatched_at: string | null;
  total_minor?: number;
  paid_minor?: number;
  balance_minor?: number;
}

export interface WholesaleSavedLine {
  order_id: string;
  line_id: string;
  variant_id: string;
  product_name: string;
  sku: string | null;
  unit_name: string;
  units_per_package: number;
  package_quantity: number;
  base_quantity: number;
  package_price_minor?: number;
  line_total_minor?: number;
}

export interface WholesalePayment {
  id: string;
  order_id: string;
  amount_minor: number;
  method: WholesaleMethod;
  reference: string;
  created_at: string;
}

export interface WholesaleDetails {
  order: WholesaleOrder;
  lines: WholesaleSavedLine[];
  payments: WholesalePayment[];
}

export interface CreateWholesaleInput {
  orderId: string;
  locationId: string;
  businessName: string;
  contact: string;
  deliveryAddress: string;
  notes: string;
  lines: WholesaleLineInput[];
  initialPaymentMinor: number;
  paymentMethod: WholesaleMethod | null;
  paymentReference: string;
  paymentConfirmed: boolean;
  dispatchNow: boolean;
}

export interface AdditionalPaymentInput {
  orderId: string;
  paymentId: string;
  amountMinor: number;
  method: WholesaleMethod;
  reference: string;
  confirmed: true;
}

export interface DispatchInput {
  orderId: string;
  dispatchId: string;
}

export type WholesaleMutation =
  | {
      action: "create";
      payload: CreateWholesaleInput;
    }
  | {
      action: "payment";
      payload: AdditionalPaymentInput;
    }
  | {
      action: "dispatch";
      payload: DispatchInput;
    };

/* =========================================================
   RESPONSE VALIDATION
   ========================================================= */

function record(value: unknown): value is JsonRecord {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

function id(value: unknown): value is string {
  return typeof value === "string" &&
    UUID.test(value);
}

function text(value: unknown): value is string {
  return typeof value === "string";
}

function nullableText(value: unknown) {
  return value === null || text(value);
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

function timestamp(value: unknown): value is string {
  return text(value) &&
    Number.isFinite(Date.parse(value));
}

function date(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const parsed = new Date(
    `${value}T00:00:00.000Z`,
  );

  return Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value;
}

export function isWholesaleMethod(
  value: unknown,
): value is WholesaleMethod {
  return (
    value === "cash" ||
    value === "bank_transfer" ||
    value === "card"
  );
}

export function isEnquiryStatus(
  value: unknown,
): value is EnquiryStatus {
  return (
    value === "prepared" ||
    value === "contacted" ||
    value === "confirmed" ||
    value === "cancelled"
  );
}

function validSale(
  value: unknown,
): value is SalesRecord {
  if (!record(value)) return false;

  return (
    id(value.saleId) &&
    integer(value.saleNumber, 1) &&
    timestamp(value.createdAt) &&
    id(value.locationId) &&
    id(value.cashierId) &&
    text(value.locationName) &&
    value.currency === "NGN" &&
    value.status === "completed" &&
    isPaymentMethod(value.method) &&
    (
      value.customerName === undefined ||
      nullableText(value.customerName)
    ) &&
    integer(value.subtotalMinor) &&
    integer(value.discountMinor) &&
    integer(value.taxMinor) &&
    integer(value.totalMinor) &&
    integer(value.lineCount) &&
    integer(value.units) &&
    value.discountMinor <= value.subtotalMinor &&
    value.totalMinor ===
      value.subtotalMinor -
      value.discountMinor +
      value.taxMinor
  );
}

function validEnquiry(
  value: unknown,
): value is Enquiry {
  if (!record(value)) return false;

  return (
    id(value.id) &&
    text(value.reference) &&
    timestamp(value.createdAt) &&
    timestamp(value.updatedAt) &&
    isEnquiryStatus(value.status) &&
    text(value.customerName) &&
    text(value.phone) &&
    nullableText(value.email) &&
    text(value.delivery) &&
    value.currency === "NGN" &&
    integer(value.totalMinor) &&
    Array.isArray(value.items) &&
    value.items.every(item =>
      record(item) &&
      text(item.name) &&
      integer(item.quantity, 1) &&
      integer(item.priceMinor) &&
      nullableText(item.sku) &&
      (
        item.sizeMl === null ||
        (
          typeof item.sizeMl === "number" &&
          Number.isFinite(item.sizeMl) &&
          item.sizeMl > 0
        )
      ),
    )
  );
}

function validLocation(
  value: unknown,
): value is WholesaleLocation {
  return (
    record(value) &&
    id(value.id) &&
    text(value.name) &&
    text(value.code)
  );
}

function validProduct(
  value: unknown,
): value is WholesaleProduct {
  return (
    record(value) &&
    id(value.id) &&
    text(value.name) &&
    nullableText(value.sku) &&
    nullableText(value.barcode) &&
    integer(value.priceMinor, 1) &&
    integer(value.available) &&
    (
      value.sizeMl === null ||
      (
        typeof value.sizeMl === "number" &&
        Number.isFinite(value.sizeMl) &&
        value.sizeMl > 0
      )
    ) &&
    Array.isArray(value.packages) &&
    value.packages.every(item =>
      record(item) &&
      id(item.id) &&
      text(item.unitName) &&
      integer(
        item.unitsPerPackage,
        2,
        100000,
      ),
    )
  );
}

function validOrder(
  value: unknown,
): value is WholesaleOrder {
  if (!record(value)) return false;

  const baseValid =
    id(value.id) &&
    id(value.location_id) &&
    text(value.business_name) &&
    text(value.contact) &&
    text(value.delivery_address) &&
    text(value.notes) &&
    timestamp(value.created_at) &&
    (
      value.dispatched_at === null ||
      timestamp(value.dispatched_at)
    );

  if (!baseValid) return false;

  const financial =
    value.total_minor !== undefined ||
    value.paid_minor !== undefined ||
    value.balance_minor !== undefined;

  if (!financial) return true;

  return (
    integer(value.total_minor, 1) &&
    integer(value.paid_minor) &&
    integer(value.balance_minor) &&
    value.paid_minor <= value.total_minor &&
    value.balance_minor ===
      value.total_minor - value.paid_minor
  );
}

function validLine(
  value: unknown,
): value is WholesaleSavedLine {
  if (
    !record(value) ||
    !id(value.order_id) ||
    !id(value.line_id) ||
    !id(value.variant_id) ||
    !text(value.product_name) ||
    !nullableText(value.sku) ||
    !text(value.unit_name) ||
    !integer(value.units_per_package, 1) ||
    !integer(value.package_quantity, 1) ||
    !integer(value.base_quantity, 1) ||
    value.base_quantity !==
      value.units_per_package * value.package_quantity
  ) {
    return false;
  }

  if (
    value.package_price_minor === undefined &&
    value.line_total_minor === undefined
  ) {
    return true;
  }

  return (
    integer(value.package_price_minor, 1) &&
    integer(value.line_total_minor, 1) &&
    value.line_total_minor ===
      value.package_price_minor *
      value.package_quantity
  );
}

function validPayment(
  value: unknown,
): value is WholesalePayment {
  return (
    record(value) &&
    id(value.id) &&
    id(value.order_id) &&
    integer(value.amount_minor, 1) &&
    isWholesaleMethod(value.method) &&
    text(value.reference) &&
    timestamp(value.created_at)
  );
}

/* =========================================================
   ACTIVE STAFF VERIFICATION
   ========================================================= */

async function verifyStaff(
  api: DesktopApi,
  staff: StaffIdentity,
  orders = false,
) {
  const access = await api.verify();

  if (
    access.kind !== "staff" ||
    access.staff.id !== staff.id ||
    access.staff.role !== staff.role ||
    (
      orders &&
      !canViewModule(staff.role, "orders")
    )
  ) {
    throw new ApiError(
      "Your current staff session does not authorize this operation.",
      403,
    );
  }
}

function rpcFailure(error: {
  code?: string;
  message?: string;
}) {
  const permittedCodes = [
    "42501",
    "22023",
    "23505",
    "P0002",
    "GR403",
    "GR409",
    "GR422",
  ];

  if (
    error.code &&
    permittedCodes.includes(error.code)
  ) {
    return new ApiError(
      error.message?.slice(0, 250) ||
        "The operation was rejected.",
      error.code === "42501" ||
      error.code === "GR403"
        ? 403
        : 422,
    );
  }

  return new ApiError(
    "The business service could not confirm the request. Check the connection and retry.",
  );
}

function parsePage<T>(
  value: unknown,
  validate: (item: unknown) => item is T,
  limit: number,
): PageResult<T> {
  if (
    !record(value) ||
    !Array.isArray(value.items) ||
    value.items.length > limit ||
    !value.items.every(validate) ||
    typeof value.hasMore !== "boolean"
  ) {
    throw new ApiError(
      "The business records could not be verified.",
    );
  }

  return {
    items: value.items,
    hasMore: value.hasMore,
  };
}

/* =========================================================
   COMPLETED POS SALES
   ========================================================= */

export async function loadSales(
  api: DesktopApi,
  staff: StaffIdentity,
  filters: {
    search: string;
    from: string;
    to: string;
    offset: number;
  },
): Promise<PageResult<SalesRecord>> {
  await verifyStaff(api, staff, true);

  if (
    !integer(filters.offset, 0, 10000) ||
    (filters.from && !date(filters.from)) ||
    (filters.to && !date(filters.to)) ||
    (
      filters.from &&
      filters.to &&
      filters.from > filters.to
    )
  ) {
    throw new ApiError(
      "Check the selected sales dates and page.",
    );
  }

  const search = filters.search.trim().slice(0, 100);

  const normalized =
    /^GR-0*\d+$/i.test(search)
      ? search.replace(/^GR-0*/i, "") || "0"
      : search;

  const result = await api.edge<unknown>(
    "sales-history",
    new URLSearchParams({
      view: "list",
      search: normalized,
      from: filters.from,
      to: filters.to,
      offset: String(filters.offset),
      limit: String(SALES_PAGE_SIZE),
    }),
  );

  if (!record(result) || result.ok !== true) {
    throw new ApiError(
      "Sales history is unavailable.",
    );
  }

  return parsePage(
    result,
    validSale,
    SALES_PAGE_SIZE,
  );
}

/* =========================================================
   RECORDED POS RECEIPTS
   ========================================================= */

export async function loadSalesReceipt(
  api: DesktopApi,
  staff: StaffIdentity,
  saleId: string,
): Promise<PosReceipt> {
  await verifyStaff(api, staff, true);

  if (!UUID.test(saleId)) {
    throw new ApiError("Invalid receipt reference.");
  }

  const result = await api.edge<unknown>(
    "sales-history",
    new URLSearchParams({
      view: "receipt",
      saleId,
    }),
  );

  if (
    !record(result) ||
    result.ok !== true ||
    !record(result.receipt)
  ) {
    throw new ApiError(
      "The saved receipt could not be retrieved.",
    );
  }

  const receipt =
    result.receipt as unknown as PosReceipt;

  if (
    !validateReceipt(receipt) ||
    receipt.saleId !== saleId ||
    !integer(receipt.saleNumber, 1) ||
    !timestamp(receipt.createdAt) ||
    !text(receipt.locationName) ||
    !id(receipt.cashierId) ||
    receipt.items.reduce(
      (sum, item) => sum + item.lineTotalMinor,
      0,
    ) !== receipt.subtotalMinor
  ) {
    throw new ApiError(
      "Receipt totals could not be verified.",
    );
  }

  return receipt;
}

/* =========================================================
   WHATSAPP CUSTOMER ENQUIRIES
   ========================================================= */

export async function loadEnquiries(
  api: DesktopApi,
  staff: StaffIdentity,
  status: EnquiryStatus | "all",
  offset: number,
): Promise<PageResult<Enquiry>> {
  await verifyStaff(api, staff, true);

  if (
    !integer(offset, 0, 99975) ||
    (
      status !== "all" &&
      !isEnquiryStatus(status)
    )
  ) {
    throw new ApiError(
      "Invalid enquiry filters.",
    );
  }

  const { data, error } = await api.auth
    .rpc("gr_whatsapp_enquiry_staff", {
      p_limit: ENQUIRY_PAGE_SIZE,
      p_offset: offset,
      p_status: status,
    })
    .abortSignal(
      AbortSignal.timeout(20000),
    );

  if (error) throw rpcFailure(error);

  return parsePage(
    data,
    validEnquiry,
    ENQUIRY_PAGE_SIZE,
  );
}

export async function changeEnquiryStatus(
  api: DesktopApi,
  staff: StaffIdentity,
  enquiryId: string,
  status: Exclude<EnquiryStatus, "prepared">,
): Promise<void> {
  await verifyStaff(api, staff, true);

  if (
    !UUID.test(enquiryId) ||
    !["contacted", "confirmed", "cancelled"].includes(status)
  ) {
    throw new ApiError(
      "Invalid enquiry status change.",
    );
  }

  const { data, error } = await api.auth
    .rpc("gr_whatsapp_enquiry_update", {
      p_id: enquiryId,
      p_status: status,
    })
    .abortSignal(
      AbortSignal.timeout(20000),
    );

  if (error) throw rpcFailure(error);

  if (!record(data) || data.status !== status) {
    throw new ApiError(
      "The status change could not be confirmed. Refresh the enquiry.",
    );
  }
}

/* =========================================================
   WHOLESALE SERVICE
   ========================================================= */

async function wholesale(
  api: DesktopApi,
  staff: StaffIdentity,
  action: string,
  payload: object = {},
): Promise<JsonRecord> {
  await verifyStaff(api, staff);

  const { data, error } = await api.auth
    .rpc("gr_wholesale", {
      p_action: action,
      p_payload: payload,
    })
    .abortSignal(
      AbortSignal.timeout(25000),
    );

  if (error) throw rpcFailure(error);

  if (!record(data) || data.ok !== true) {
    throw new ApiError(
      "Wholesale confirmation could not be verified.",
    );
  }

  return data;
}

export async function loadWholesaleAccess(
  api: DesktopApi,
  staff: StaffIdentity,
): Promise<WholesaleAccess> {
  const result = await wholesale(
    api,
    staff,
    "locations",
  );

  if (
    !Array.isArray(result.items) ||
    !result.items.every(validLocation) ||
    typeof result.canSell !== "boolean" ||
    typeof result.canDispatch !== "boolean"
  ) {
    throw new ApiError(
      "Selling locations and permissions could not be verified.",
    );
  }

  return {
    items: result.items,
    canSell: result.canSell,
    canDispatch: result.canDispatch,
  };
}

export async function loadWholesaleProducts(
  api: DesktopApi,
  staff: StaffIdentity,
  locationId: string,
  search: string,
  offset: number,
): Promise<PageResult<WholesaleProduct>> {
  if (
    !UUID.test(locationId) ||
    !integer(offset, 0, 10000)
  ) {
    throw new ApiError(
      "Select a valid wholesale location.",
    );
  }

  const result = await wholesale(
    api,
    staff,
    "catalogue",
    {
      locationId,
      search: search.trim().slice(0, 100),
      offset,
    },
  );

  return parsePage(
    result,
    validProduct,
    WHOLESALE_PAGE_SIZE,
  );
}

export async function loadWholesaleOrders(
  api: DesktopApi,
  staff: StaffIdentity,
  locationId: string,
  search: string,
  offset: number,
): Promise<PageResult<WholesaleOrder>> {
  if (
    (locationId && !UUID.test(locationId)) ||
    !integer(offset, 0, 10000)
  ) {
    throw new ApiError(
      "Invalid wholesale order filters.",
    );
  }

  const result = await wholesale(
    api,
    staff,
    "list",
    {
      locationId: locationId || null,
      search: search.trim().slice(0, 100),
      offset,
    },
  );

  return parsePage(
    result,
    validOrder,
    WHOLESALE_PAGE_SIZE,
  );
}

/* =========================================================
   WHOLESALE ORDER DETAIL VALIDATION
   ========================================================= */

function parseDetails(
  result: JsonRecord,
  orderId: string,
): WholesaleDetails {
  if (
    !validOrder(result.order) ||
    result.order.id !== orderId ||
    !Array.isArray(result.lines) ||
    result.lines.length < 1 ||
    result.lines.length > 100 ||
    !result.lines.every(validLine) ||
    !Array.isArray(result.payments) ||
    !result.payments.every(validPayment)
  ) {
    throw new ApiError(
      "Wholesale order details could not be verified.",
    );
  }

  const order = result.order;
  const lines = result.lines;
  const payments = result.payments;

  if (
    lines.some(line => line.order_id !== orderId) ||
    payments.some(payment => payment.order_id !== orderId) ||
    new Set(
      lines.map(line => line.line_id),
    ).size !== lines.length
  ) {
    throw new ApiError(
      "Unexpected wholesale record references.",
    );
  }

  if (order.total_minor !== undefined) {
    if (
      lines.some(
        line => line.line_total_minor === undefined,
      ) ||
      lines.reduce(
        (sum, line) =>
          sum + (line.line_total_minor ?? 0),
        0,
      ) !== order.total_minor ||
      payments.reduce(
        (sum, payment) =>
          sum + payment.amount_minor,
        0,
      ) !== order.paid_minor
    ) {
      throw new ApiError(
        "Wholesale financial totals do not reconcile.",
      );
    }

  } else if (
    payments.length > 0 ||
    lines.some(
      line =>
        line.line_total_minor !== undefined ||
        line.package_price_minor !== undefined,
    )
  ) {
    throw new ApiError(
      "Unexpected financial information in dispatch records.",
    );
  }

  return {
    order,
    lines,
    payments,
  };
}

export async function loadWholesaleDetails(
  api: DesktopApi,
  staff: StaffIdentity,
  orderId: string,
): Promise<WholesaleDetails> {
  if (!UUID.test(orderId)) {
    throw new ApiError(
      "Invalid wholesale order reference.",
    );
  }

  const result = await wholesale(
    api,
    staff,
    "detail",
    { orderId },
  );

  return parseDetails(result, orderId);
}

/* =========================================================
   PERSISTENT MUTATION VALIDATION
   ========================================================= */

export function isWholesaleMutation(
  value: unknown,
): value is WholesaleMutation {
  if (
    !record(value) ||
    !record(value.payload)
  ) {
    return false;
  }

  const payload = value.payload;

  if (!id(payload.orderId)) return false;

  if (value.action === "dispatch") {
    return id(payload.dispatchId);
  }

  if (value.action === "payment") {
    return (
      id(payload.paymentId) &&
      integer(payload.amountMinor, 1) &&
      isWholesaleMethod(payload.method) &&
      text(payload.reference) &&
      payload.reference.length <= 120 &&
      payload.confirmed === true
    );
  }

  if (value.action !== "create") return false;

  if (
    !id(payload.locationId) ||
    !text(payload.businessName) ||
    payload.businessName.trim().length < 2 ||
    payload.businessName.length > 180 ||
    !text(payload.contact) ||
    payload.contact.length > 254 ||
    !text(payload.deliveryAddress) ||
    payload.deliveryAddress.length > 500 ||
    !text(payload.notes) ||
    payload.notes.length > 1000 ||
    !Array.isArray(payload.lines) ||
    !integer(payload.initialPaymentMinor) ||
    !text(payload.paymentReference) ||
    payload.paymentReference.length > 120 ||
    typeof payload.paymentConfirmed !== "boolean" ||
    typeof payload.dispatchNow !== "boolean"
  ) {
    return false;
  }

  try {
    const calculated = calculateWholesaleOrder(
      payload.lines as WholesaleLineInput[],
    );

    return (
      calculated.stockRequired.every(
        item => item.quantity <= 1000000,
      ) &&
      payload.initialPaymentMinor <= calculated.totalMinor &&
      (
        payload.initialPaymentMinor === 0
          ? payload.paymentMethod === null
          : isWholesaleMethod(payload.paymentMethod) &&
            payload.paymentConfirmed
      )
    );
  } catch {
    return false;
  }
}

/* =========================================================
   CREATE SALE / PAYMENT / DISPATCH

   Original identifiers and payloads are retained by
   the desktop recovery hook for safe retries.
   ========================================================= */

export async function saveWholesale(
  api: DesktopApi,
  staff: StaffIdentity,
  mutation: WholesaleMutation,
): Promise<WholesaleDetails> {
  if (!isWholesaleMutation(mutation)) {
    throw new ApiError(
      "Check the wholesale transaction details.",
      422,
    );
  }

  const result = await wholesale(
    api,
    staff,
    mutation.action,
    mutation.payload,
  );

  const details = parseDetails(
    result,
    mutation.payload.orderId,
  );

  if (
    mutation.action === "dispatch" &&
    !details.order.dispatched_at
  ) {
    throw new ApiError(
      "Dispatch has not been confirmed. Retry the original reference.",
    );
  }

  if (
    mutation.action === "payment" &&
    !details.payments.some(
      payment =>
        payment.id === mutation.payload.paymentId &&
        payment.amount_minor === mutation.payload.amountMinor,
    )
  ) {
    throw new ApiError(
      "Payment confirmation is incomplete. Retry the original reference.",
    );
  }

  return details;
}