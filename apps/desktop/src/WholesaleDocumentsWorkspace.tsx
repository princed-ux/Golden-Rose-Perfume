
import {
  useCallback,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import {
  ArrowLeft,
  ArrowRight,
  FileText,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  Truck,
} from "lucide-react";

import type {
  DesktopApi,
  StaffIdentity,
} from "./api";

import {
  loadWholesaleAccess,
  loadWholesaleOrders,
  loadWholesaleDetails,
  WHOLESALE_PAGE_SIZE,
  type WholesaleAccess,
  type WholesaleOrder,
  type WholesaleSavedLine,
} from "./sales-api";

import { useResource } from "./stock-hooks";

import "./stock-workspace.css";

import "../../../app/workspace/wholesale/documents/print.css";

import "./wholesale-documents.css";

/* =========================================================
   GOLDEN ROSE PERFUME
   NATIVE WHOLESALE DOCUMENTS STUDIO

   Existing authoritative backend:
   - gr_wholesale: locations
   - gr_wholesale: list
   - gr_wholesale: detail

   This module intentionally contains no sale,
   payment, stock or dispatch mutations.
   ========================================================= */

interface Props {
  api: DesktopApi;
  staff: StaffIdentity;
  mode: "sales" | "dispatch";
}

type RowCount = 12 | 20 | 30;

type Selection =
  | {
      kind: "blank";
      rows: RowCount;
    }
  | {
      kind: "saved";
      orderId: string;
    };

type SavedDocument = {
  kind: "saved";
  order: WholesaleOrder;
  lines: WholesaleSavedLine[];
  locationName: string;
  showFinancials: boolean;
};

type PrintableDocument =
  | {
      kind: "blank";
      rows: RowCount;
    }
  | SavedDocument;

const UUID =
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

const MAX_OFFSET = 10000;

const ROW_COUNTS: RowCount[] =
  [12, 20, 30];

const currencyFormatter =
  new Intl.NumberFormat(
    "en-NG",
    {
      style: "currency",
      currency: "NGN",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    },
  );

const dateFormatter =
  new Intl.DateTimeFormat(
    "en-NG",
    {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Africa/Lagos",
    },
  );

/* =========================================================
   FORMATTING AND VALIDATION
   ========================================================= */

function validAmount(
  value: unknown,
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function money(
  minor: number | undefined,
): string {
  return validAmount(minor)
    ? currencyFormatter.format(
        minor / 100,
      )
    : "—";
}

function dateLabel(
  value: string | null,
): string {
  if (!value) return "—";

  const date = new Date(value);

  return Number.isFinite(
    date.getTime(),
  )
    ? dateFormatter.format(date)
    : "Date unavailable";
}

function reference(id: string) {
  return (
    "WH-" +
    id.slice(0, 8).toUpperCase()
  );
}

function normalizeSearch(value: string) {
  const query =
    value.trim().slice(0, 100);

  /*
   * Desktop displays a short WH- reference.
   * The existing database searches UUID text.
   */

  if (/^WH-[a-f0-9]{8}$/i.test(query)) {
    return query.slice(3).toLowerCase();
  }

  return query;
}

function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "The document could not be retrieved.";
}

/* =========================================================
   LIVE AUTHORIZATION

   loadWholesaleAccess independently verifies
   the active employee session and retrieves
   the actual backend permissions.

   Application navigation is not treated as
   sufficient authorization.
   ========================================================= */

async function requireDocumentAccess(
  api: DesktopApi,
  staff: StaffIdentity,
  mode: Props["mode"],
): Promise<WholesaleAccess> {
  const access =
    await loadWholesaleAccess(
      api,
      staff,
    );

  const allowed =
    mode === "sales"
      ? access.canSell
      : access.canDispatch;

  if (!allowed) {
    throw new Error(
      "Your current staff permissions do not authorize these documents.",
    );
  }

  return access;
}

/* =========================================================
   DOCUMENT PROJECTION

   Never infer wholesale prices or balances.

   Saved financial information is included
   only when the backend supplies the full
   validated financial projection.

   Dispatch mode always removes financial
   information, including for an owner
   opening the dispatch workspace.
   ========================================================= */

async function loadDocument(
  api: DesktopApi,
  staff: StaffIdentity,
  mode: Props["mode"],
  selection: Selection,
): Promise<PrintableDocument> {
  await requireDocumentAccess(
    api,
    staff,
    mode,
  );

  if (selection.kind === "blank") {
    if (
      mode !== "sales" ||
      !ROW_COUNTS.includes(
        selection.rows,
      )
    ) {
      throw new Error(
        "This blank wholesale form is not authorized.",
      );
    }

    return {
      kind: "blank",
      rows: selection.rows,
    };
  }

  if (!UUID.test(selection.orderId)) {
    throw new Error(
      "Invalid wholesale document reference.",
    );
  }

  /*
   * The existing sales API validates order
   * identity, line references, package
   * quantities and financial reconciliation.
   */

  const details =
    await loadWholesaleDetails(
      api,
      staff,
      selection.orderId,
    );

  /*
   * Recheck authorization after the data
   * request, before exposing a document.
   */

  const access =
    await requireDocumentAccess(
      api,
      staff,
      mode,
    );

  const sourceOrder = details.order;

  const showFinancials =
    mode === "sales" &&
    access.canSell &&
    validAmount(
      sourceOrder.total_minor,
    ) &&
    validAmount(
      sourceOrder.paid_minor,
    ) &&
    validAmount(
      sourceOrder.balance_minor,
    ) &&
    details.lines.every(
      line =>
        validAmount(
          line.package_price_minor,
        ) &&
        validAmount(
          line.line_total_minor,
        ),
    );

  /*
   * Explicit projection prevents financial
   * fields from entering the printable
   * dispatch document.
   */

  const order: WholesaleOrder = {
    id: sourceOrder.id,

    location_id:
      sourceOrder.location_id,

    business_name:
      sourceOrder.business_name,

    contact:
      sourceOrder.contact,

    delivery_address:
      sourceOrder.delivery_address,

    notes:
      sourceOrder.notes,

    created_at:
      sourceOrder.created_at,

    dispatched_at:
      sourceOrder.dispatched_at,

    ...(showFinancials
      ? {
          total_minor:
            sourceOrder.total_minor,

          paid_minor:
            sourceOrder.paid_minor,

          balance_minor:
            sourceOrder.balance_minor,
        }
      : {}),
  };

  const lines: WholesaleSavedLine[] =
    details.lines.map(line => ({
      order_id:
        line.order_id,

      line_id:
        line.line_id,

      variant_id:
        line.variant_id,

      product_name:
        line.product_name,

      sku:
        line.sku,

      unit_name:
        line.unit_name,

      units_per_package:
        line.units_per_package,

      package_quantity:
        line.package_quantity,

      base_quantity:
        line.base_quantity,

      ...(showFinancials
        ? {
            package_price_minor:
              line.package_price_minor,

            line_total_minor:
              line.line_total_minor,
          }
        : {}),
    }));

  return {
    kind: "saved",

    order,

    lines,

    showFinancials,

    locationName:
      access.items.find(
        item =>
          item.id.toLowerCase() ===
          order.location_id.toLowerCase(),
      )?.name ??
      "Recorded selling location",
  };
}

/* =========================================================
   SHARED WORKSPACE FEEDBACK
   ========================================================= */

function Feedback({
  loading,
  error,
  retry,
}: {
  loading: boolean;
  error: string;
  retry: () => void;
}) {
  if (loading) {
    return (
      <p
        className="gs-notice"
        role="status"
      >
        Retrieving authorized wholesale documents…
      </p>
    );
  }

  if (!error) return null;

  return (
    <section className="gs-panel">
      <p
        className="gs-notice gs-notice--error"
        role="alert"
      >
        {error}
      </p>

      <div className="gs-actions">
        <button
          type="button"
          className="gd-secondary"
          onClick={retry}
        >
          <RefreshCw size={15} />

          Retry
        </button>
      </div>
    </section>
  );
}

/* =========================================================
   SHARED PRINT DOCUMENT HEADER

   Uses the same Golden Rose branding and
   stylesheet as the website printing studio.
   ========================================================= */

function DocumentHeader({
  title,
  subtitle,
}: {
  title: string;
  subtitle: string;
}) {
  return (
    <header className="gr-wholesale-print__header">
      <div className="gr-wholesale-print__brand">
        <img
          src="/golden-rose-logo.png"
          alt="Golden Rose Perfume"
          width={68}
          height={76}
          className="gr-wholesale-print__logo"
        />

        <div>
          <h2>
            GOLDEN ROSE PERFUME
          </h2>

          <p>
            Beauty of Fragrance
          </p>

          <p className="gr-wholesale-print__website">
            goldenroseperfume.com.ng
          </p>
        </div>
      </div>

      <div className="gr-wholesale-print__heading">
        <h1>{title}</h1>

        <p>{subtitle}</p>
      </div>
    </header>
  );
}

/* =========================================================
   HANDWRITTEN SIGNATURE AREAS

   These are intentionally left empty.

   Printing does not confirm a signature,
   physical handover or received payment.
   ========================================================= */

function Signatures() {
  return (
    <section className="gr-wholesale-print__signatures">
      <div>
        <div className="gr-wholesale-print__sign-line" />

        <strong>
          Authorized supplier signature
        </strong>

        <span>
          Name: ______________________
        </span>

        <span>
          Date: _______________________
        </span>
      </div>

      <div>
        <div className="gr-wholesale-print__sign-line" />

        <strong>
          Customer / receiver signature
        </strong>

        <span>
          Name: ______________________
        </span>

        <span>
          Date: _______________________
        </span>
      </div>
    </section>
  );
}

/* =========================================================
   SHARED DOCUMENT FIELDS
   ========================================================= */

function MetadataField({
  label,
  children,
  wide = false,
  mono = false,
}: {
  label: string;
  children: ReactNode;
  wide?: boolean;
  mono?: boolean;
}) {
  return (
    <div
      className={
        wide
          ? "gr-wholesale-print__wide"
          : undefined
      }
    >
      <span>{label}</span>

      <strong
        className={
          mono
            ? "gr-wholesale-print__reference"
            : undefined
        }
      >
        {children}
      </strong>
    </div>
  );
}

function BlankField({
  label,
  wide = false,
}: {
  label: string;
  wide?: boolean;
}) {
  return (
    <div
      className={
        wide
          ? "gr-wholesale-print__wide"
          : undefined
      }
    >
      <span>{label}</span>

      <div />
    </div>
  );
}

function TotalRow({
  label,
  children,
  emphasis = false,
}: {
  label: string;
  children: ReactNode;
  emphasis?: boolean;
}) {
  return (
    <div
      className={
        emphasis
          ? "gr-wholesale-print__balance"
          : undefined
      }
    >
      {emphasis ? (
        <strong>{label}</strong>
      ) : (
        <span>{label}</span>
      )}

      <strong>{children}</strong>
    </div>
  );
}

/* =========================================================
   BLANK WHOLESALE ORDER SHEET

   Unnumbered manual business form.

   It is never represented as an issued
   invoice, completed sale or receipt.
   ========================================================= */

function BlankOrderSheet({
  rows,
}: {
  rows: RowCount;
}) {
  return (
    <>
      <DocumentHeader
        title="Wholesale Order Sheet"
        subtitle="Manual order / supply request"
      />

      <div className="gr-wholesale-print__notice">
        Unrecorded form — not an issued
        invoice or proof of payment.
      </div>

      <section className="gr-wholesale-print__fields">
        <BlankField
          label="Business / customer name"
        />

        <BlankField
          label="Order date"
        />

        <BlankField
          label="Contact person / telephone"
        />

        <BlankField
          label="Store / supplier"
        />

        <BlankField
          label="Delivery address"
          wide
        />
      </section>

      <table className="gr-wholesale-print__table">
        <colgroup>
          <col style={{ width: "6%" }} />

          <col style={{ width: "33%" }} />

          <col style={{ width: "13%" }} />

          <col style={{ width: "12%" }} />

          <col style={{ width: "12%" }} />

          <col style={{ width: "12%" }} />

          <col style={{ width: "12%" }} />
        </colgroup>

        <thead>
          <tr>
            <th scope="col">S/N</th>

            <th scope="col">
              Product / fragrance
            </th>

            <th scope="col">
              Pack / size
            </th>

            <th scope="col">Qty</th>

            <th scope="col">Bottles</th>

            <th scope="col">Unit ₦</th>

            <th scope="col">Total ₦</th>
          </tr>
        </thead>

        <tbody>
          {Array.from(
            { length: rows },

            (_, index) => (
              <tr
                key={index}
                className="gr-wholesale-print__blank-row"
              >
                <td>{index + 1}</td>

                <td />

                <td />

                <td />

                <td />

                <td />

                <td />
              </tr>
            ),
          )}
        </tbody>
      </table>

      <section className="gr-wholesale-print__totals">
        <TotalRow label="Subtotal">
          ₦ __________________
        </TotalRow>

        <TotalRow label="Discount">
          ₦ __________________
        </TotalRow>

        <TotalRow label="Total">
          ₦ __________________
        </TotalRow>

        <TotalRow label="Amount received">
          ₦ __________________
        </TotalRow>

        <TotalRow
          label="Balance outstanding"
          emphasis
        >
          ₦ __________________
        </TotalRow>
      </section>

      <section className="gr-wholesale-print__notes">
        <strong>
          Notes / delivery instructions
        </strong>

        <div />

        <div />
      </section>

      <Signatures />

      <footer className="gr-wholesale-print__footer">
        Record completed manual orders in
        Golden Rose Wholesale Sales before
        treating them as financial or inventory
        transactions.
      </footer>
    </>
  );
}

/* =========================================================
   SAVED WHOLESALE STATEMENT

   Quantities and financial values come from
   the existing recorded wholesale transaction.

   No catalogue-price recalculation is made.
   ========================================================= */

function SavedWholesaleDocument({
  document,
}: {
  document: SavedDocument;
}) {
  const {
    order,
    lines,
    locationName,
    showFinancials,
  } = document;

  const bottleCount =
    lines.reduce(
      (total, line) =>
        total + line.base_quantity,

      0,
    );

  return (
    <>
      <DocumentHeader
        title={
          showFinancials
            ? "Wholesale Sales Statement"
            : "Wholesale Supply Document"
        }
        subtitle="Recorded business customer order"
      />

      <section className="gr-wholesale-print__metadata">
        <MetadataField
          label="Order reference"
          mono
        >
          {order.id}
        </MetadataField>

        <MetadataField
          label="Recorded date"
        >
          {dateLabel(order.created_at)}
          {" "}WAT
        </MetadataField>

        <MetadataField
          label="Business customer"
        >
          {order.business_name}
        </MetadataField>

        <MetadataField
          label="Selling location"
        >
          {locationName}
        </MetadataField>

        <MetadataField label="Contact">
          {order.contact ||
            "Not provided"}
        </MetadataField>

        <MetadataField
          label="Dispatch status"
        >
          {order.dispatched_at
            ? "Dispatched"
            : "Awaiting dispatch"}
        </MetadataField>

        <MetadataField
          label="Delivery address"
          wide
        >
          {order.delivery_address ||
            "Collection / not provided"}
        </MetadataField>
      </section>

      <table className="gr-wholesale-print__table">
        <colgroup>
          <col style={{ width: "5%" }} />

          <col />

          <col style={{ width: "14%" }} />

          <col style={{ width: "10%" }} />

          <col style={{ width: "10%" }} />

          {showFinancials && (
            <>
              <col style={{ width: "15%" }} />

              <col style={{ width: "16%" }} />
            </>
          )}
        </colgroup>

        <thead>
          <tr>
            <th scope="col">S/N</th>

            <th scope="col">
              Product / SKU
            </th>

            <th scope="col">
              Pack / unit
            </th>

            <th scope="col">Qty</th>

            <th scope="col">Bottles</th>

            {showFinancials && (
              <>
                <th scope="col">
                  Unit price
                </th>

                <th scope="col">
                  Amount
                </th>
              </>
            )}
          </tr>
        </thead>

        <tbody>
          {lines.map(
            (line, index) => (
              <tr key={line.line_id}>
                <td>
                  {index + 1}
                </td>

                <td>
                  <strong>
                    {line.product_name}
                  </strong>

                  {line.sku && (
                    <small>
                      SKU: {line.sku}
                    </small>
                  )}
                </td>

                <td>
                  {line.unit_name}

                  <small>
                    {line.units_per_package}
                    {" "}bottle(s)
                  </small>
                </td>

                <td className="gr-wholesale-print__number">
                  {line.package_quantity}
                </td>

                <td className="gr-wholesale-print__number">
                  {line.base_quantity}
                </td>

                {showFinancials && (
                  <>
                    <td className="gr-wholesale-print__number">
                      {money(
                        line.package_price_minor,
                      )}
                    </td>

                    <td className="gr-wholesale-print__number">
                      {money(
                        line.line_total_minor,
                      )}
                    </td>
                  </>
                )}
              </tr>
            ),
          )}
        </tbody>
      </table>

      <section className="gr-wholesale-print__totals">
        <TotalRow
          label="Product lines"
        >
          {lines.length}
        </TotalRow>

        <TotalRow
          label="Total individual bottles"
        >
          {bottleCount}
        </TotalRow>

        {showFinancials && (
          <>
            <TotalRow
              label="Recorded sale total"
            >
              {money(order.total_minor)}
            </TotalRow>

            <TotalRow
              label="Recorded payments"
            >
              {money(order.paid_minor)}
            </TotalRow>

            <TotalRow
              label="Outstanding balance"
              emphasis
            >
              {money(order.balance_minor)}
            </TotalRow>
          </>
        )}
      </section>

      {order.notes && (
        <section className="gr-wholesale-print__notes">
          <strong>Order notes</strong>

          <p>{order.notes}</p>
        </section>
      )}

      <section className="gr-wholesale-print__notes">
        <strong>
          Delivery acknowledgement
        </strong>

        <p>
          Dispatch recorded:{" "}

          {order.dispatched_at
            ? `${dateLabel(order.dispatched_at)} WAT`
            : "Not yet recorded"}
        </p>

        <p>
          The signatures below may be
          completed when the goods are
          handed over.
        </p>
      </section>

      <Signatures />

      <footer className="gr-wholesale-print__footer">
        Generated from the existing Golden
        Rose wholesale sales register.

        {" "}

        {showFinancials
          ? "This is a sales statement, not a separately issued tax invoice or payment receipt."
          : "Financial information is omitted from this supply document."}
      </footer>
    </>
  );
}

/* =========================================================
   PRINT PREVIEW AND DOCUMENT REVALIDATION

   Before opening the print dialog:

   1. Reverify employee authorization.
   2. Retrieve the latest saved document.
   3. Compare the latest record with preview.
   4. Require another review if data changed.

   This prevents an outdated preview from
   being knowingly printed after a payment,
   dispatch or permission change.
   ========================================================= */

function DocumentPreview({
  api,
  staff,
  mode,
  selection,
  close,
  changeRows,
}: Props & {
  selection: Selection;
  close: () => void;
  changeRows: (rows: RowCount) => void;
}) {
  const [busy, setBusy] =
    useState(false);

  const [notice, setNotice] =
    useState("");

  const [error, setError] =
    useState("");

  const [blocked, setBlocked] =
    useState(false);

  const lock =
    useRef(false);

  const paper =
    useRef<HTMLElement | null>(null);

  const loader = useCallback(
    () =>
      loadDocument(
        api,
        staff,
        mode,
        selection,
      ),

    [
      api,
      staff,
      mode,
      selection,
    ],
  );

  const resource =
    useResource(loader);

  const documentData =
    resource.data;

  function refresh() {
    if (lock.current) return;

    setError("");
    setNotice("");
    setBlocked(false);

    resource.refresh();
  }

  async function printDocument() {
    if (
      lock.current ||
      !documentData ||
      resource.loading ||
      blocked ||
      !paper.current
    ) {
      return;
    }

    lock.current = true;

    setBusy(true);
    setNotice("");
    setError("");

    const originalPaper =
      paper.current;

    try {
      const latest =
        await loadDocument(
          api,
          staff,
          mode,
          selection,
        );

      /*
       * The user may have closed the studio
       * while the request was in progress.
       */

      if (
        !originalPaper.isConnected ||
        paper.current !== originalPaper
      ) {
        return;
      }

      if (
        JSON.stringify(latest) !==
        JSON.stringify(documentData)
      ) {
        setNotice(
          "The saved order has changed. Review the refreshed document before printing.",
        );

        resource.refresh();

        return;
      }

      /*
       * Do not print an incomplete brand
       * image or partially loaded template.
       */

      const images =
        originalPaper.querySelectorAll(
          "img",
        );

      for (const image of images) {
        if (!image.complete) {
          await image.decode();
        }

        if (image.naturalWidth === 0) {
          throw new Error(
            "The document brand image could not be loaded.",
          );
        }
      }

      /*
       * Keep support for both the existing
       * Electron release and Tauri runtime.
       */

      const {
        isTauri,
        invoke,
      } = await import(
        "@tauri-apps/api/core"
      );

      if (
        !originalPaper.isConnected ||
        paper.current !== originalPaper
      ) {
        return;
      }

      if (isTauri()) {
        await invoke(
          "print_receipt",
        );
      } else {
        window.print();
      }

      /*
       * Opening a print dialog does not
       * establish that a printer physically
       * printed the document.
       */

      setNotice(
        "Print request opened. Select your printer or Save as PDF in the printing dialog.",
      );

    } catch (issue) {
      if (
        originalPaper.isConnected &&
        paper.current === originalPaper
      ) {
        /*
         * Fail closed on authorization,
         * document or printing errors.
         *
         * Remove the preview until an
         * explicit fresh request succeeds.
         */

        setBlocked(true);

        setError(
          errorText(issue),
        );
      }

    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="gs-workspace">
      <div className="gs-actions gd-wholesale-no-print">
        <button
          type="button"
          className="gd-secondary"
          disabled={busy}
          onClick={close}
        >
          <ArrowLeft size={16} />

          All documents
        </button>

        <button
          type="button"
          className="gd-secondary"
          disabled={
            busy ||
            resource.loading
          }
          onClick={refresh}
        >
          <RefreshCw size={16} />

          Refresh document
        </button>

        <button
          type="button"
          className="gd-primary"
          disabled={
            busy ||
            resource.loading ||
            !documentData ||
            blocked
          }
          onClick={() =>
            void printDocument()
          }
        >
          <Printer size={17} />

          {busy
            ? "Preparing print…"
            : "Print document / Save PDF"}
        </button>
      </div>

      {selection.kind === "blank" && (
        <nav
          className="gs-actions gd-wholesale-no-print"
          aria-label="Choose blank order sheet rows"
        >
          {ROW_COUNTS.map(rows => (
            <button
              type="button"
              key={rows}
              disabled={busy}
              aria-pressed={
                rows === selection.rows
              }
              className={
                rows === selection.rows
                  ? "gd-primary"
                  : "gd-secondary"
              }
              onClick={() =>
                changeRows(rows)
              }
            >
              {rows} rows
            </button>
          ))}
        </nav>
      )}

      {notice && (
        <p
          role="status"
          className="gs-notice gd-wholesale-no-print"
        >
          {notice}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="gs-notice gs-notice--error gd-wholesale-no-print"
        >
          {error}
          {" "}
          Refresh the document before
          attempting to print again.
        </p>
      )}

      <Feedback
        loading={resource.loading}
        error={resource.error}
        retry={refresh}
      />

      {documentData && !blocked && (
        <div className="gd-wholesale-document-preview">
          <article
            ref={paper}
            id="gr-wholesale-print"
            className="gr-wholesale-print"
          >
            {documentData.kind === "blank" ? (
              <BlankOrderSheet
                rows={documentData.rows}
              />
            ) : (
              <SavedWholesaleDocument
                document={documentData}
              />
            )}
          </article>
        </div>
      )}
    </section>
  );
}

/* =========================================================
   AUTHORIZED WHOLESALE DOCUMENT REGISTER
   ========================================================= */

function DocumentRegister({
  api,
  staff,
  mode,
  access,
}: Props & {
  access: WholesaleAccess;
}) {
  const [search, setSearch] =
    useState("");

  const [query, setQuery] =
    useState("");

  const [locationId, setLocationId] =
    useState("");

  const [offset, setOffset] =
    useState(0);

  const [selection, setSelection] =
    useState<Selection | null>(null);

  const loader = useCallback(
    async () => {
      const current =
        await requireDocumentAccess(
          api,
          staff,
          mode,
        );

      if (
        locationId &&
        !current.items.some(
          location =>
            location.id === locationId,
        )
      ) {
        throw new Error(
          "This selling location is no longer available to your account.",
        );
      }

      const page =
        await loadWholesaleOrders(
          api,
          staff,
          locationId,
          query,
          offset,
        );

      await requireDocumentAccess(
        api,
        staff,
        mode,
      );

      return page;
    },

    [
      api,
      staff,
      mode,
      locationId,
      query,
      offset,
    ],
  );

  const orders =
    useResource(loader);

  const showFinancials =
    mode === "sales" &&
    access.canSell;

  function submitSearch(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    const next =
      normalizeSearch(search);

    if (
      next === query &&
      offset === 0
    ) {
      orders.refresh();
      return;
    }

    setQuery(next);
    setOffset(0);
  }

  if (selection) {
    return (
      <DocumentPreview
        key={
          selection.kind === "blank"
            ? `blank:${selection.rows}`
            : selection.orderId
        }
        api={api}
        staff={staff}
        mode={mode}
        selection={selection}
        close={() => {
          setSelection(null);
          orders.refresh();
        }}
        changeRows={rows =>
          setSelection({
            kind: "blank",
            rows,
          })
        }
      />
    );
  }

  return (
    <section className="gs-workspace">
      <header className="gs-heading">
        <div>
          <span className="gs-kicker">
            WHOLESALE / DOCUMENTS
          </span>

          <h2>
            {mode === "dispatch"
              ? "Supply documents"
              : "Wholesale documents"}
          </h2>

          <p>
            Retrieve existing business customer
            orders and print authorized documents.
          </p>
        </div>

        <span className="gs-state">
          <ShieldCheck size={14} />

          Read-only printing
        </span>
      </header>

      {mode === "sales" && (
        <div className="gs-form-grid">
          <article className="gs-panel">
            <FileText size={24} />

            <h3>
              Saved digital orders
            </h3>

            <p className="gs-muted">
              Find an existing order below to
              print its recorded products,
              package quantities and financial
              information.
            </p>
          </article>

          <article className="gs-panel">
            <Printer size={24} />

            <h3>
              Blank wholesale order sheet
            </h3>

            <p className="gs-muted">
              Print a clean form for handwritten
              business orders and supply requests.

              No sale or stock movement is created.
            </p>

            <div className="gs-actions">
              <button
                type="button"
                className="gd-primary"
                onClick={() =>
                  setSelection({
                    kind: "blank",
                    rows: 12,
                  })
                }
              >
                <Printer size={16} />

                Print blank sheet
              </button>
            </div>
          </article>
        </div>
      )}

      {mode === "dispatch" && (
        <section className="gs-panel">
          <div className="gs-section-heading">
            <h3>
              <Truck size={19} />

              Supply and delivery records
            </h3>
          </div>

          <p className="gs-muted">
            Documents in this workspace omit
            prices, received payments and
            outstanding balances.

            Printing does not confirm the
            physical handover of goods.
          </p>
        </section>
      )}

      <section className="gs-panel">
        <div className="gs-section-heading">
          <h3>Document register</h3>

          <button
            type="button"
            className="gd-secondary"
            disabled={orders.loading}
            onClick={orders.refresh}
          >
            <RefreshCw size={15} />

            Refresh
          </button>
        </div>

        <form
          className="gs-search"
          onSubmit={submitSearch}
        >
          <div className="gs-search-input">
            <Search size={17} />

            <input
              type="search"
              aria-label="Search wholesale documents"
              placeholder="Business name, contact or order reference"
              value={search}
              maxLength={100}
              onChange={event =>
                setSearch(
                  event.currentTarget.value,
                )
              }
            />
          </div>

          <select
            aria-label="Selling location"
            value={locationId}
            onChange={event => {
              setLocationId(
                event.currentTarget.value,
              );

              setOffset(0);
            }}
          >
            <option value="">
              All authorized locations
            </option>

            {access.items.map(
              location => (
                <option
                  key={location.id}
                  value={location.id}
                >
                  {location.name}
                </option>
              ),
            )}
          </select>

          <button
            type="submit"
            className="gd-primary"
          >
            Search
          </button>
        </form>

        <Feedback
          loading={orders.loading}
          error={orders.error}
          retry={orders.refresh}
        />

        {orders.data && (
          <>
            <div className="gs-table-scroll">
              <table className="gs-table">
                <thead>
                  <tr>
                    <th>
                      Reference / date
                    </th>

                    <th>
                      Business customer
                    </th>

                    <th>
                      Selling location
                    </th>

                    {showFinancials && (
                      <>
                        <th>Sale total</th>

                        <th>Balance</th>
                      </>
                    )}

                    <th>Dispatch</th>

                    <th>Document</th>
                  </tr>
                </thead>

                <tbody>
                  {orders.data.items.map(
                    order => (
                      <tr key={order.id}>
                        <td>
                          <strong
                            title={order.id}
                          >
                            {reference(
                              order.id,
                            )}
                          </strong>

                          <small>
                            {dateLabel(
                              order.created_at,
                            )}
                          </small>
                        </td>

                        <td>
                          <strong>
                            {order.business_name}
                          </strong>

                          <small>
                            {order.contact ||
                              "No contact"}
                          </small>
                        </td>

                        <td>
                          {access.items.find(
                            location =>
                              location.id ===
                              order.location_id,
                          )?.name ??
                            "Recorded location"}
                        </td>

                        {showFinancials && (
                          <>
                            <td>
                              {money(
                                order.total_minor,
                              )}
                            </td>

                            <td>
                              {money(
                                order.balance_minor,
                              )}
                            </td>
                          </>
                        )}

                        <td>
                          <span className="gs-state">
                            {order.dispatched_at
                              ? "Dispatched"
                              : "Awaiting dispatch"}
                          </span>
                        </td>

                        <td>
                          <button
                            type="button"
                            className="gd-secondary"
                            aria-label={
                              "Preview " +
                              reference(order.id)
                            }
                            onClick={() =>
                              setSelection({
                                kind: "saved",

                                orderId:
                                  order.id,
                              })
                            }
                          >
                            <FileText size={15} />

                            Preview
                          </button>
                        </td>
                      </tr>
                    ),
                  )}

                  {!orders.data.items.length && (
                    <tr>
                      <td
                        colSpan={
                          showFinancials
                            ? 7
                            : 5
                        }
                      >
                        No wholesale documents
                        match these filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <nav
              className="gs-pagination"
              aria-label="Wholesale document pages"
            >
              <button
                type="button"
                className="gd-secondary"
                disabled={
                  offset === 0 ||
                  orders.loading
                }
                onClick={() =>
                  setOffset(
                    Math.max(
                      0,
                      offset -
                        WHOLESALE_PAGE_SIZE,
                    ),
                  )
                }
              >
                <ArrowLeft size={15} />

                Previous
              </button>

              <span>
                Page{" "}

                {Math.floor(
                  offset /
                    WHOLESALE_PAGE_SIZE,
                ) + 1}
              </span>

              <button
                type="button"
                className="gd-secondary"
                disabled={
                  !orders.data.hasMore ||
                  orders.loading ||
                  offset +
                    WHOLESALE_PAGE_SIZE >
                    MAX_OFFSET
                }
                onClick={() =>
                  setOffset(
                    offset +
                      WHOLESALE_PAGE_SIZE,
                  )
                }
              >
                Next

                <ArrowRight size={15} />
              </button>
            </nav>
          </>
        )}
      </section>
    </section>
  );
}

/* =========================================================
   PROTECTED DOCUMENT STUDIO ENTRY POINT
   ========================================================= */

export function WholesaleDocumentsWorkspace({
  api,
  staff,
  mode,
}: Props) {
  const loader = useCallback(
    () =>
      requireDocumentAccess(
        api,
        staff,
        mode,
      ),

    [
      api,
      staff,
      mode,
    ],
  );

  const access =
    useResource(loader);

  if (!access.data) {
    return (
      <Feedback
        loading={access.loading}
        error={access.error}
        retry={access.refresh}
      />
    );
  }

  return (
    <DocumentRegister
      key={`${staff.id}:${staff.role}:${mode}`}
      api={api}
      staff={staff}
      mode={mode}
      access={access.data}
    />
  );
}
