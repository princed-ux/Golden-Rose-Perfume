import {
  UUID,
  canManageStockSetup,
  canReceiveStock,
  isStockReceipt,
  type Location,
  type StockBalance,
  type StockReceipt,
} from "../../../src/lib/golden-rose/contracts";

import {
  type CatalogueCommand,
  type CataloguePublication,
  type ManagedCatalogue,
  type ManagedProduct,
  type ManagedVariant,
} from "../../../src/lib/golden-rose/catalogue-management";

import {
  canViewModule,
} from "../../../src/domain/permissions";

import {
  ApiError,
  type DesktopApi,
  type StaffIdentity,
} from "./api";

export const STOCK_PAGE_SIZE = 50;

export type InventoryRow = StockBalance & {
  productId: string;
  barcode: string | null;
  active: boolean;
};

export interface InventoryPage {
  items: InventoryRow[];
  locations: Location[];
  hasNext: boolean;
}

export interface InventorySummary {
  activeProducts: number;
  availableUnits: number;
  physicalOnHand: number;
  reservedUnits: number;
  lowRecordedRows: number;
  missingBalanceRows: number;
  activeStores: number;
}

export interface CatalogueMutation {
  action: CatalogueCommand;
  payload: Record<string, unknown>;
}

/* =========================================================
   RESPONSE VALIDATION
   ========================================================= */

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(
    value &&
    typeof value === "object" &&
    !Array.isArray(value),
  );
}

function id(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

function count(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function nullableText(value: unknown): boolean {
  return value === null || typeof value === "string";
}

function nullableSize(value: unknown): boolean {
  return (
    value === null ||
    (
      typeof value === "number" &&
      Number.isFinite(value) &&
      value > 0
    )
  );
}

function validVariant(value: unknown): value is ManagedVariant {
  return (
    record(value) &&
    id(value.variantId) &&
    nullableText(value.name) &&
    nullableText(value.concentration) &&
    nullableText(value.sku) &&
    nullableText(value.barcode) &&
    nullableSize(value.sizeMl) &&
    count(value.priceMinor) &&
    typeof value.currency === "string" &&
    /^[A-Z]{3}$/.test(value.currency) &&
    typeof value.active === "boolean"
  );
}

function validProduct(value: unknown): value is ManagedProduct {
  return (
    record(value) &&
    id(value.productId) &&
    typeof value.name === "string" &&
    typeof value.slug === "string" &&
    nullableText(value.brand) &&
    nullableText(value.category) &&
    nullableText(value.description) &&
    typeof value.active === "boolean" &&
    typeof value.published === "boolean" &&
    typeof value.revision === "string" &&
    Number.isFinite(Date.parse(value.revision)) &&
    Array.isArray(value.variants) &&
    value.variants.every(validVariant)
  );
}

function validCatalogue(value: unknown): value is ManagedCatalogue {
  if (!record(value)) return false;

  const overview = value.overview;

  return (
    Array.isArray(value.items) &&
    value.items.every(validProduct) &&
    count(value.page) &&
    value.page >= 1 &&
    count(value.pageCount) &&
    value.pageCount >= value.page &&
    count(value.total) &&
    record(overview) &&
    count(overview.totalProducts) &&
    count(overview.publishedProducts) &&
    count(overview.draftProducts) &&
    count(overview.barcodedVariants)
  );
}

function validLocation(value: unknown): value is Location {
  return (
    record(value) &&
    id(value.id) &&
    typeof value.name === "string" &&
    typeof value.code === "string" &&
    typeof value.active === "boolean" &&
    ["store", "stockroom", "warehouse"].includes(
      String(value.type),
    )
  );
}

function validStockRow(value: unknown): value is InventoryRow {
  return (
    record(value) &&
    id(value.productId) &&
    id(value.variantId) &&
    id(value.locationId) &&
    typeof value.locationName === "string" &&
    typeof value.name === "string" &&
    nullableText(value.sku) &&
    nullableText(value.barcode) &&
    nullableSize(value.sizeMl) &&
    typeof value.active === "boolean" &&
    count(value.onHand) &&
    count(value.reserved) &&
    count(value.available) &&
    value.available === value.onHand - value.reserved
  );
}

function validSummary(value: unknown): value is InventorySummary {
  return (
    record(value) &&
    [
      "activeProducts",
      "availableUnits",
      "physicalOnHand",
      "reservedUnits",
      "lowRecordedRows",
      "missingBalanceRows",
      "activeStores",
    ].every(key => count(value[key]))
  );
}

export function isCatalogueMutation(
  value: unknown,
): value is CatalogueMutation {
  if (!record(value) || !record(value.payload)) {
    return false;
  }

  const action = value.action;
  const payload = value.payload;

  return (
    (
      action === "create" ||
      action === "details" ||
      action === "variant" ||
      action === "publication"
    ) &&
    id(payload.requestId) &&
    (
      action === "create" ||
      (
        id(payload.productId) &&
        typeof payload.revision === "string"
      )
    )
  );
}

/* =========================================================
   ACTIVE STAFF VERIFICATION
   ========================================================= */

async function requireAccess(
  api: DesktopApi,
  staff: StaffIdentity,
  module: "products" | "inventory",
  operation: "read" | "write" = "read",
) {
  const access = await api.verify();

  if (
    access.kind !== "staff" ||
    access.staff.id !== staff.id ||
    access.staff.role !== staff.role ||
    !canViewModule(access.staff.role, module)
  ) {
    throw new ApiError(
      "Your current staff account cannot access this module.",
      403,
    );
  }

  if (operation === "write") {
    const permitted =
      module === "products"
        ? canManageStockSetup(access.staff.role)
        : canReceiveStock(access.staff.role);

    if (!permitted) {
      throw new ApiError(
        "Your role does not permit this operation.",
        403,
      );
    }
  }
}

function catalogueError(error: {
  code?: string;
  message?: string;
}) {
  if (
    error.code &&
    ["GR403", "GR404", "GR409", "GR422"].includes(error.code)
  ) {
    return new ApiError(
      error.message?.slice(0, 250) ||
        "The catalogue rejected this operation.",
      error.code === "GR403"
        ? 403
        : error.code === "GR404"
          ? 404
          : error.code === "GR409"
            ? 409
            : 422,
    );
  }

  return new ApiError(
    "The catalogue service could not confirm the request. Refresh or retry the same operation.",
  );
}

/* =========================================================
   COMPLETE CATALOGUE SEARCH
   ========================================================= */

export async function loadCatalogue(
  api: DesktopApi,
  staff: StaffIdentity,
  search = "",
  publication: CataloguePublication = "all",
  page = 1,
): Promise<ManagedCatalogue> {
  await requireAccess(api, staff, "products");

  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    page > 999999
  ) {
    throw new ApiError("Invalid catalogue page.");
  }

  const { data, error } = await api.auth
    .rpc("gr_manage_catalogue", {
      p_action: "list",
      p_payload: {
        search: search.trim().slice(0, 80),
        publication,
        page,
      },
    })
    .abortSignal(AbortSignal.timeout(20_000));

  if (error) throw catalogueError(error);

  if (!validCatalogue(data)) {
    throw new ApiError(
      "The catalogue returned an invalid response.",
    );
  }

  return data;
}

/* =========================================================
   PRODUCT DETAILS
   ========================================================= */

export async function loadProduct(
  api: DesktopApi,
  staff: StaffIdentity,
  productId: string,
): Promise<ManagedProduct> {
  await requireAccess(api, staff, "products");

  if (!UUID.test(productId)) {
    throw new ApiError("Invalid product selection.");
  }

  const { data, error } = await api.auth
    .rpc("gr_manage_catalogue", {
      p_action: "get",
      p_payload: { productId },
    })
    .abortSignal(AbortSignal.timeout(20_000));

  if (error) throw catalogueError(error);

  if (!validProduct(data) || data.productId !== productId) {
    throw new ApiError(
      "Product details could not be verified.",
    );
  }

  return data;
}

/* =========================================================
   CREATE, EDIT, VARIANTS AND PUBLICATION
   ========================================================= */

export async function saveCatalogue(
  api: DesktopApi,
  staff: StaffIdentity,
  mutation: CatalogueMutation,
): Promise<ManagedProduct> {
  await requireAccess(api, staff, "products", "write");

  if (!isCatalogueMutation(mutation)) {
    throw new ApiError("Invalid saved product operation.");
  }

  const { data, error } = await api.auth
    .rpc("gr_manage_catalogue", {
      p_action: mutation.action,
      p_payload: mutation.payload,
    })
    .abortSignal(AbortSignal.timeout(25_000));

  if (error) throw catalogueError(error);

  if (
    !validProduct(data) ||
    (
      mutation.action !== "create" &&
      data.productId !== mutation.payload.productId
    )
  ) {
    throw new ApiError(
      "Product confirmation is incomplete. Retry the same saved request.",
    );
  }

  return data;
}

/* =========================================================
   LIVE STOCK BALANCES
   ========================================================= */

export async function loadInventory(
  api: DesktopApi,
  staff: StaffIdentity,
  offset = 0,
): Promise<InventoryPage> {
  await requireAccess(api, staff, "inventory");

  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset > 1_000_000
  ) {
    throw new ApiError("Invalid stock page.");
  }

  const result = await api.edge<unknown>(
    "inventory-admin",
    new URLSearchParams({
      view: "inventory",
      limit: String(STOCK_PAGE_SIZE),
      offset: String(offset),
    }),
  );

  if (
    !record(result) ||
    !Array.isArray(result.items) ||
    !result.items.every(validStockRow) ||
    !Array.isArray(result.locations) ||
    !result.locations.every(validLocation)
  ) {
    throw new ApiError(
      "The inventory service returned invalid stock data.",
    );
  }

  return {
    items: result.items,
    locations: result.locations,
    hasNext:
      result.items.length === STOCK_PAGE_SIZE &&
      offset + STOCK_PAGE_SIZE <= 1_000_000,
  };
}

/* =========================================================
   DATABASE-WIDE INVENTORY SUMMARY
   ========================================================= */

export async function loadInventorySummary(
  api: DesktopApi,
  staff: StaffIdentity,
): Promise<InventorySummary> {
  await requireAccess(api, staff, "inventory");

  const { data, error } = await api.auth
    .rpc("gr_workspace_inventory_summary")
    .abortSignal(AbortSignal.timeout(20_000));

  if (error || !validSummary(data)) {
    throw new ApiError(
      "The inventory summary could not be verified.",
    );
  }

  return data;
}

/* =========================================================
   STOCK RECEIVING

   The existing protected Edge Function performs the
   actual atomic inventory update and idempotency check.
   ========================================================= */

export async function receiveInventory(
  api: DesktopApi,
  staff: StaffIdentity,
  receipt: StockReceipt,
): Promise<string> {
  await requireAccess(api, staff, "inventory", "write");

  if (!isStockReceipt(receipt)) {
    throw new ApiError(
      "Invalid stock receipt.",
      422,
    );
  }

  const result = await api.edge<{
    movementId: string;
  }>(
    "inventory-receive",
    undefined,
    receipt,
  );

  if (!UUID.test(result.movementId ?? "")) {
    throw new ApiError(
      "Receiving confirmation is incomplete. Retry using the same receipt reference.",
    );
  }

  return result.movementId;
}