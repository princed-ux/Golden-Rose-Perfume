
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import {
  AlertCircle,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  FileJson,
  FileSpreadsheet,
  History,
  Info,
  Package,
  RefreshCw,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";

import type {
  DesktopApi,
  StaffIdentity,
} from "./api";

import type {
  CataloguePublication,
} from "../../../src/lib/golden-rose/catalogue-management";

import {
  requireDataManagementAccess,
  exportDesktopCatalogue,
  downloadCatalogueExport,
  migrationUrl,
  type ExportFormat,
  type ExportProgress,
  type CatalogueExportResult,
} from "./data-management-api";

import { useResource } from "./stock-hooks";

import "./stock-workspace.css";

/* =========================================================
   GOLDEN ROSE PERFUME
   NATIVE DATA MANAGEMENT WORKSPACE

   Native:
   - Full catalogue CSV export
   - Full catalogue JSON export
   - Publication filtering
   - Search filtering
   - Progress reporting
   - Cancellation
   - Download

   Existing authenticated web services:
   - Bulk catalogue imports
   - Dataset mapping and validation
   - Resumable import history
   - Historical Odoo sales staging
   ========================================================= */

interface Props {
  api: DesktopApi;

  staff: StaffIdentity;
}

type ExportSummary =
  Omit<
    CatalogueExportResult,
    "content"
  >;

function errorText(
  error: unknown,
) {
  return error instanceof Error
    ? error.message
    : "Golden Rose could not complete the data operation.";
}

function formattedCount(
  value: number,
) {
  return value.toLocaleString(
    "en-NG",
  );
}

function generatedLabel(
  value: string,
) {
  const date =
    new Date(value);

  return Number.isFinite(
    date.getTime(),
  )
    ? new Intl.DateTimeFormat(
        "en-NG",

        {
          timeZone:
            "Africa/Lagos",

          dateStyle:
            "medium",

          timeStyle:
            "short",
        },
      ).format(date) +
      " WAT"

    : "Date unavailable";
}

/* =========================================================
   DATA MANAGEMENT AUTHORIZATION
   ========================================================= */

export function DesktopDataManagement(
  props: Props,
) {
  return (
    <AuthorizedDataManagement
      key={[
        props.staff.id,

        props.staff.role,
      ].join(":")}

      {...props}
    />
  );
}

function AuthorizedDataManagement({
  api,
  staff,
}: Props) {
  const loader =
    useCallback(
      () =>
        requireDataManagementAccess(
          api,
          staff,
        ),

      [
        api,
        staff,
      ],
    );

  const access =
    useResource(loader);

  if (access.loading) {
    return (
      <section
        className="gs-panel"
        aria-busy="true"
      >
        <div className="gs-actions">
          <RefreshCw size={17} />

          <p role="status">
            Verifying access to catalogue
            data management…
          </p>
        </div>
      </section>
    );
  }

  if (
    access.error ||
    !access.data
  ) {
    return (
      <section className="gs-panel">
        <h3>
          Data Management unavailable
        </h3>

        <p
          role="alert"
          className="gs-muted"
        >
          {access.error ||
            "Your account could not be authorized."}
        </p>

        <button
          type="button"
          className="gd-secondary"
          onClick={access.refresh}
        >
          <RefreshCw size={16} />

          Retry authorization
        </button>
      </section>
    );
  }

  return (
    <DataManagementContent
      api={api}
      staff={staff}
      owner={
        access.data.role ===
        "owner"
      }
    />
  );
}

/* =========================================================
   AUTHORIZED DATA MANAGEMENT CONTENT
   ========================================================= */

function DataManagementContent({
  api,
  staff,
  owner,
}: Props & {
  owner: boolean;
}) {
  const [
    search,
    setSearch,
  ] = useState("");

  const [
    publication,
    setPublication,
  ] = useState<CataloguePublication>(
    "all",
  );

  const [
    format,
    setFormat,
  ] = useState<ExportFormat>(
    "csv",
  );

  const [
    busy,
    setBusy,
  ] = useState(false);

  const [
    progress,
    setProgress,
  ] = useState<ExportProgress>({
    pages: 0,

    records: 0,
  });

  const [
    notice,
    setNotice,
  ] = useState("");

  const [
    error,
    setError,
  ] = useState("");

  const [
    summary,
    setSummary,
  ] = useState<ExportSummary | null>(
    null,
  );

  const controller =
    useRef<AbortController | null>(
      null,
    );

  const operationLock =
    useRef(false);

  const mounted =
    useRef(true);

  /* ==========================================
     COMPONENT LIFECYCLE

     Cancel unfinished work when this
     workspace closes or the employee
     account changes.
     ========================================== */

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;

      controller.current?.abort();

      controller.current = null;
    };
  }, []);

  /* ==========================================
     EXPORT CANCELLATION
     ========================================== */

  function cancelExport() {
    if (
      !operationLock.current ||
      !controller.current
    ) {
      return;
    }

    controller.current.abort();

    setNotice(
      "Cancelling export. No incomplete file will be downloaded.",
    );
  }

  /* ==========================================
     START NATIVE CATALOGUE EXPORT
     ========================================== */

  async function startExport(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (
      operationLock.current
    ) {
      return;
    }

    operationLock.current =
      true;

    const currentController =
      new AbortController();

    controller.current =
      currentController;

    setBusy(true);

    setError("");

    setNotice("");

    setSummary(null);

    setProgress({
      pages: 0,

      records: 0,
    });

    try {
      const result =
        await exportDesktopCatalogue(
          api,

          staff,

          {
            search,

            publication,

            format,
          },

          currentController.signal,

          next => {
            if (
              mounted.current &&
              !currentController.signal
                .aborted
            ) {
              setProgress(next);
            }
          },
        );

      if (
        !mounted.current ||
        currentController.signal
          .aborted
      ) {
        return;
      }

      /*
       * Only a fully validated result
       * reaches the download mechanism.
       */

      downloadCatalogueExport(
        result,
      );

      /*
       * Retain the export summary,
       * not the full catalogue content.
       */

      setSummary({
        filename:
          result.filename,

        contentType:
          result.contentType,

        products:
          result.products,

        variants:
          result.variants,

        rows:
          result.rows,

        generatedAt:
          result.generatedAt,
      });

      setNotice(
        "The complete catalogue has been prepared and the download requested. Check your Downloads folder or the Save dialog.",
      );

    } catch (issue) {
      if (!mounted.current) {
        return;
      }

      if (
        currentController.signal
          .aborted ||
        (
          issue instanceof
            DOMException &&
          issue.name ===
            "AbortError"
        )
      ) {
        setNotice(
          "Export cancelled. No incomplete catalogue file was created.",
        );

      } else {
        setError(
          errorText(issue),
        );
      }

    } finally {
      if (
        controller.current ===
        currentController
      ) {
        controller.current =
          null;
      }

      operationLock.current =
        false;

      if (mounted.current) {
        setBusy(false);
      }
    }
  }

  return (
    <section className="gs-workspace gd-data-management">
      {/* ======================================
          WORKSPACE HEADER
          ====================================== */}

      <header className="gs-heading">
        <div>
          <span className="gs-kicker">
            CATALOGUE / DATA MANAGEMENT
          </span>

          <h2>
            Data Management
          </h2>

          <p>
            Export catalogue records and
            manage authorized migration
            workflows using the existing
            Golden Rose business services.
          </p>
        </div>

        <span className="gs-state">
          <ShieldCheck size={15} />

          {owner
            ? "Verified owner access"
            : "Authorized staff access"}
        </span>
      </header>

      {/* ======================================
          NATIVE CATALOGUE EXPORT
          ====================================== */}

      <section
        className="gs-panel"
        aria-labelledby="gd-catalogue-export-title"
      >
        <div className="gs-section-heading">
          <div>
            <h3
              id="gd-catalogue-export-title"
            >
              <Download size={19} />

              Export product catalogue
            </h3>

            <p className="gs-muted">
              Download every matching
              product and variant from
              the authorized catalogue,
              not just the current page.
            </p>
          </div>
        </div>

        <form
          onSubmit={
            startExport
          }
          aria-busy={busy}
        >
          <fieldset
            disabled={busy}
            style={{
              minWidth: 0,

              margin: 0,

              padding: 0,

              border: 0,
            }}
          >
            <div className="gs-form-grid">
              {/* SEARCH FILTER */}

              <label className="gs-full">
                Search filter

                <input
                  type="search"
                  aria-label="Catalogue export search"
                  value={search}
                  maxLength={80}
                  placeholder="Product, brand, SKU or barcode"
                  onChange={event =>
                    setSearch(
                      event.currentTarget
                        .value,
                    )
                  }
                />

                <small className="gs-muted">
                  Leave empty to export
                  every matching product.
                </small>
              </label>

              {/* PUBLICATION FILTER */}

              <label>
                Publication status

                <select
                  aria-label="Export publication status"
                  value={publication}
                  onChange={event => {
                    const value =
                      event.currentTarget
                        .value;

                    if (
                      value === "all" ||
                      value === "published" ||
                      value === "draft"
                    ) {
                      setPublication(
                        value,
                      );
                    }
                  }}
                >
                  <option value="all">
                    All products
                  </option>

                  <option value="published">
                    Published products
                  </option>

                  <option value="draft">
                    Draft products
                  </option>
                </select>
              </label>

              {/* EXPORT FORMAT */}

              <label>
                File format

                <select
                  aria-label="Catalogue export file format"
                  value={format}
                  onChange={event => {
                    const value =
                      event.currentTarget
                        .value;

                    if (
                      value === "csv" ||
                      value === "json"
                    ) {
                      setFormat(value);
                    }
                  }}
                >
                  <option value="csv">
                    CSV spreadsheet
                  </option>

                  <option value="json">
                    JSON data
                  </option>
                </select>
              </label>
            </div>

            {/* ==================================
                FORMAT INFORMATION
                ================================== */}

            <div
              style={{
                display: "grid",

                gridTemplateColumns:
                  "repeat(auto-fit, minmax(210px, 1fr))",

                gap: 12,

                marginBlock: 16,
              }}
            >
              <article className="gs-panel">
                <FileSpreadsheet
                  size={23}
                />

                <h4>
                  CSV spreadsheet
                </h4>

                <p className="gs-muted">
                  Open with Microsoft Excel,
                  Google Sheets or another
                  compatible spreadsheet
                  application.
                </p>

                <p className="gs-muted">
                  Import SKU and barcode
                  columns as text to preserve
                  leading zeros.
                </p>
              </article>

              <article className="gs-panel">
                <FileJson size={23} />

                <h4>
                  JSON data
                </h4>

                <p className="gs-muted">
                  Structured catalogue
                  records for technical
                  migration and external
                  integrations.
                </p>

                <p className="gs-muted">
                  Preserves identifiers,
                  strings, prices and
                  publication states.
                </p>
              </article>
            </div>

            {/* ==================================
                EXPORT CONTROLS
                ================================== */}

            <div className="gs-actions">
              <button
                type="submit"
                className="gd-primary"
                disabled={busy}
              >
                <Download size={17} />

                {busy
                  ? "Preparing export…"
                  : format === "csv"
                    ? "Export catalogue CSV"
                    : "Export catalogue JSON"}
              </button>

              <button
                type="button"
                className="gd-secondary"
                disabled={busy}
                onClick={() => {
                  setSearch("");

                  setPublication("all");

                  setFormat("csv");

                  setError("");

                  setNotice("");

                  setSummary(null);
                }}
              >
                <RefreshCw size={15} />

                Reset filters
              </button>
            </div>
          </fieldset>

          {/* Cancellation remains available
              outside the disabled fieldset. */}

          {busy && (
            <section
              className="gs-panel"
              aria-live="polite"
              style={{
                marginTop: 16,
              }}
            >
              <div className="gs-section-heading">
                <h3>
                  Preparing complete export
                </h3>

                <button
                  type="button"
                  className="gd-secondary"
                  onClick={
                    cancelExport
                  }
                >
                  <X size={16} />

                  Cancel
                </button>
              </div>

              <progress
                aria-label="Catalogue export in progress"
                style={{
                  width: "100%",
                }}
              />

              <div
                style={{
                  display: "flex",

                  flexWrap: "wrap",

                  gap: 20,

                  marginTop: 12,
                }}
              >
                <span>
                  Pages retrieved:{" "}

                  <strong>
                    {formattedCount(
                      progress.pages,
                    )}
                  </strong>
                </span>

                <span>
                  Records retrieved:{" "}

                  <strong>
                    {formattedCount(
                      progress.records,
                    )}
                  </strong>
                </span>
              </div>

              <p className="gs-muted">
                The total export size is
                established after all
                catalogue pages have
                been retrieved and validated.
              </p>
            </section>
          )}
        </form>

        {/* ======================================
            EXPORT ERROR AND STATUS
            ====================================== */}

        {error && (
          <div
            role="alert"
            className="gs-panel"
            style={{
              marginTop: 12,
            }}
          >
            <div className="gs-actions">
              <AlertCircle
                size={19}
                color="#a33232"
              />

              <strong>
                Export unsuccessful
              </strong>
            </div>

            <p>{error}</p>

            <p className="gs-muted">
              No partial catalogue has
              been intentionally downloaded.
              Check the connection and
              retry the export.
            </p>
          </div>
        )}

        {notice && (
          <p
            role="status"
            className="gs-notice"
            style={{
              marginTop: 12,
            }}
          >
            {notice}
          </p>
        )}
      </section>

      {/* ======================================
          COMPLETED EXPORT SUMMARY
          ====================================== */}

      {summary && (
        <section className="gs-panel">
          <div className="gs-section-heading">
            <h3>
              <CheckCircle2 size={19} />

              Catalogue export prepared
            </h3>
          </div>

          <div
            style={{
              display: "grid",

              gridTemplateColumns:
                "repeat(auto-fit, minmax(140px, 1fr))",

              gap: 12,

              marginBlock: 16,
            }}
          >
            <div className="gs-panel">
              <small className="gs-muted">
                Products
              </small>

              <h2>
                {formattedCount(
                  summary.products,
                )}
              </h2>
            </div>

            <div className="gs-panel">
              <small className="gs-muted">
                Variants
              </small>

              <h2>
                {formattedCount(
                  summary.variants,
                )}
              </h2>
            </div>

            <div className="gs-panel">
              <small className="gs-muted">
                Export rows
              </small>

              <h2>
                {formattedCount(
                  summary.rows,
                )}
              </h2>
            </div>
          </div>

          <dl
            style={{
              display: "grid",

              gap: 12,
            }}
          >
            <div>
              <dt className="gs-muted">
                Filename
              </dt>

              <dd
                style={{
                  margin: 0,

                  overflowWrap:
                    "anywhere",
                }}
              >
                {summary.filename}
              </dd>
            </div>

            <div>
              <dt className="gs-muted">
                Prepared at
              </dt>

              <dd
                style={{
                  margin: 0,
                }}
              >
                {generatedLabel(
                  summary.generatedAt,
                )}
              </dd>
            </div>
          </dl>

          <p className="gs-muted">
            This is a catalogue export,
            not a complete database backup.

            Inventory movements, customer
            records, supplier balances,
            sales and original import
            packages are not included.
          </p>
        </section>
      )}

      {/* ======================================
          OWNER MIGRATION WORKFLOWS

          These operations remain on the
          authorized website until the
          native authenticated migration
          gateway is implemented.

          Never expose privileged import
          credentials to the renderer.
          ====================================== */}

      {owner && (
        <OwnerMigrationTools
          api={api}
          staff={staff}
          disabled={busy}
        />
      )}

      {/* ======================================
          DATA SAFETY INFORMATION
          ====================================== */}

      <section className="gs-panel">
        <div className="gs-section-heading">
          <h3>
            <ShieldCheck size={19} />

            Data integrity and security
          </h3>
        </div>

        <p className="gs-muted">
          Catalogue exports are read-only.

          They do not publish products,
          modify selling prices, receive
          stock or create financial
          transactions.
        </p>

        <p className="gs-muted">
          Prices in the exported catalogue
          use integer minor units.

          For NGN, 100 minor units
          equal ₦1.
        </p>

        <p className="gs-muted">
          Keep downloaded business records
          in an authorized storage location
          and do not distribute them to
          unauthorized users.
        </p>
      </section>
    </section>
  );
}

/* =========================================================
   OWNER MIGRATION TOOLS

   The existing website independently
   authenticates the owner before granting
   access to either migration workflow.

   No desktop session token is transferred
   through the URL or browser launch.
   ========================================================= */

function OwnerMigrationTools({
  api,
  staff,
  disabled,
}: Props & {
  disabled: boolean;
}) {
  const [
    launchError,
    setLaunchError,
  ] = useState("");

  const [
    verified,
    setVerified,
  ] = useState(false);

  const [
    checking,
    setChecking,
  ] = useState(false);

  const alive =
    useRef(true);

  const launchLock =
    useRef(false);

  useEffect(() => {
    alive.current = true;

    return () => {
      alive.current = false;
    };
  }, []);

  /* ==========================================
     FRESH OWNER VERIFICATION

     The website will still require its
     own authenticated owner session.
     ========================================== */

  async function verifyOwner() {
    if (
      disabled ||
      launchLock.current
    ) {
      return;
    }

    launchLock.current =
      true;

    setChecking(true);

    setLaunchError("");

    setVerified(false);

    try {
      await requireDataManagementAccess(
        api,
        staff,
        true,
      );

      if (alive.current) {
        setVerified(true);
      }

    } catch (issue) {
      if (alive.current) {
        setLaunchError(
          errorText(issue),
        );
      }

    } finally {
      launchLock.current =
        false;

      if (alive.current) {
        setChecking(false);
      }
    }
  }

  const catalogueUrl =
    migrationUrl(
      api,
      "catalogue",
    );

  const odooUrl =
    migrationUrl(
      api,
      "odoo",
    );

  const linksEnabled =
    verified &&
    !checking &&
    !disabled;

  return (
    <section className="gs-workspace">
      <header className="gs-heading">
        <div>
          <span className="gs-kicker">
            OWNER DATA OPERATIONS
          </span>

          <h2>
            Migration centre
          </h2>

          <p>
            Use the existing protected
            import and historical sales
            reconciliation services.
          </p>
        </div>
      </header>

      <section className="gs-panel">
        <div className="gs-actions">
          <Info size={19} />

          <strong>
            Secure website integration
          </strong>
        </div>

        <p className="gs-muted">
          Catalogue imports and historical
          Odoo migration currently open
          the existing owner workspace
          in your browser.

          Exporting catalogue files remains
          available directly within the
          desktop application.
        </p>

        <p className="gs-muted">
          Sign in to the website using
          your active Golden Rose owner
          account if requested.
        </p>

        {!verified && (
          <div className="gs-actions">
            <button
              type="button"
              className="gd-primary"
              disabled={
                checking ||
                disabled
              }
              onClick={() =>
                void verifyOwner()
              }
            >
              <ShieldCheck size={17} />

              {checking
                ? "Verifying owner…"
                : "Verify owner access"}
            </button>
          </div>
        )}

        {verified && (
          <p
            role="status"
            className="gs-muted"
          >
            Owner identity verified.
            Select an authorized migration
            workflow below.
          </p>
        )}

        {launchError && (
          <p role="alert">
            {launchError}
          </p>
        )}
      </section>

      {/* ======================================
          BULK CATALOGUE IMPORT
          ====================================== */}

      <section className="gs-panel">
        <div className="gs-section-heading">
          <h3>
            <Upload size={21} />

            Bulk catalogue import
          </h3>
        </div>

        <p className="gs-muted">
          Upload existing catalogue
          records using the Golden Rose
          migration centre.
        </p>

        <div
          style={{
            display: "grid",

            gridTemplateColumns:
              "repeat(auto-fit, minmax(180px, 1fr))",

            gap: 12,

            marginBlock: 16,
          }}
        >
          {[
            "CSV files",

            "Excel spreadsheets",

            "JSON datasets",

            "ZIP import packages",

            "Product and variant mapping",

            "Brands and categories",

            "Duplicate detection",

            "Validation before import",

            "Resumable import jobs",

            "Import history",
          ].map(item => (
            <div
              key={item}
              className="gs-actions"
            >
              <CheckCircle2
                size={15}
              />

              <span>{item}</span>
            </div>
          ))}
        </div>

        <p className="gs-muted">
          Records are reviewed before
          import using the existing
          validated server-side workflow.
        </p>

        <div className="gs-actions">
          {linksEnabled ? (
            <a
              className="gd-primary"
              href={catalogueUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Upload size={17} />

              Open catalogue import

              <ExternalLink size={15} />
            </a>
          ) : (
            <button
              type="button"
              className="gd-primary"
              disabled
            >
              <Upload size={17} />

              Open catalogue import
            </button>
          )}
        </div>
      </section>

      {/* ======================================
          EXISTING IMPORT HISTORY
          ====================================== */}

      <section className="gs-panel">
        <div className="gs-section-heading">
          <h3>
            <History size={20} />

            Import history and recovery
          </h3>
        </div>

        <p className="gs-muted">
          Review previous catalogue
          imports, processing results,
          validation issues and unfinished
          import jobs.

          Use the same migration centre
          so the web and desktop entry
          points reference the same
          authoritative import records.
        </p>

        <div className="gs-actions">
          {linksEnabled ? (
            <a
              className="gd-secondary"
              href={catalogueUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <History size={17} />

              Open import history

              <ExternalLink size={15} />
            </a>
          ) : (
            <button
              type="button"
              className="gd-secondary"
              disabled
            >
              <History size={17} />

              Open import history
            </button>
          )}
        </div>
      </section>

      {/* ======================================
          ODOO HISTORICAL SALES
          ====================================== */}

      <section className="gs-panel">
        <div className="gs-section-heading">
          <h3>
            <Database size={21} />

            Odoo historical sales
          </h3>
        </div>

        <p className="gs-muted">
          Upload and reconcile historical
          sales records from the previous
          Odoo business system.
        </p>

        <div
          style={{
            display: "grid",

            gridTemplateColumns:
              "repeat(auto-fit, minmax(210px, 1fr))",

            gap: 12,

            marginBlock: 16,
          }}
        >
          {[
            "Historical file validation",

            "Sales column mapping",

            "Currency validation",

            "Duplicate checks",

            "Historical staging",

            "Import review",
          ].map(item => (
            <div
              className="gs-actions"
              key={item}
            >
              <CheckCircle2 size={15} />

              <span>{item}</span>
            </div>
          ))}
        </div>

        <section
          className="gs-panel"
          style={{
            marginBlock: 12,
          }}
        >
          <strong>
            Historical data protection
          </strong>

          <p className="gs-muted">
            Staged historical sales are
            kept separate from live POS
            transactions.

            Uploading historical sales
            does not automatically create
            current receipts, collect
            payments, deduct inventory or
            post revenue.
          </p>

          <p className="gs-muted">
            Historical transactions must
            be reconciled before inclusion
            in financial reporting.
          </p>
        </section>

        <div className="gs-actions">
          {linksEnabled ? (
            <a
              className="gd-primary"
              href={odooUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Database size={17} />

              Open Odoo migration

              <ExternalLink size={15} />
            </a>
          ) : (
            <button
              type="button"
              className="gd-primary"
              disabled
            >
              <Database size={17} />

              Open Odoo migration
            </button>
          )}
        </div>
      </section>

      {/* ======================================
          SHARED CATALOGUE INFORMATION
          ====================================== */}

      <section className="gs-panel">
        <div className="gs-actions">
          <Package size={19} />

          <strong>
            One authoritative catalogue
          </strong>
        </div>

        <p className="gs-muted">
          The website and desktop use the
          same Golden Rose backend.

          After a confirmed catalogue
          import, refresh the Products
          workspace to retrieve the
          latest records.
        </p>
      </section>
    </section>
  );
}
