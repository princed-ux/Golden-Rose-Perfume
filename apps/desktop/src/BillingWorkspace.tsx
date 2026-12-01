import {
  useCallback,
  useRef,
  useState,
  type FormEvent,
} from "react";

import {
  FileText,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";

import type {
  DesktopApi,
  StaffIdentity,
} from "./api";

import { money, UUID } from "./domain";
import { Modal } from "./dialogs";

import {
  billingDraftPayload,
  billingFilters,
  billingMinor,
  billingStatus,
  invoiceNumber,
  quoteReference,
  savedDocumentDraft,
  type BillingAction,
  type BillingPayload,
  type BillingStore,
} from "../../../src/lib/golden-rose/billing";

import {
  blankInvoiceDraft,
  blankInvoiceLine,
  calculateInvoiceDraft,
  draftUnitPrice,
  type InvoiceDraft,
  type InvoiceDraftLine,
} from "../../../src/lib/golden-rose/invoice-draft";

import {
  loadBilling,
  loadBillingDocument,
  saveBilling,
  isBillingMutation,
  type BillingDocument,
  type BillingFilters,
  type BillingMutation,
  type BillingRegisterData,
} from "./business-api";

import {
  useResource,
  useRecoverableMutation,
} from "./stock-hooks";

import "./stock-workspace.css";

/* =========================================================
   BILLING WORKSPACE CONTRACTS
   ========================================================= */

interface Props {
  api: DesktopApi;
  staff: StaffIdentity;
}

type RunBilling = (
  action: BillingAction,
  payload: BillingPayload,
) => void;

interface ProductChoice {
  id: string;
  name: string;
  sku: string | null;
  sizeMl: number | null;
  priceMinor: number;
}

interface CustomerChoice {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
}

function read(form: FormData, key: string) {
  return String(form.get(key) ?? "").trim();
}

function message(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Billing is temporarily unavailable.";
}

function documentReference(document: {
  id: string;
  kind: string;
  invoice_number: number | null;
}) {
  return document.kind === "quotation"
    ? quoteReference(document.id)
    : invoiceNumber(document.invoice_number) ||
      "Draft invoice";
}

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
  retry,
}: {
  loading: boolean;
  error: string;
  retry: () => void;
}) {
  if (loading) {
    return (
      <Notice>Retrieving billing records…</Notice>
    );
  }

  if (!error) return null;

  return (
    <section className="gs-recovery">
      <Notice error>{error}</Notice>

      <button
        className="gd-secondary"
        onClick={retry}
      >
        Retry
      </button>
    </section>
  );
}

/* =========================================================
   AUTHORIZED INVOICE PRODUCT LOOKUP

   This uses the dedicated billing catalogue instead
   of granting access to product administration.
   ========================================================= */

async function findProducts(
  api: DesktopApi,
  staff: StaffIdentity,
  search: string,
  offset: number,
): Promise<{
  items: ProductChoice[];
  hasMore: boolean;
}> {
  const access = await api.verify();

  if (
    access.kind !== "staff" ||
    access.staff.id !== staff.id ||
    access.staff.role !== staff.role
  ) {
    throw new Error(
      "Staff verification failed.",
    );
  }

  const { data, error } = await api.auth
    .rpc("gr_invoice_catalogue", {
      p_search: search.trim().slice(0, 100),
      p_offset: offset,
    })
    .abortSignal(AbortSignal.timeout(20000));

  if (
    error ||
    !data ||
    !Array.isArray(data.items) ||
    data.items.length > 20 ||
    typeof data.hasMore !== "boolean" ||
    !data.items.every((item: ProductChoice) =>
      item &&
      typeof item.id === "string" &&
      UUID.test(item.id) &&
      typeof item.name === "string" &&
      (item.sku === null || typeof item.sku === "string") &&
      Number.isSafeInteger(item.priceMinor) &&
      item.priceMinor > 0 &&
      item.priceMinor <= 100000000000 &&
      (
        item.sizeMl === null ||
        (
          typeof item.sizeMl === "number" &&
          Number.isFinite(item.sizeMl) &&
          item.sizeMl >= 0
        )
      ),
    )
  ) {
    throw new Error(
      "The authorized invoice catalogue could not be retrieved.",
    );
  }

  return {
    items: data.items,
    hasMore: data.hasMore,
  };
}

async function findCustomers(
  api: DesktopApi,
  staff: StaffIdentity,
  storeId: string,
  search: string,
): Promise<CustomerChoice[]> {
  if (!UUID.test(storeId) || search.length < 2) {
    return [];
  }

  const access = await api.verify();

  if (
    access.kind !== "staff" ||
    access.staff.id !== staff.id ||
    access.staff.role !== staff.role
  ) {
    throw new Error(
      "Staff verification failed.",
    );
  }

  const { data, error } = await api.auth
    .rpc("gr_billing", {
      p_action: "customers",
      p_payload: {
        storeId,
        search: search.slice(0, 100),
      },
    })
    .abortSignal(AbortSignal.timeout(20000));

  if (
    error ||
    !Array.isArray(data) ||
    data.length > 15 ||
    !data.every((item: CustomerChoice) =>
      item &&
      typeof item.id === "string" &&
      UUID.test(item.id) &&
      typeof item.full_name === "string" &&
      (item.email === null || typeof item.email === "string") &&
      (item.phone === null || typeof item.phone === "string"),
    )
  ) {
    throw new Error(
      "Customer lookup is temporarily unavailable.",
    );
  }

  return data;
}

/* =========================================================
   PRODUCT PICKER
   ========================================================= */

function ProductPicker({
  api,
  staff,
  select,
  close,
}: Props & {
  select: (item: ProductChoice) => void;
  close: () => void;
}) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);

  const loader = useCallback(
    () => findProducts(api, staff, query, offset),
    [api, staff, query, offset],
  );

  const products = useResource(loader);

  return (
    <Modal
      title="Find invoice products"
      close={close}
    >
      <section className="gs-workspace">
        <form
          className="gs-search"
          onSubmit={event => {
            event.preventDefault();
            setQuery(search.trim());
            setOffset(0);
          }}
        >
          <div className="gs-search-input">
            <Search size={17} />

            <input
              value={search}
              onChange={event =>
                setSearch(event.target.value)
              }
              placeholder="Fragrance, SKU or barcode"
              aria-label="Search invoice products"
              maxLength={100}
              autoFocus
            />
          </div>

          <button
            className="gd-primary"
            type="submit"
          >
            Search
          </button>
        </form>

        <Feedback
          loading={products.loading}
          error={products.error}
          retry={products.refresh}
        />

        {products.data?.items.map(item => (
          <button
            key={item.id}
            className="gd-quick-action"
            onClick={() => select(item)}
          >
            <span className="gd-quick-label">
              <strong>{item.name}</strong>

              <small>
                {[
                  item.sku,
                  item.sizeMl
                    ? `${item.sizeMl} ml`
                    : "",
                  money(item.priceMinor),
                ].filter(Boolean).join(" · ")}
              </small>
            </span>

            <Plus size={17} />
          </button>
        ))}

        {products.data &&
          !products.data.items.length && (
            <Notice>No matching products.</Notice>
          )}

        <nav className="gs-pagination">
          <button
            className="gd-secondary"
            disabled={offset === 0 || products.loading}
            onClick={() =>
              setOffset(value => Math.max(0, value - 20))
            }
          >
            Previous
          </button>

          <span>
            Page {Math.floor(offset / 20) + 1}
          </span>

          <button
            className="gd-secondary"
            disabled={
              !products.data?.hasMore ||
              products.loading ||
              offset + 20 > 1000000
            }
            onClick={() => setOffset(value => value + 20)}
          >
            Next
          </button>
        </nav>
      </section>
    </Modal>
  );
}

/* =========================================================
   CUSTOMER PICKER
   ========================================================= */

function CustomerPicker({
  api,
  staff,
  storeId,
  select,
}: Props & {
  storeId: string;
  select: (item: CustomerChoice) => void;
}) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");

  const loader = useCallback(
    () => findCustomers(api, staff, storeId, query),
    [api, staff, storeId, query],
  );

  const customers = useResource(loader);

  return (
    <section className="gs-panel">
      <h3>Find an existing customer</h3>

      <div className="gs-search">
        <div className="gs-search-input">
          <Search size={16} />

          <input
            value={search}
            onChange={event =>
              setSearch(event.target.value)
            }
            placeholder="Customer name, email or phone"
            aria-label="Search billing customers"
            maxLength={100}
          />
        </div>

        <button
          className="gd-secondary"
          type="button"
          disabled={search.trim().length < 2}
          onClick={() => setQuery(search.trim())}
        >
          Find customer
        </button>
      </div>

      {query && (
        <Feedback
          loading={customers.loading}
          error={customers.error}
          retry={customers.refresh}
        />
      )}

      {customers.data?.map(customer => (
        <button
          key={customer.id}
          type="button"
          className="gd-quick-action"
          onClick={() => select(customer)}
        >
          <span className="gd-quick-label">
            <strong>{customer.full_name}</strong>
            <small>
              {customer.email ||
                customer.phone ||
                "Existing customer"}
            </small>
          </span>
        </button>
      ))}

      {query &&
        customers.data &&
        !customers.data.length && (
          <Notice>
            No matching customers. Enter the recipient manually.
          </Notice>
        )}
    </section>
  );
}

/* =========================================================
   DRAFT INVOICE / QUOTATION EDITOR
   ========================================================= */

function DraftEditor({
  api,
  staff,
  register,
  document,
  disabled,
  run,
}: Props & {
  register: BillingRegisterData;
  document: BillingDocument | null;
  disabled: boolean;
  run: RunBilling;
}) {
  const [storeId, setStoreId] = useState(
    document?.location_id ||
      register.stores.find(store => store.active)?.id ||
      "",
  );

  const [draft, setDraft] = useState<InvoiceDraft>(
    () =>
      document
        ? savedDocumentDraft(document)
        : {
            ...blankInvoiceDraft(),
            issueDate: register.today,
            dueDate: register.today,
          },
  );

  const [pickingProduct, setPickingProduct] =
    useState(false);

  const [error, setError] = useState("");

  const nextId = useRef(
    Math.max(
      0,
      ...draft.lines.map(line => line.id),
    ) + 1,
  );

  const store = register.stores.find(
    item => item.id === storeId,
  );

  const taxRate =
    store?.taxBps == null
      ? ""
      : draftUnitPrice(store.taxBps);

  const currentDraft = {
    ...draft,
    taxRate,
  };

  const calculation =
    calculateInvoiceDraft(currentDraft);

  function patch(
    value: Partial<InvoiceDraft>,
  ) {
    setDraft(current => ({
      ...current,
      ...value,
    }));
  }

  function patchLine(
    id: number,
    value: Partial<InvoiceDraftLine>,
  ) {
    setDraft(current => ({
      ...current,
      lines: current.lines.map(line =>
        line.id === id
          ? { ...line, ...value }
          : line,
      ),
    }));
  }

  function addProduct(item: ProductChoice) {
    if (draft.lines.length >= 30) {
      setError("A document supports up to 30 lines.");
      return;
    }

    const line: InvoiceDraftLine = {
      id: nextId.current++,
      variantId: item.id,

      description:
        item.name +
        (
          item.sizeMl
            ? ` · ${item.sizeMl} ml`
            : ""
        ),

      sku: item.sku ?? "",
      quantity: "1",
      unitPrice: draftUnitPrice(item.priceMinor),
    };

    setDraft(current => ({
      ...current,

      lines: [
        ...current.lines.filter(
          item =>
            item.description.trim() ||
            item.unitPrice.trim() ||
            item.variantId,
        ),
        line,
      ],
    }));

    setPickingProduct(false);
    setError("");
  }

  function submit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (disabled) return;

    if (!store?.active) {
      setError("Select an active billing store.");
      return;
    }

    if (!calculation.valid) {
      setError(calculation.issues.join(" "));
      return;
    }

    try {
      const payload = billingDraftPayload(
        currentDraft,
        storeId,
        document,
      );

      setError("");
      run("save", payload);

    } catch (issue) {
      setError(message(issue));
    }
  }

  return (
    <section className="gs-panel">
      <div className="gs-section-heading">
        <h3>
          {document ? "Edit saved draft" : "New billing document"}
        </h3>

        <span className="gs-state">
          Draft · not issued
        </span>
      </div>

      <Notice error>{error}</Notice>

      <form onSubmit={submit}>
        <fieldset disabled={disabled}>
          <div className="gs-form-grid">
            <label>
              Document type

              <select
                value={draft.kind}
                disabled={Boolean(document)}
                onChange={event =>
                  patch({
                    kind:
                      event.target.value === "invoice"
                        ? "invoice"
                        : "quotation",
                  })
                }
              >
                <option value="quotation">
                  Quotation
                </option>

                <option value="invoice">
                  Invoice
                </option>
              </select>
            </label>

            <label>
              Selling location

              <select
                value={storeId}
                disabled={Boolean(document)}
                required
                onChange={event => {
                  setStoreId(event.target.value);

                  patch({
                    customerId: undefined,
                    recipient: "",
                    email: "",
                    phone: "",
                  });
                }}
              >
                <option value="">
                  Select store
                </option>

                {register.stores
                  .filter(item =>
                    item.active || item.id === storeId,
                  )
                  .map(item => (
                    <option
                      key={item.id}
                      value={item.id}
                    >
                      {item.name}
                    </option>
                  ))}
              </select>
            </label>
          </div>

          {storeId && (
            <CustomerPicker
              key={storeId}
              api={api}
              staff={staff}
              storeId={storeId}
              select={customer =>
                patch({
                  customerId: customer.id,
                  recipient: customer.full_name,
                  email: customer.email ?? "",
                  phone: customer.phone ?? "",
                })
              }
            />
          )}

          {draft.customerId && (
            <div className="gs-actions">
              <span className="gs-state">
                Existing customer selected
              </span>

              <button
                type="button"
                className="gd-secondary"
                onClick={() =>
                  patch({ customerId: undefined })
                }
              >
                Use manual recipient
              </button>
            </div>
          )}

          <div className="gs-form-grid">
            <label>
              Customer / recipient name

              <input
                value={draft.recipient}
                onChange={event =>
                  patch({ recipient: event.target.value })
                }
                readOnly={Boolean(draft.customerId)}
                maxLength={120}
                required
              />
            </label>

            <label>
              Company name

              <input
                value={draft.company}
                onChange={event =>
                  patch({ company: event.target.value })
                }
                maxLength={150}
              />
            </label>

            <label>
              Email

              <input
                type="email"
                value={draft.email}
                readOnly={Boolean(draft.customerId)}
                onChange={event =>
                  patch({ email: event.target.value })
                }
                maxLength={254}
              />
            </label>

            <label>
              Phone

              <input
                value={draft.phone}
                readOnly={Boolean(draft.customerId)}
                onChange={event =>
                  patch({ phone: event.target.value })
                }
                maxLength={30}
              />
            </label>

            <label className="gs-full">
              Billing address

              <textarea
                value={draft.address}
                onChange={event =>
                  patch({ address: event.target.value })
                }
                maxLength={500}
                rows={2}
              />
            </label>

            <label>
              Document date

              <input
                type="date"
                value={draft.issueDate}
                required
                onChange={event =>
                  patch({ issueDate: event.target.value })
                }
              />
            </label>

            <label>
              Due / expiry date

              <input
                type="date"
                value={draft.dueDate}
                min={draft.issueDate}
                required
                onChange={event =>
                  patch({ dueDate: event.target.value })
                }
              />
            </label>
          </div>

          {/* DOCUMENT ITEMS */}

          <div className="gs-section-heading">
            <h3>Document items</h3>

            <div className="gs-actions">
              <button
                className="gd-secondary"
                type="button"
                disabled={draft.lines.length >= 30}
                onClick={() => setPickingProduct(true)}
              >
                <Search size={15} />
                Find product
              </button>

              <button
                className="gd-secondary"
                type="button"
                disabled={draft.lines.length >= 30}
                onClick={() =>
                  setDraft(current => ({
                    ...current,
                    lines: [
                      ...current.lines,
                      blankInvoiceLine(nextId.current++),
                    ],
                  }))
                }
              >
                <Plus size={15} />
                Custom line
              </button>
            </div>
          </div>

          <div className="gs-table-scroll">
            <table className="gs-table">
              <thead>
                <tr>
                  <th>Description</th>
                  <th>SKU</th>
                  <th>Quantity</th>
                  <th>Unit price (₦)</th>
                  <th>Amount</th>
                  <th>Remove</th>
                </tr>
              </thead>

              <tbody>
                {draft.lines.map((line, index) => (
                  <tr key={line.id}>
                    <td>
                      <input
                        aria-label={`Description ${index + 1}`}
                        value={line.description}
                        readOnly={Boolean(line.variantId)}
                        onChange={event =>
                          patchLine(line.id, {
                            description: event.target.value,
                          })
                        }
                        placeholder="Product or service"
                        maxLength={300}
                        required
                      />
                    </td>

                    <td>
                      <input
                        aria-label={`SKU ${index + 1}`}
                        value={line.sku}
                        readOnly={Boolean(line.variantId)}
                        onChange={event =>
                          patchLine(line.id, {
                            sku: event.target.value,
                          })
                        }
                        maxLength={100}
                      />
                    </td>

                    <td>
                      <input
                        aria-label={`Quantity ${index + 1}`}
                        type="number"
                        value={line.quantity}
                        min={1}
                        max={10000}
                        step={1}
                        onChange={event =>
                          patchLine(line.id, {
                            quantity: event.target.value,
                          })
                        }
                        required
                      />
                    </td>

                    <td>
                      <input
                        aria-label={`Price ${index + 1}`}
                        inputMode="decimal"
                        value={line.unitPrice}
                        readOnly={Boolean(line.variantId)}
                        onChange={event =>
                          patchLine(line.id, {
                            unitPrice: event.target.value,
                          })
                        }
                        required
                      />
                    </td>

                    <td>
                      {money(
                        calculation.rows[index]?.amount ?? 0,
                      )}
                    </td>

                    <td>
                      <button
                        type="button"
                        className="gd-secondary"
                        aria-label={`Remove line ${index + 1}`}
                        disabled={draft.lines.length === 1}
                        onClick={() =>
                          setDraft(current => ({
                            ...current,
                            lines: current.lines.filter(
                              item => item.id !== line.id,
                            ),
                          }))
                        }
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="gs-muted">
            Catalogue prices are verified again by the
            server when saving. Custom items cannot reuse
            an existing catalogue SKU.
          </p>

          <div className="gs-form-grid">
            <label>
              Discount (₦)

              <input
                value={draft.discount}
                inputMode="decimal"
                onChange={event =>
                  patch({ discount: event.target.value })
                }
                required
              />
            </label>

            <label>
              Configured tax rate

              <input
                value={
                  taxRate
                    ? `${taxRate}%`
                    : "Not configured"
                }
                readOnly
              />
            </label>

            <label className="gs-full">
              Payment terms

              <textarea
                value={draft.paymentTerms}
                onChange={event =>
                  patch({
                    paymentTerms: event.target.value,
                  })
                }
                maxLength={2000}
                rows={2}
              />
            </label>

            <label className="gs-full">
              Additional notes

              <textarea
                value={draft.notes}
                onChange={event =>
                  patch({ notes: event.target.value })
                }
                maxLength={2000}
                rows={2}
              />
            </label>
          </div>

          <div className="gs-metric-grid">
            {[
              ["Subtotal", calculation.subtotal],
              ["Discount", calculation.discount],
              ["Tax estimate", calculation.tax],
              ["Draft total", calculation.total],
            ].map(([label, amount]) => (
              <article
                className="gs-metric"
                key={String(label)}
              >
                <span>{label}</span>
                <strong>{money(Number(amount))}</strong>
              </article>
            ))}
          </div>

          {store?.taxBps == null && (
            <Notice>
              Billing tax configuration is incomplete.
              This document can be saved as a draft,
              but cannot be finalized yet.
            </Notice>
          )}

          <button
            className="gd-primary"
            type="submit"
          >
            <FileText size={17} />
            Save draft
          </button>
        </fieldset>
      </form>

      {pickingProduct && (
        <ProductPicker
          api={api}
          staff={staff}
          close={() => setPickingProduct(false)}
          select={addProduct}
        />
      )}
    </section>
  );
}

/* =========================================================
   BILLING STORE CONFIGURATION
   ========================================================= */

function IssuerConfiguration({
  store,
  disabled,
  run,
}: {
  store: BillingStore;
  disabled: boolean;
  run: RunBilling;
}) {
  const [error, setError] = useState("");

  function submit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    const values = new FormData(event.currentTarget);

    const taxBps = billingMinor(
      read(values, "taxRate"),
    );

    if (taxBps === null || taxBps > 10000) {
      setError("Enter a verified tax rate between 0 and 100%.");
      return;
    }

    if (
      !window.confirm(
        "Confirm these are the verified business identity and tax settings for this store?",
      )
    ) {
      return;
    }

    setError("");

    run("configure", {
      storeId: store.id,
      name: read(values, "name"),
      address: read(values, "address"),
      contact: read(values, "contact"),
      taxId: read(values, "taxId"),
      taxBasis: read(values, "taxBasis"),
      taxBps,
    });
  }

  return (
    <details className="gs-variant">
      <summary>
        Billing identity — {store.name}
      </summary>

      <form onSubmit={submit}>
        <fieldset disabled={disabled}>
          <div className="gs-form-grid">
            <label>
              Legal / trading name

              <input
                name="name"
                defaultValue={store.identity?.name ?? ""}
                required
                minLength={2}
                maxLength={150}
              />
            </label>

            <label>
              Business contact

              <input
                name="contact"
                defaultValue={store.identity?.contact ?? ""}
                required
                minLength={3}
                maxLength={254}
              />
            </label>

            <label className="gs-full">
              Business address

              <textarea
                name="address"
                defaultValue={store.identity?.address ?? ""}
                required
                minLength={5}
                maxLength={500}
              />
            </label>

            <label>
              Tax identification number

              <input
                name="taxId"
                defaultValue={store.identity?.taxId ?? ""}
                maxLength={100}
              />
            </label>

            <label>
              Verified tax rate (%)

              <input
                name="taxRate"
                inputMode="decimal"
                defaultValue={
                  store.taxBps === null
                    ? ""
                    : draftUnitPrice(store.taxBps)
                }
                required
              />
            </label>

            <label className="gs-full">
              Tax basis / verification reference

              <textarea
                name="taxBasis"
                defaultValue={store.taxBasis ?? ""}
                required
                minLength={3}
                maxLength={500}
              />
            </label>
          </div>

          <Notice error>{error}</Notice>

          <button
            className="gd-primary"
            type="submit"
          >
            Save verified billing configuration
          </button>
        </fieldset>
      </form>
    </details>
  );
}

/* =========================================================
   DOCUMENT PREVIEW AND PRINTING
   ========================================================= */

function DocumentPrint({
  document,
  close,
}: {
  document: BillingDocument;
  close: () => void;
}) {
  const [error, setError] = useState("");

  const draft = document.state === "draft";

  async function print() {
    try {
      const { isTauri, invoke } =
        await import("@tauri-apps/api/core");

      if (isTauri()) {
        await invoke("print_receipt");
      } else {
        window.print();
      }

    } catch {
      setError(
        "Printing is unavailable. Check the printer setup.",
      );
    }
  }

  return (
    <Modal
      title="Document preview"
      className="receipt-modal gd-invoice-print"
      close={close}
    >
      {/* Override the receipt print dimensions only
          while an invoice preview is open. */}

      <style>{`
        .gd-invoice-print {
          width: min(860px, 94vw);
        }

        .gd-invoice-print #receipt-paper {
          width: 100%;
          padding: 28px;
          box-sizing: border-box;
          color: #202020;
          background: #ffffff;
        }

        .gd-invoice-print table {
          width: 100%;
          border-collapse: collapse;
          color: #202020;
        }

        .gd-invoice-print th,
        .gd-invoice-print td {
          text-align: left;
          padding: 10px;
          border-bottom: 1px solid #dddddd;
        }

        .gd-invoice-print h2,
        .gd-invoice-print h3 {
          color: #202020;
        }

        @media print {
          @page {
            size: A4 portrait;
            margin: 12mm;
          }

          .gd-invoice-print.modal:has(#receipt-paper) {
            width: 186mm !important;
            max-width: none !important;
            min-height: 0 !important;
          }

          .gd-invoice-print #receipt-paper {
            width: 100% !important;
            padding: 0 !important;
            font-size: 11pt !important;
          }

          .gd-invoice-print tr {
            break-inside: avoid;
          }

          .gd-invoice-print thead {
            display: table-header-group;
          }
        }
      `}</style>

      <article
        id="receipt-paper"
        className="receipt-paper"
      >
        <h2>
          {document.issuer?.name || "Golden Rose Perfume"}
        </h2>

        {document.issuer && (
          <>
            <p>{document.issuer.address}</p>
            <p>{document.issuer.contact}</p>

            {document.issuer.taxId && (
              <p>Tax ID: {document.issuer.taxId}</p>
            )}
          </>
        )}

        <h3>
          {document.kind === "quotation"
            ? "QUOTATION"
            : "INVOICE"}
        </h3>

        {draft && (
          <p>
            <strong>DRAFT — NOT ISSUED</strong>
          </p>
        )}

        {document.state === "voided" && (
          <p><strong>VOIDED DOCUMENT</strong></p>
        )}

        <p>{documentReference(document)}</p>

        <p>
          Status: {billingStatus[document.status]}
        </p>

        <p>
          Date: {document.issue_date}
          {" · "}
          Due / expiry: {document.due_date}
        </p>

        <hr />

        <p>
          <strong>Bill to: {document.customer.recipient}</strong>
        </p>

        {[
          document.customer.company,
          document.customer.address,
          document.customer.email,
          document.customer.phone,
        ].filter(Boolean).map((value, index) => (
          <p key={index}>{value}</p>
        ))}

        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th>Qty</th>
              <th>Unit price</th>
              <th>Total</th>
            </tr>
          </thead>

          <tbody>
            {document.lines.map((line, index) => (
              <tr key={index}>
                <td>
                  {line.description}
                  {line.sku && (
                    <small> · {line.sku}</small>
                  )}
                </td>

                <td>{line.quantity}</td>
                <td>{money(line.unitPriceMinor)}</td>
                <td>{money(line.lineTotalMinor)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl>
          {[
            ["Subtotal", document.subtotal_minor],
            ["Discount", document.discount_minor],
            ["Tax", document.tax_minor],
            ["Total", document.total_minor],
            ["Verified payments", document.paid_minor],
          ].map(([label, amount]) => (
            <div key={String(label)}>
              <dt>{label}</dt>
              <dd>{money(Number(amount))}</dd>
            </div>
          ))}

          {document.balance_minor !== null && (
            <div className="receipt-total">
              <dt>Outstanding balance</dt>

              <dd>
                {money(document.balance_minor)}
              </dd>
            </div>
          )}
        </dl>

        {document.tax_bps === null && (
          <p>Tax setting has not been verified.</p>
        )}

        {document.terms && (
          <p>Terms: {document.terms}</p>
        )}

        {document.notes && (
          <p>Notes: {document.notes}</p>
        )}

        <p>
          {document.kind === "quotation"
            ? "Quotation — not evidence of payment."
            : draft
              ? "Preview only. This invoice has not been issued."
              : "Payments are reflected only when verified."}
        </p>
      </article>

      <Notice error>{error}</Notice>

      <button
        className="gd-primary print-button"
        onClick={() => void print()}
      >
        <Printer size={17} />
        Print {draft ? "draft preview" : "document"}
      </button>
    </Modal>
  );
}

/* =========================================================
   SAVED DOCUMENT WORKFLOW
   ========================================================= */

function SavedDocument({
  api,
  staff,
  id,
  register,
  disabled,
  run,
  close,
}: Props & {
  id: string;
  register: BillingRegisterData;
  disabled: boolean;
  run: RunBilling;
  close: () => void;
}) {
  const loader = useCallback(
    () => loadBillingDocument(api, staff, id),
    [api, staff, id],
  );

  const resource = useResource(loader);
  const document = resource.data;

  const [editing, setEditing] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [error, setError] = useState("");

  if (!document) {
    return (
      <section className="gs-panel">
        <Feedback
          loading={resource.loading}
          error={resource.error}
          retry={resource.refresh}
        />

        <button
          className="gd-secondary"
          onClick={close}
        >
          Close
        </button>
      </section>
    );
  }

  const base = {
    id: document.id,
    revision: document.revision,
  };

  const draft = document.state === "draft";
  const issued = document.state === "issued";

  const balance = document.balance_minor ?? 0;

  function submitForm(
    action: BillingAction,
    event: FormEvent<HTMLFormElement>,
    fields: string[],
  ) {
    event.preventDefault();

    const values = new FormData(event.currentTarget);
    const payload: BillingPayload = { ...base };

    for (const field of fields) {
      payload[field] = read(values, field);
    }

    if (action === "propose_payment") {
      const amount = billingMinor(
        read(values, "amount"),
      );

      if (amount === null || amount <= 0 || amount > balance) {
        setError("Enter a payment within the outstanding balance.");
        return;
      }

      payload.amountMinor = amount;
    }

    if (action === "apply_pos") {
      const receipt = read(values, "receiptNumber");

      if (!/^[1-9]\d{0,14}$/.test(receipt)) {
        setError("Enter the original numeric POS receipt number.");
        return;
      }

      payload.receiptNumber = Number(receipt);
    }

    if (
      !window.confirm(
        "Confirm this billing operation?",
      )
    ) {
      return;
    }

    setError("");
    run(action, payload);
  }

  return (
    <section className="gs-workspace">
      <header className="gs-panel">
        <div className="gs-section-heading">
          <div>
            <h3>{documentReference(document)}</h3>

            <p className="gs-muted">
              {document.customer.recipient}
              {" · "}
              {document.location_name}
            </p>
          </div>

          <span className="gs-state">
            {billingStatus[document.status]}
          </span>
        </div>

        <div className="gs-actions">
          <button
            className="gd-secondary"
            onClick={() => setPrinting(true)}
          >
            <Printer size={16} />
            Preview / print
          </button>

          {draft && !document.original_quote_id && (
            <button
              className="gd-secondary"
              disabled={disabled}
              onClick={() => setEditing(value => !value)}
            >
              {editing ? "Close editor" : "Edit draft"}
            </button>
          )}

          <button
            className="gd-secondary"
            onClick={close}
          >
            Close document
          </button>
        </div>
      </header>

      {editing ? (
        <DraftEditor
          api={api}
          staff={staff}
          register={register}
          document={document}
          disabled={disabled}
          run={run}
        />
      ) : (
        <>
          <div className="gs-metric-grid">
            {[
              ["Document total", document.total_minor],
              ["Verified payments", document.paid_minor],
              ["Outstanding", document.balance_minor],
            ].map(([label, value]) => (
              <article
                className="gs-metric"
                key={String(label)}
              >
                <span>{label}</span>

                <strong>
                  {value === null
                    ? "—"
                    : money(Number(value))}
                </strong>
              </article>
            ))}
          </div>

          <section className="gs-panel">
            <h3>Document items</h3>

            <div className="gs-table-scroll">
              <table className="gs-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Quantity</th>
                    <th>Unit price</th>
                    <th>Amount</th>
                  </tr>
                </thead>

                <tbody>
                  {document.lines.map((line, index) => (
                    <tr key={index}>
                      <td>
                        {line.description}
                        <small>{line.sku}</small>
                      </td>

                      <td>{line.quantity}</td>
                      <td>{money(line.unitPriceMinor)}</td>
                      <td>{money(line.lineTotalMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <Notice error>{error}</Notice>

          {draft && document.kind === "invoice" && (
            <section className="gs-panel">
              <h3>Issue invoice</h3>

              <p className="gs-muted">
                Finalizing assigns the official invoice number.
                It does not create a POS sale or deduct stock.
              </p>

              <button
                className="gd-primary"
                disabled={disabled}
                onClick={() => {
                  if (
                    window.confirm(
                      "Issue this invoice using the verified store billing details?",
                    )
                  ) {
                    run("issue", base);
                  }
                }}
              >
                Issue official invoice
              </button>
            </section>
          )}

          {draft && document.kind === "quotation" && (
            <section className="gs-panel">
              <h3>Record quotation acceptance</h3>

              <form
                onSubmit={event =>
                  submitForm("accept", event, ["reason"])
                }
              >
                <fieldset disabled={disabled}>
                  <label>
                    Customer acceptance reference

                    <input
                      name="reason"
                      placeholder="e.g. Customer accepted via WhatsApp"
                      minLength={3}
                      maxLength={500}
                      required
                    />
                  </label>

                  <button className="gd-primary" type="submit">
                    Accept quotation
                  </button>
                </fieldset>
              </form>
            </section>
          )}

          {document.kind === "quotation" &&
            document.state === "accepted" && (
              <section className="gs-panel">
                <h3>Convert to invoice</h3>

                <form
                  onSubmit={event =>
                    submitForm("convert", event, ["dueDate"])
                  }
                >
                  <fieldset disabled={disabled}>
                    <label>
                      Invoice due date

                      <input
                        name="dueDate"
                        type="date"
                        min={register.today}
                        defaultValue={register.today}
                        required
                      />
                    </label>

                    <button className="gd-primary" type="submit">
                      Create corresponding invoice
                    </button>
                  </fieldset>
                </form>
              </section>
            )}

          {issued && (
            <>
              <section className="gs-panel">
                <h3>Payment records</h3>

                {!document.payments.length && (
                  <p className="gs-muted">
                    No payments recorded.
                  </p>
                )}

                {document.payments.map(payment => (
                  <article
                    className="gs-panel"
                    key={payment.id}
                  >
                    <div className="gs-section-heading">
                      <strong>
                        {money(payment.amount_minor)}
                      </strong>

                      <span className="gs-state">
                        {payment.status}
                      </span>
                    </div>

                    <p>
                      {payment.source} · {payment.reference}
                    </p>

                    {payment.evidence && (
                      <p className="gs-muted">
                        {payment.evidence}
                      </p>
                    )}

                    {payment.review_note && (
                      <p className="gs-muted">
                        Review: {payment.review_note}
                      </p>
                    )}

                    {register.canReviewPayments &&
                      payment.canReview &&
                      payment.status === "pending" && (
                        <form
                          onSubmit={event => {
                            event.preventDefault();

                            const values = new FormData(
                              event.currentTarget,
                            );

                            if (
                              window.confirm(
                                "Confirm your independent payment review?",
                              )
                            ) {
                              run("review_payment", {
                                ...base,
                                paymentId: payment.id,
                                decision: read(values, "decision"),
                                reason: read(values, "reason"),
                              });
                            }
                          }}
                        >
                          <fieldset disabled={disabled}>
                            <div className="gs-form-grid">
                              <label>
                                Review decision

                                <select name="decision">
                                  <option value="verified">
                                    Verified
                                  </option>

                                  <option value="rejected">
                                    Rejected
                                  </option>
                                </select>
                              </label>

                              <label>
                                Review reference

                                <input
                                  name="reason"
                                  minLength={3}
                                  maxLength={500}
                                  required
                                />
                              </label>
                            </div>

                            <button
                              className="gd-primary"
                              type="submit"
                            >
                              Submit independent review
                            </button>
                          </fieldset>
                        </form>
                      )}
                  </article>
                ))}
              </section>

              {balance > 0 && (
                <>
                  <section className="gs-panel">
                    <h3>Allocate existing POS payment</h3>

                    <form
                      onSubmit={event =>
                        submitForm(
                          "apply_pos",
                          event,
                          ["receiptNumber"],
                        )
                      }
                    >
                      <fieldset disabled={disabled}>
                        <label>
                          Completed POS receipt number

                          <input
                            name="receiptNumber"
                            inputMode="numeric"
                            placeholder="e.g. 105"
                            required
                          />
                        </label>

                        <button className="gd-primary" type="submit">
                          Allocate payment
                        </button>
                      </fieldset>
                    </form>
                  </section>

                  <section className="gs-panel">
                    <h3>Submit offline payment evidence</h3>

                    <form
                      onSubmit={event =>
                        submitForm(
                          "propose_payment",
                          event,
                          ["reference", "evidence"],
                        )
                      }
                    >
                      <fieldset disabled={disabled}>
                        <div className="gs-form-grid">
                          <label>
                            Amount (₦)

                            <input
                              name="amount"
                              inputMode="decimal"
                              required
                            />
                          </label>

                          <label>
                            Payment reference

                            <input
                              name="reference"
                              minLength={3}
                              maxLength={120}
                              required
                            />
                          </label>

                          <label className="gs-full">
                            Evidence / verification details

                            <textarea
                              name="evidence"
                              minLength={10}
                              maxLength={500}
                              required
                            />
                          </label>
                        </div>

                        <p className="gs-muted">
                          A different authorized reviewer must
                          verify this evidence before the balance
                          is reduced.
                        </p>

                        <button className="gd-primary" type="submit">
                          Submit for verification
                        </button>
                      </fieldset>
                    </form>
                  </section>
                </>
              )}

              {staff.role === "owner" &&
                document.paid_minor === 0 &&
                !document.payments.some(
                  item => item.status === "pending",
                ) && (
                  <section className="gs-panel">
                    <h3>Void invoice</h3>

                    <form
                      onSubmit={event =>
                        submitForm("void", event, ["reason"])
                      }
                    >
                      <fieldset disabled={disabled}>
                        <label>
                          Reason

                          <input
                            name="reason"
                            minLength={3}
                            maxLength={500}
                            required
                          />
                        </label>

                        <button
                          className="gd-secondary"
                          type="submit"
                        >
                          Void invoice
                        </button>
                      </fieldset>
                    </form>
                  </section>
                )}
            </>
          )}
        </>
      )}

      {printing && (
        <DocumentPrint
          document={document}
          close={() => setPrinting(false)}
        />
      )}
    </section>
  );
}

/* =========================================================
   MAIN NATIVE BILLING REGISTER
   ========================================================= */

export function DesktopBilling({
  api,
  staff,
}: Props) {
  const [filters, setFilters] =
    useState<BillingFilters>({ ...billingFilters });

  const [search, setSearch] = useState("");

  const [creating, setCreating] = useState(false);

  const [selected, setSelected] =
    useState<string | null>(null);

  const [revision, setRevision] = useState(0);

  const [notice, setNotice] = useState("");

  const loader = useCallback(
    () => loadBilling(api, staff, filters),
    [api, staff, filters],
  );

  const register = useResource(loader);
  const data = register.data;

  const mutation = useRecoverableMutation<
    BillingMutation,
    BillingDocument | { configured: true }
  >({
    storageKey:
      `golden-rose-desktop-billing:${staff.id}`,

    validate: isBillingMutation,

    send: request =>
      saveBilling(api, staff, request),
  });

  const disabled =
    mutation.busy ||
    mutation.blocked ||
    Boolean(mutation.pending);

  function saved(
    result: BillingDocument | { configured: true },
  ) {
    setNotice(
      "Billing operation confirmed by the database.",
    );

    if ("id" in result) {
      setCreating(false);
      setSelected(result.id);
    }

    setRevision(value => value + 1);

    register.refresh();
  }

  const run: RunBilling = (action, payload) => {
    if (disabled) return;

    setNotice("");

    void mutation.start(
      {
        action,
        payload: {
          ...payload,
          requestKey: crypto.randomUUID(),
        },
      },
      saved,
    );
  };

  return (
    <section className="gs-workspace">
      <header className="gs-heading">
        <div>
          <span className="gs-kicker">
            BUSINESS BILLING
          </span>

          <h2>Invoices & quotations</h2>

          <p>
            Manage saved documents, official invoices
            and verified customer payment allocations.
          </p>
        </div>

        <div className="gs-actions">
          <button
            className="gd-secondary"
            disabled={register.loading || mutation.busy}
            onClick={register.refresh}
          >
            <RefreshCw size={16} />
            Refresh
          </button>

          <button
            className="gd-primary"
            disabled={!data || disabled}
            onClick={() => {
              setSelected(null);
              setCreating(value => !value);
            }}
          >
            <Plus size={17} />
            {creating ? "Close draft" : "New document"}
          </button>
        </div>
      </header>

      <Notice>{notice}</Notice>

      {(mutation.pending ||
        mutation.blocked ||
        mutation.message) && (
        <section className="gs-recovery">
          <strong>Billing request recovery</strong>

          <Notice>
            {mutation.message ||
              "The original billing request is retained."}
          </Notice>

          {mutation.pending && (
            <div className="gs-actions">
              <button
                className="gd-primary"
                disabled={mutation.busy}
                onClick={() => void mutation.retry(saved)}
              >
                Retry original request
              </button>

              {staff.role === "owner" && (
                <button
                  className="gd-secondary"
                  disabled={mutation.busy}
                  onClick={mutation.releaseAfterReview}
                >
                  Release after verification
                </button>
              )}
            </div>
          )}
        </section>
      )}

      <Feedback
        loading={register.loading}
        error={register.error}
        retry={register.refresh}
      />

      {data && (
        <>
          {data.canConfigure && (
            <section className="gs-panel">
              <h3>Business billing settings</h3>

              {data.stores
                .filter(store => store.active)
                .map(store => (
                  <IssuerConfiguration
                    key={`${store.id}:${revision}`}
                    store={store}
                    disabled={disabled}
                    run={run}
                  />
                ))}
            </section>
          )}

          {creating && (
            <DraftEditor
              key={`${staff.id}:draft:${revision}`}
              api={api}
              staff={staff}
              register={data}
              document={null}
              disabled={disabled}
              run={run}
            />
          )}

          {selected && (
            <SavedDocument
              key={`${selected}:${revision}`}
              api={api}
              staff={staff}
              id={selected}
              register={data}
              disabled={disabled}
              run={run}
              close={() => setSelected(null)}
            />
          )}

          <section className="gs-panel">
            <form
              className="gs-search"
              onSubmit={event => {
                event.preventDefault();

                setFilters(current => ({
                  ...current,
                  search: search.trim(),
                  page: 0,
                }));
              }}
            >
              <div className="gs-search-input">
                <Search size={16} />

                <input
                  value={search}
                  onChange={event =>
                    setSearch(event.target.value)
                  }
                  aria-label="Search billing documents"
                  placeholder="Recipient or document reference"
                  maxLength={120}
                />
              </div>

              <select
                aria-label="Document kind"
                value={filters.kind}
                onChange={event =>
                  setFilters(current => ({
                    ...current,
                    kind: event.target.value as BillingFilters["kind"],
                    page: 0,
                  }))
                }
              >
                <option value="">All documents</option>
                <option value="invoice">Invoices</option>
                <option value="quotation">Quotations</option>
              </select>

              <select
                aria-label="Document status"
                value={filters.status}
                onChange={event =>
                  setFilters(current => ({
                    ...current,
                    status: event.target.value as BillingFilters["status"],
                    page: 0,
                  }))
                }
              >
                <option value="">All statuses</option>

                {Object.entries(billingStatus).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ),
                )}
              </select>

              <button className="gd-primary" type="submit">
                Search
              </button>
            </form>

            <div className="gs-search">
              <select
                aria-label="Billing store filter"
                value={filters.storeId}
                onChange={event =>
                  setFilters(current => ({
                    ...current,
                    storeId: event.target.value,
                    page: 0,
                  }))
                }
              >
                <option value="">All authorized stores</option>

                {data.stores.map(store => (
                  <option key={store.id} value={store.id}>
                    {store.name}
                  </option>
                ))}
              </select>

              <label>
                From

                <input
                  type="date"
                  value={filters.from}
                  max={filters.to || undefined}
                  onChange={event =>
                    setFilters(current => ({
                      ...current,
                      from: event.target.value,
                      page: 0,
                    }))
                  }
                />
              </label>

              <label>
                To

                <input
                  type="date"
                  value={filters.to}
                  min={filters.from || undefined}
                  onChange={event =>
                    setFilters(current => ({
                      ...current,
                      to: event.target.value,
                      page: 0,
                    }))
                  }
                />
              </label>

              <button
                className="gd-secondary"
                onClick={() => {
                  setSearch("");
                  setFilters({ ...billingFilters });
                }}
              >
                Clear filters
              </button>
            </div>

            <div className="gs-table-scroll">
              <table className="gs-table">
                <thead>
                  <tr>
                    <th>Document</th>
                    <th>Recipient</th>
                    <th>Date</th>
                    <th>Total</th>
                    <th>Outstanding</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>

                <tbody>
                  {data.documents.map(document => (
                    <tr key={document.id}>
                      <td>
                        <strong>
                          {documentReference(document)}
                        </strong>

                        <small>{document.location_name}</small>
                      </td>

                      <td>{document.recipient}</td>
                      <td>{document.issue_date}</td>
                      <td>{money(document.total_minor)}</td>

                      <td>
                        {document.balance_minor === null
                          ? "—"
                          : money(document.balance_minor)}
                      </td>

                      <td>
                        <span className="gs-state">
                          {billingStatus[document.status]}
                        </span>
                      </td>

                      <td>
                        <button
                          className="gd-secondary"
                          onClick={() => {
                            setCreating(false);
                            setSelected(document.id);
                          }}
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}

                  {!data.documents.length && (
                    <tr>
                      <td colSpan={7}>
                        No billing documents match the filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <nav className="gs-pagination">
              <button
                className="gd-secondary"
                disabled={data.page === 0}
                onClick={() =>
                  setFilters(current => ({
                    ...current,
                    page: Math.max(0, data.page - 1),
                  }))
                }
              >
                Previous
              </button>

              <span>Page {data.page + 1}</span>

              <button
                className="gd-secondary"
                disabled={!data.more || data.page >= 10000}
                onClick={() =>
                  setFilters(current => ({
                    ...current,
                    page: data.page + 1,
                  }))
                }
              >
                Next
              </button>
            </nav>
          </section>
        </>
      )}
    </section>
  );
}