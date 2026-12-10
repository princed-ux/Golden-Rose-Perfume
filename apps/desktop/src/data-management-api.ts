
import {
  ApiError,
  type DesktopApi,
  type StaffIdentity,
} from "./api";

import {
  canViewModule,
} from "../../../src/domain/permissions";

import {
  catalogueFilters,
  type CataloguePublication,
} from "../../../src/lib/golden-rose/catalogue-management";

import {
  catalogueCsv,
  catalogueExportRows,
  IncompleteCatalogueError,
} from "../../../src/lib/golden-rose/catalogue-export";

/* =========================================================
   GOLDEN ROSE PERFUME
   DESKTOP DATA MANAGEMENT SERVICE

   Authoritative catalogue source:
   inventory-admin Edge Function.

   Shared export implementation:
   src/lib/golden-rose/catalogue-export.ts

   No service-role credentials.
   No direct database table access.
   No catalogue mutations.
   ========================================================= */

const PAGE_SIZE = 100;

const MAX_OFFSET = 1_000_000;

export type ExportFormat =
  | "csv"
  | "json";

export interface CatalogueExportOptions {
  search: string;

  publication: CataloguePublication;

  format: ExportFormat;
}

export interface ExportProgress {
  pages: number;

  records: number;
}

export interface CatalogueExportResult {
  filename: string;

  contentType: string;

  content: string;

  products: number;

  variants: number;

  rows: number;

  generatedAt: string;
}

export type MigrationDestination =
  | "catalogue"
  | "odoo";

/* =========================================================
   ACTIVE EMPLOYEE AUTHORIZATION
   ========================================================= */

export async function requireDataManagementAccess(
  api: DesktopApi,
  staff: StaffIdentity,
  ownerOnly = false,
): Promise<StaffIdentity> {
  const access =
    await api.verify();

  if (
    access.kind !== "staff" ||
    access.staff.id !== staff.id ||
    access.staff.role !== staff.role ||
    !canViewModule(
      access.staff.role,
      "products",
    )
  ) {
    throw new ApiError(
      "Your current employee account is not authorized to access catalogue data.",

      403,
    );
  }

  if (
    ownerOnly &&
    access.staff.role !== "owner"
  ) {
    throw new ApiError(
      "Only the active business owner can access migration tools.",

      403,
    );
  }

  return access.staff;
}

/* =========================================================
   EXPORT OPTION VALIDATION
   ========================================================= */

function validateOptions(
  options: CatalogueExportOptions,
) {
  if (
    options.format !== "csv" &&
    options.format !== "json"
  ) {
    throw new ApiError(
      "Select CSV or JSON as the export format.",
      400,
    );
  }

  if (
    ![
      "all",
      "published",
      "draft",
    ].includes(options.publication)
  ) {
    throw new ApiError(
      "Select a valid publication status.",
      400,
    );
  }

  return catalogueFilters(
    options.search,
    options.publication,
  );
}

/* =========================================================
   REQUEST CANCELLATION

   The existing DesktopApi applies its own
   network timeout to every request.

   Cancellation prevents additional pages
   from being requested and prevents any
   incomplete export from being downloaded.
   ========================================================= */

function checkCancelled(
  signal?: AbortSignal,
) {
  if (signal?.aborted) {
    throw new DOMException(
      "Catalogue export cancelled.",
      "AbortError",
    );
  }
}

/* =========================================================
   VALIDATE CATALOGUE PAGE
   ========================================================= */

function pageItems(
  response: unknown,
): unknown[] {
  if (
    !response ||
    typeof response !== "object" ||
    Array.isArray(response)
  ) {
    throw new IncompleteCatalogueError();
  }

  const data =
    response as Record<
      string,
      unknown
    >;

  if (
    data.ok !== true ||
    !Array.isArray(data.items) ||
    data.items.length > PAGE_SIZE
  ) {
    throw new IncompleteCatalogueError();
  }

  return data.items;
}

/* =========================================================
   AUTHORIZED CATALOGUE PAGINATION

   Match the existing website export's
   pagination contract.

   Never silently return a partial export.

   Duplicate or conflicting products and
   variants are independently checked by
   the shared catalogue export implementation.
   ========================================================= */

async function* desktopCataloguePages(
  api: DesktopApi,
  staff: StaffIdentity,
  signal?: AbortSignal,
  onProgress?: (
    progress: ExportProgress,
  ) => void,
): AsyncGenerator<readonly unknown[]> {
  checkCancelled(signal);

  await requireDataManagementAccess(
    api,
    staff,
  );

  checkCancelled(signal);

  let pages = 0;

  let records = 0;

  let previousPage = "";

  for (
    let offset = 0;
    offset <= MAX_OFFSET;
    offset += PAGE_SIZE
  ) {
    checkCancelled(signal);

    const params =
      new URLSearchParams({
        view: "products",

        limit: String(
          PAGE_SIZE,
        ),

        offset: String(
          offset,
        ),
      });

    const response =
      await api.edge<unknown>(
        "inventory-admin",
        params,
      );

    checkCancelled(signal);

    const items =
      pageItems(response);

    /*
     * Reject an unexpectedly repeated
     * nonempty page instead of continuing
     * indefinitely against a broken endpoint.
     */

    const fingerprint =
      JSON.stringify(items);

    if (
      items.length > 0 &&
      fingerprint === previousPage
    ) {
      throw new ApiError(
        "The catalogue service returned a repeated page. No incomplete export has been created.",
        502,
      );
    }

    previousPage = fingerprint;

    pages += 1;

    records += items.length;

    onProgress?.({
      pages,
      records,
    });

    yield items;

    if (
      items.length < PAGE_SIZE
    ) {
      return;
    }
  }

  throw new ApiError(
    "The catalogue exceeds the supported export pagination limit. No incomplete file has been created.",

    502,
  );
}

/* =========================================================
   EXPORT TIMESTAMP

   Use the business timezone for readable
   export filenames.
   ========================================================= */

function exportTimestamp(
  date: Date,
): string {
  const parts =
    new Intl.DateTimeFormat(
      "en-GB",
      {
        timeZone:
          "Africa/Lagos",

        year:
          "numeric",

        month:
          "2-digit",

        day:
          "2-digit",

        hour:
          "2-digit",

        minute:
          "2-digit",

        second:
          "2-digit",

        hourCycle:
          "h23",
      },
    ).formatToParts(date);

  function part(
    type: Intl.DateTimeFormatPartTypes,
  ) {
    return (
      parts.find(
        item =>
          item.type === type,
      )?.value ?? "00"
    );
  }

  return [
    part("year"),
    part("month"),
    part("day"),
  ].join("-") +
    "_" +
    [
      part("hour"),
      part("minute"),
      part("second"),
    ].join("-");
}

/* =========================================================
   COMPLETE CATALOGUE EXPORT

   All prices remain integer minor units
   exactly as recorded by the backend.

   SKU and barcode values remain strings.

   The shared CSV implementation protects
   spreadsheet cells from formula injection.
   ========================================================= */

export async function exportDesktopCatalogue(
  api: DesktopApi,
  staff: StaffIdentity,
  options: CatalogueExportOptions,
  signal?: AbortSignal,
  onProgress?: (
    progress: ExportProgress,
  ) => void,
): Promise<CatalogueExportResult> {
  const filters =
    validateOptions(options);

  checkCancelled(signal);

  const rows =
    await catalogueExportRows(
      desktopCataloguePages(
        api,
        staff,
        signal,
        onProgress,
      ),

      filters,
    );

  checkCancelled(signal);

  /*
   * Reverify staff identity before
   * releasing the completed export.
   */

  await requireDataManagementAccess(
    api,
    staff,
  );

  checkCancelled(signal);

  if (!rows.length) {
    throw new ApiError(
      "No catalogue products match the selected export filters.",

      404,
    );
  }

  const productIds =
    new Set(
      rows
        .map(row =>
          row.product_id,
        )
        .filter(
          value =>
            typeof value ===
            "string",
        ),
    );

  const variantIds =
    new Set(
      rows
        .map(row =>
          row.variant_id,
        )
        .filter(
          value =>
            typeof value ===
            "string",
        ),
    );

  const generatedAt =
    new Date();

  const timestamp =
    exportTimestamp(
      generatedAt,
    );

  const filename =
    [
      "golden-rose-catalogue",

      filters.publication,

      timestamp,
    ].join("-") +
    "." +
    options.format;

  const content =
    options.format === "csv"
      ? catalogueCsv(rows)
      : JSON.stringify(
          rows,
          null,
          2,
        ) + "\n";

  checkCancelled(signal);

  return {
    filename,

    contentType:
      options.format === "csv"
        ? "text/csv;charset=utf-8"
        : "application/json;charset=utf-8",

    content,

    products:
      productIds.size,

    variants:
      variantIds.size,

    rows:
      rows.length,

    generatedAt:
      generatedAt.toISOString(),
  };
}

/* =========================================================
   SAFE LOCAL FILE DOWNLOAD

   A completed export is downloaded through
   the browser/Electron download mechanism.

   No arbitrary filesystem privileges
   are required.

   Creating the download does not prove
   the employee completed the Save dialog.
   ========================================================= */

export function downloadCatalogueExport(
  result: CatalogueExportResult,
) {
  if (
    !result.content ||
    !result.filename ||
    !/^golden-rose-catalogue-[a-z0-9_-]+\.(csv|json)$/i
      .test(result.filename)
  ) {
    throw new Error(
      "The completed export file is invalid.",
    );
  }

  const blob =
    new Blob(
      [result.content],

      {
        type:
          result.contentType,
      },
    );

  const objectUrl =
    URL.createObjectURL(blob);

  const anchor =
    document.createElement(
      "a",
    );

  anchor.href =
    objectUrl;

  anchor.download =
    result.filename;

  anchor.style.display =
    "none";

  anchor.rel =
    "noopener";

  try {
    document.body.appendChild(
      anchor,
    );

    anchor.click();

  } finally {
    anchor.remove();

    /*
     * Give the native download mechanism
     * sufficient time to consume the Blob.
     */

    window.setTimeout(
      () =>
        URL.revokeObjectURL(
          objectUrl,
        ),

      60_000,
    );
  }
}

/* =========================================================
   EXISTING SECURE MIGRATION DESTINATIONS

   These are fixed website workspace routes.

   Never transmit an access token, password,
   employee identity or service-role key
   through the destination URL.

   The website verifies its own owner session.
   ========================================================= */

export function migrationUrl(
  api: DesktopApi,
  destination: MigrationDestination,
): string {
  const path =
    destination === "catalogue"
      ? "/workspace/migration"
      : destination === "odoo"
        ? "/workspace/migration/odoo-sales"
        : null;

  if (!path) {
    throw new Error(
      "Unknown migration destination.",
    );
  }

  const workspace =
    new URL(
      api.config.workspaceUrl,
    );

  const localDevelopment =
    workspace.protocol === "http:" &&
    [
      "localhost",
      "127.0.0.1",
    ].includes(
      workspace.hostname,
    );

  if (
    (
      workspace.protocol !== "https:" &&
      !localDevelopment
    ) ||
    workspace.username ||
    workspace.password
  ) {
    throw new Error(
      "The configured workspace address is invalid.",
    );
  }

  const target =
    new URL(
      path,
      workspace.origin,
    );

  if (
    target.origin !==
    workspace.origin
  ) {
    throw new Error(
      "The migration destination is not authorized.",
    );
  }

  return target.href;
}
