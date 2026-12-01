import {
  useCallback,
  useRef,
  useState,
  type FormEvent,
} from "react";

import {
  ArrowLeft,
  ArrowRight,
  Boxes,
  PackagePlus,
  RefreshCw,
  Search,
  Trash2,
  Truck,
  Wallet,
} from "lucide-react";

import type {
  DesktopApi,
  StaffIdentity,
} from "./api";

import { money } from "./domain";
import { Modal } from "./dialogs";

import {
  calculateWholesaleOrder,
  parseWholesaleMoney,
  type WholesaleLineInput,
} from "../../../src/lib/golden-rose/wholesale";

import {
  useResource,
  useRecoverableMutation,
} from "./stock-hooks";

import {
  isWholesaleMethod,
  isWholesaleMutation,
  loadWholesaleAccess,
  loadWholesaleProducts,
  loadWholesaleOrders,
  loadWholesaleDetails,
  saveWholesale,
  WHOLESALE_PAGE_SIZE,
  type WholesaleAccess,
  type WholesaleDetails,
  type WholesaleProduct,
  type WholesaleOrder,
  type WholesaleMutation,
} from "./sales-api";

import "./stock-workspace.css";

interface Props {
  api: DesktopApi;
  staff: StaffIdentity;
  mode: "sales" | "dispatch";
}

interface BasketEntry {
  input: WholesaleLineInput;
  name: string;
  sku: string | null;
  unitName: string;
  available: number;
}

function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "The operation could not be completed.";
}

function reference(id: string) {
  return `WH-${id.slice(0, 8).toUpperCase()}`;
}

function dateLabel(value: string) {
  return new Date(value).toLocaleString("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Lagos",
  });
}

function fieldText(
  form: FormData,
  name: string,
) {
  return String(form.get(name) ?? "").trim();
}

function Notice({
  children,
  error = false,
}: {
  children: string;
  error?: boolean;
}) {
  if (!children) return null;

  return (
    <p
      className={
        "gs-notice" +
        (error ? " gs-notice--error" : "")
      }
      role={error ? "alert" : "status"}
    >
      {children}
    </p>
  );
}

function Loading({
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
      <Notice>Loading live wholesale records…</Notice>
    );
  }

  if (!error) return null;

  return (
    <div className="gs-recovery">
      <Notice error>{error}</Notice>

      <button
        className="gd-secondary"
        onClick={retry}
      >
        Try again
      </button>
    </div>
  );
}

function Pagination({
  offset,
  hasMore,
  change,
}: {
  offset: number;
  hasMore: boolean;
  change: (value: number) => void;
}) {
  return (
    <nav
      className="gs-pagination"
      aria-label="Wholesale record pages"
    >
      <button
        className="gd-secondary"
        disabled={offset === 0}
        onClick={() =>
          change(
            Math.max(
              0,
              offset - WHOLESALE_PAGE_SIZE,
            ),
          )
        }
      >
        <ArrowLeft size={15} />
        Previous
      </button>

      <span>
        Page {
          Math.floor(
            offset / WHOLESALE_PAGE_SIZE,
          ) + 1
        }
      </span>

      <button
        className="gd-secondary"
        disabled={
          !hasMore ||
          offset + WHOLESALE_PAGE_SIZE > 10000
        }
        onClick={() =>
          change(offset + WHOLESALE_PAGE_SIZE)
        }
      >
        Next
        <ArrowRight size={15} />
      </button>
    </nav>
  );
}

/* =========================================================
   SELECT BOTTLE, PACK OR CARTON
   ========================================================= */

function ProductSelection({
  product,
  add,
  disabled,
}: {
  product: WholesaleProduct;
  add: (entry: BasketEntry) => void;
  disabled: boolean;
}) {
  const [packageId, setPackageId] =
    useState("");

  const [quantity, setQuantity] = useState("1");

  const [price, setPrice] = useState(
    (product.priceMinor / 100).toFixed(2),
  );

  const [error, setError] = useState("");

  const packaging = product.packages.find(
    item => item.id === packageId,
  );

  const factor =
    packaging?.unitsPerPackage ?? 1;

  function selectPackage(value: string) {
    const selected = product.packages.find(
      item => item.id === value,
    );

    const conversion =
      selected?.unitsPerPackage ?? 1;

    setPackageId(value);

    setPrice(
      (
        product.priceMinor * conversion / 100
      ).toFixed(2),
    );

    setError("");
  }

  function submit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (disabled) return;

    try {
      const input: WholesaleLineInput = {
        lineId: crypto.randomUUID(),
        variantId: product.id,

        packageId: packaging?.id ?? null,
        unitsPerPackage: factor,

        packageQuantity: Number(quantity),

        retailUnitPriceMinor:
          product.priceMinor,

        agreedPackagePriceMinor:
          parseWholesaleMoney(price),
      };

      const calculation =
        calculateWholesaleOrder([input]);

      if (
        calculation.bottleCount > 1000000
      ) {
        throw new Error(
          "The selected quantity exceeds the supported stock limit.",
        );
      }

      add({
        input,
        name: product.name,
        sku: product.sku,
        unitName:
          packaging?.unitName ?? "Individual bottle",
        available: product.available,
      });

      setError("");

    } catch (issue) {
      setError(errorText(issue));
    }
  }

  return (
    <section className="gs-panel">
      <div className="gs-section-heading">
        <h3>{product.name}</h3>

        <span className="gs-state">
          {product.available.toLocaleString("en-NG")}
          {" "}available bottles
        </span>
      </div>

      <p className="gs-muted">
        {[
          product.sku,
          product.barcode,
          product.sizeMl
            ? `${product.sizeMl} ml`
            : "",
        ].filter(Boolean).join(" · ")}
      </p>

      <form onSubmit={submit}>
        <fieldset disabled={disabled}>
          <div className="gs-form-grid">
            <label className="gs-full">
              Selling unit

              <select
                value={packageId}
                onChange={event =>
                  selectPackage(event.target.value)
                }
              >
                <option value="">
                  Individual bottle
                </option>

                {product.packages.map(item => (
                  <option
                    key={item.id}
                    value={item.id}
                  >
                    {item.unitName}
                    {" · "}
                    {item.unitsPerPackage} bottles
                  </option>
                ))}
              </select>
            </label>

            <label>
              Number of selling units

              <input
                type="number"
                min={1}
                max={1000000}
                step={1}
                required
                value={quantity}
                onChange={event =>
                  setQuantity(event.target.value)
                }
              />
            </label>

            <label>
              Agreed price per selling unit (₦)

              <input
                inputMode="decimal"
                required
                value={price}
                onChange={event =>
                  setPrice(event.target.value)
                }
              />
            </label>
          </div>

          <p className="gs-muted">
            Each selling unit contains {factor} bottle(s).
            Only existing configured packaging is used.
          </p>

          {!product.packages.length && (
            <Notice>
              No pack or carton is configured for this
              variant. Packaging can be configured through
              the purchasing packaging tools.
            </Notice>
          )}

          <Notice error>{error}</Notice>

          <button
            type="submit"
            className="gd-primary"
          >
            <PackagePlus size={17} />
            Add to wholesale order
          </button>
        </fieldset>
      </form>
    </section>
  );
}

/* =========================================================
   WHOLESALE PRODUCT SEARCH
   ========================================================= */

function ProductCatalogue({
  api,
  staff,
  locationId,
  disabled,
  add,
}: {
  api: DesktopApi;
  staff: StaffIdentity;
  locationId: string;
  disabled: boolean;
  add: (entry: BasketEntry) => void;
}) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);

  const [selected, setSelected] =
    useState<WholesaleProduct | null>(null);

  const loader = useCallback(
    () =>
      loadWholesaleProducts(
        api,
        staff,
        locationId,
        query,
        offset,
      ),
    [api, staff, locationId, query, offset],
  );

  const catalogue = useResource(loader);

  return (
    <section className="gs-panel">
      <div className="gs-section-heading">
        <h3>Find products</h3>

        <button
          className="gd-secondary"
          disabled={disabled || catalogue.loading}
          onClick={() => {
            setSelected(null);
            catalogue.refresh();
          }}
        >
          <RefreshCw size={15} />
          Refresh catalogue
        </button>
      </div>

      <form
        className="gs-search"
        onSubmit={event => {
          event.preventDefault();
          setQuery(search.trim());
          setOffset(0);
          setSelected(null);
        }}
      >
        <div className="gs-search-input">
          <Search size={17} />

          <input
            value={search}
            aria-label="Search wholesale catalogue"
            placeholder="Search fragrance, SKU or barcode"
            maxLength={100}
            onChange={event =>
              setSearch(event.target.value)
            }
          />
        </div>

        <button
          type="submit"
          className="gd-primary"
        >
          Search
        </button>
      </form>

      {selected && (
        <ProductSelection
          key={selected.id}
          product={selected}
          disabled={disabled}
          add={entry => {
            add(entry);
            setSelected(null);
          }}
        />
      )}

      <Loading
        loading={catalogue.loading}
        error={catalogue.error}
        retry={catalogue.refresh}
      />

      {catalogue.data && (
        <>
          <div className="gs-table-scroll">
            <table className="gs-table">
              <thead>
                <tr>
                  <th>Fragrance / SKU</th>
                  <th>Retail price</th>
                  <th>Available bottles</th>
                  <th>Pack options</th>
                  <th>Action</th>
                </tr>
              </thead>

              <tbody>
                {catalogue.data.items.map(product => (
                  <tr key={product.id}>
                    <td>
                      <strong>{product.name}</strong>

                      <small>
                        {product.sku || "No SKU"}
                        {product.barcode
                          ? ` · ${product.barcode}`
                          : ""}
                      </small>
                    </td>

                    <td>{money(product.priceMinor)}</td>

                    <td>{product.available}</td>

                    <td>
                      {product.packages.length
                        ? product.packages.map(
                            item =>
                              `${item.unitName} (${item.unitsPerPackage})`,
                          ).join(", ")
                        : "Individual bottle"}
                    </td>

                    <td>
                      <button
                        className="gd-secondary"
                        disabled={disabled}
                        onClick={() =>
                          setSelected(product)
                        }
                      >
                        Select
                      </button>
                    </td>
                  </tr>
                ))}

                {!catalogue.data.items.length && (
                  <tr>
                    <td colSpan={5}>
                      No products match this search.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            offset={offset}
            hasMore={catalogue.data.hasMore}
            change={value => {
              setSelected(null);
              setOffset(value);
            }}
          />
        </>
      )}
    </section>
  );
}

/* =========================================================
   CREATE WHOLESALE ORDER
   ========================================================= */

function CreateOrder({
  api,
  staff,
  access,
  disabled,
  save,
}: {
  api: DesktopApi;
  staff: StaffIdentity;
  access: WholesaleAccess;
  disabled: boolean;
  save: (request: WholesaleMutation) => void;
}) {
  const [locationId, setLocationId] =
    useState(access.items[0]?.id ?? "");

  const [basket, setBasket] =
    useState<BasketEntry[]>([]);

  const [error, setError] = useState("");

  const [notice, setNotice] = useState("");

  const [payment, setPayment] = useState("0.00");

  const [dispatchNow, setDispatchNow] =
    useState(false);

  const [confirmed, setConfirmed] =
    useState(false);

  const [method, setMethod] =
    useState("cash");

  let calculation:
    ReturnType<typeof calculateWholesaleOrder> | null =
      null;

  let paidMinor: number | null = null;

  try {
    if (basket.length) {
      calculation = calculateWholesaleOrder(
        basket.map(item => item.input),
      );
    }

    paidMinor = parseWholesaleMoney(payment || "0");

  } catch {
    // Invalid input remains visible for correction.
  }

  const insufficientStock = Boolean(
    calculation?.stockRequired.some(requirement => {
      const matching = basket.filter(
        item =>
          item.input.variantId === requirement.variantId,
      );

      const available = Math.min(
        ...matching.map(item => item.available),
      );

      return requirement.quantity > available;
    }),
  );

  function add(entry: BasketEntry) {
    if (disabled) return;

    try {
      const next = [...basket, entry];

      const result = calculateWholesaleOrder(
        next.map(item => item.input),
      );

      if (
        result.stockRequired.some(
          item => item.quantity > 1000000,
        )
      ) {
        throw new Error(
          "Combined quantity exceeds the supported stock limit.",
        );
      }

      setBasket(next);
      setError("");
      setNotice(`${entry.name} added to the order.`);

    } catch (issue) {
      setError(errorText(issue));
    }
  }

  function changeLocation(value: string) {
    if (
      basket.length > 0 &&
      !window.confirm(
        "Changing the selling location clears the current unsaved basket. Continue?",
      )
    ) {
      return;
    }

    setLocationId(value);
    setBasket([]);
    setError("");
    setNotice("");
  }

  function submit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (
      disabled ||
      !access.canSell ||
      !calculation ||
      paidMinor === null
    ) {
      return;
    }

    try {
      const form = new FormData(event.currentTarget);

      const selectedMethod =
        paidMinor > 0 && isWholesaleMethod(method)
          ? method
          : null;

      if (paidMinor > calculation.totalMinor) {
        throw new Error(
          "The payment cannot exceed the order total.",
        );
      }

      if (
        paidMinor > 0 &&
        (!selectedMethod || !confirmed)
      ) {
        throw new Error(
          "Confirm that the payment has been received.",
        );
      }

      if (
        dispatchNow &&
        (!access.canDispatch || insufficientStock)
      ) {
        throw new Error(
          "Immediate dispatch is not currently available. Check permissions and stock quantities.",
        );
      }

      const request: WholesaleMutation = {
        action: "create",

        payload: {
          orderId: crypto.randomUUID(),
          locationId,

          businessName:
            fieldText(form, "businessName"),

          contact:
            fieldText(form, "contact"),

          deliveryAddress:
            fieldText(form, "deliveryAddress"),

          notes:
            fieldText(form, "notes"),

          lines: basket.map(item => item.input),

          initialPaymentMinor: paidMinor,
          paymentMethod: selectedMethod,

          paymentReference:
            fieldText(form, "paymentReference"),

          paymentConfirmed:
            paidMinor > 0 && confirmed,

          dispatchNow,
        },
      };

      if (!isWholesaleMutation(request)) {
        throw new Error(
          "Complete the business and transaction details.",
        );
      }

      if (
        !window.confirm(
          `Record this wholesale order for ${money(
            calculation.totalMinor,
          )}? ${
            dispatchNow
              ? "Stock will be deducted immediately."
              : "Stock will be deducted only when dispatch is confirmed."
          }`,
        )
      ) {
        return;
      }

      setError("");
      save(request);

    } catch (issue) {
      setError(errorText(issue));
    }
  }

  const validBalance =
    calculation !== null &&
    paidMinor !== null &&
    paidMinor <= calculation.totalMinor;

  return (
    <div className="gs-workspace">
      <section className="gs-panel">
        <div className="gs-section-heading">
          <h3>
            <Boxes size={20} />
            New wholesale order
          </h3>

          <label>
            Selling location

            <select
              value={locationId}
              disabled={disabled}
              onChange={event =>
                changeLocation(event.target.value)
              }
            >
              {access.items.map(item => (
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

        <Notice>{notice}</Notice>
        <Notice error>{error}</Notice>

        {/* BASKET REMAINS ABOVE THE CATALOGUE */}

        <div className="gs-table-scroll">
          <table className="gs-table">
            <thead>
              <tr>
                <th>Selected fragrance</th>
                <th>Selling unit</th>
                <th>Quantity</th>
                <th>Bottles</th>
                <th>Agreed price</th>
                <th>Amount</th>
                <th>Remove</th>
              </tr>
            </thead>

            <tbody>
              {basket.map(entry => {
                const line =
                  calculation?.lines.find(
                    item =>
                      item.lineId === entry.input.lineId,
                  );

                return (
                  <tr key={entry.input.lineId}>
                    <td>
                      <strong>{entry.name}</strong>
                      <small>{entry.sku}</small>
                    </td>

                    <td>
                      {entry.unitName}

                      <small>
                        {entry.input.unitsPerPackage}
                        {" "}bottle(s) per unit
                      </small>
                    </td>

                    <td>
                      {entry.input.packageQuantity}
                    </td>

                    <td>
                      {line?.baseQuantity ?? "—"}
                    </td>

                    <td>
                      {line
                        ? money(line.packagePriceMinor)
                        : "—"}
                    </td>

                    <td>
                      {line
                        ? money(line.lineTotalMinor)
                        : "—"}
                    </td>

                    <td>
                      <button
                        className="gd-secondary"
                        aria-label={`Remove ${entry.name}`}
                        disabled={disabled}
                        onClick={() =>
                          setBasket(current =>
                            current.filter(
                              item =>
                                item.input.lineId !==
                                  entry.input.lineId,
                            ),
                          )
                        }
                      >
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                );
              })}

              {!basket.length && (
                <tr>
                  <td colSpan={7}>
                    Select products below to begin.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {insufficientStock && (
          <Notice error>
            Some quantities exceed the last recorded
            available stock. Save for later dispatch or
            reduce the quantities before immediate dispatch.
          </Notice>
        )}

        <div className="gs-metric-grid">
          <article className="gs-metric">
            <span>Selected product lines</span>
            <strong>{basket.length}</strong>
          </article>

          <article className="gs-metric">
            <span>Total bottles</span>

            <strong>
              {calculation?.bottleCount ?? 0}
            </strong>
          </article>

          <article className="gs-metric">
            <span>Wholesale total</span>

            <strong>
              {calculation
                ? money(calculation.totalMinor)
                : money(0)}
            </strong>
          </article>

          <article className="gs-metric">
            <span>Outstanding balance</span>

            <strong>
              {validBalance &&
              calculation &&
              paidMinor !== null
                ? money(
                    calculation.totalMinor - paidMinor,
                  )
                : "—"}
            </strong>
          </article>
        </div>

        <form onSubmit={submit}>
          <fieldset disabled={disabled}>
            <h3>Business customer & payment</h3>

            <div className="gs-form-grid">
              <label>
                Business / supermarket name

                <input
                  name="businessName"
                  placeholder="e.g. ABC Superstore"
                  minLength={2}
                  maxLength={180}
                  required
                />
              </label>

              <label>
                Contact person / phone

                <input
                  name="contact"
                  placeholder="Contact name or phone number"
                  maxLength={254}
                />
              </label>

              <label className="gs-full">
                Delivery address

                <textarea
                  name="deliveryAddress"
                  rows={2}
                  maxLength={500}
                />
              </label>

              <label>
                Initial payment (₦)

                <input
                  inputMode="decimal"
                  value={payment}
                  onChange={event => {
                    setPayment(event.target.value);
                    setConfirmed(false);
                  }}
                  required
                />
              </label>

              <label>
                Payment method

                <select
                  value={method}
                  disabled={!paidMinor}
                  onChange={event => {
                    setMethod(event.target.value);
                    setConfirmed(false);
                  }}
                >
                  <option value="cash">Cash</option>
                  <option value="bank_transfer">
                    Bank transfer
                  </option>
                  <option value="card">
                    Card / POS terminal
                  </option>
                </select>
              </label>

              <label>
                Payment reference

                <input
                  name="paymentReference"
                  maxLength={120}
                  disabled={!paidMinor}
                />
              </label>

              <label className="gs-full">
                Order notes

                <textarea
                  name="notes"
                  rows={2}
                  maxLength={1000}
                />
              </label>
            </div>

            {paidMinor !== null && paidMinor > 0 && (
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={event =>
                    setConfirmed(event.target.checked)
                  }
                />

                I confirm that this payment has actually
                been received.
              </label>
            )}

            {access.canDispatch && (
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <input
                  type="checkbox"
                  checked={dispatchNow}
                  onChange={event =>
                    setDispatchNow(event.target.checked)
                  }
                />

                Dispatch all goods immediately.
              </label>
            )}

            <p className="gs-muted">
              Orders awaiting dispatch do not reserve
              or deduct inventory. Payment entries are
              manual confirmations, not online charges.
            </p>

            <div className="gs-actions">
              <button
                type="submit"
                className="gd-primary"
                disabled={
                  disabled ||
                  !calculation ||
                  !validBalance ||
                  (dispatchNow && insufficientStock)
                }
              >
                <Boxes size={18} />
                {dispatchNow
                  ? "Record sale and dispatch"
                  : "Save wholesale order"}
              </button>
            </div>
          </fieldset>
        </form>
      </section>

      {locationId && (
        <ProductCatalogue
          key={locationId}
          api={api}
          staff={staff}
          locationId={locationId}
          disabled={disabled}
          add={add}
        />
      )}
    </div>
  );
}

/* =========================================================
   SAVED WHOLESALE ORDER DETAILS
   ========================================================= */

function OrderDetails({
  api,
  staff,
  orderId,
  mode,
  access,
  disabled,
  save,
  close,
}: Props & {
  orderId: string;
  access: WholesaleAccess;
  disabled: boolean;
  save: (request: WholesaleMutation) => void;
  close: () => void;
}) {
  const loader = useCallback(
    () =>
      loadWholesaleDetails(
        api,
        staff,
        orderId,
      ),
    [api, staff, orderId],
  );

  const details = useResource(loader);

  const [error, setError] = useState("");

  const financial =
    mode === "sales" &&
    access.canSell;

  if (!details.data) {
    return (
      <Modal
        title={reference(orderId)}
        close={close}
        busy={disabled}
      >
        <Loading
          loading={details.loading}
          error={details.error}
          retry={details.refresh}
        />
      </Modal>
    );
  }

  const { order, lines, payments } = details.data;

  function payment(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (disabled || !financial) return;

    try {
      const form = new FormData(event.currentTarget);

      const amountMinor = parseWholesaleMoney(
        fieldText(form, "amount"),
      );

      const method = fieldText(form, "method");

      if (
        !isWholesaleMethod(method) ||
        amountMinor <= 0 ||
        order.balance_minor === undefined ||
        amountMinor > order.balance_minor ||
        form.get("confirmed") !== "on"
      ) {
        throw new Error(
          "Enter a valid received payment within the outstanding balance.",
        );
      }

      const request: WholesaleMutation = {
        action: "payment",

        payload: {
          orderId,
          paymentId: crypto.randomUUID(),
          amountMinor,
          method,
          reference:
            fieldText(form, "reference"),
          confirmed: true,
        },
      };

      if (!isWholesaleMutation(request)) {
        throw new Error(
          "Invalid payment details.",
        );
      }

      if (
        !window.confirm(
          `Record a received payment of ${money(amountMinor)}?`,
        )
      ) {
        return;
      }

      setError("");
      save(request);

    } catch (issue) {
      setError(errorText(issue));
    }
  }

  function dispatch() {
    if (
      disabled ||
      !access.canDispatch ||
      order.dispatched_at
    ) {
      return;
    }

    if (
      !window.confirm(
        "Confirm that all goods on this order have physically been handed over? Available stock will be deducted for each variant.",
      )
    ) {
      return;
    }

    save({
      action: "dispatch",

      payload: {
        orderId,
        dispatchId: crypto.randomUUID(),
      },
    });
  }

  return (
    <Modal
      title={reference(order.id)}
      kicker={
        order.dispatched_at
          ? "Dispatched order"
          : "Awaiting dispatch"
      }
      close={close}
      busy={disabled}
    >
      <section className="gs-workspace">
        <div className="gs-form-grid">
          <article className="gs-panel">
            <h3>{order.business_name}</h3>

            <p>{order.contact || "No contact recorded"}</p>

            <p className="gs-muted">
              {dateLabel(order.created_at)}
            </p>
          </article>

          <article className="gs-panel">
            <h3>Delivery & handover</h3>

            <p>
              {order.delivery_address ||
                "No delivery address"}
            </p>

            <span className="gs-state">
              {order.dispatched_at
                ? `Dispatched ${dateLabel(order.dispatched_at)}`
                : "Pending handover"}
            </span>
          </article>
        </div>

        {order.notes && (
          <Notice>{order.notes}</Notice>
        )}

        <div className="gs-table-scroll">
          <table className="gs-table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Selling unit</th>
                <th>Units</th>
                <th>Bottles</th>

                {financial && <th>Amount</th>}
              </tr>
            </thead>

            <tbody>
              {lines.map(line => (
                <tr key={line.line_id}>
                  <td>
                    <strong>{line.product_name}</strong>

                    <small>{line.sku}</small>
                  </td>

                  <td>
                    {line.unit_name}
                    {" · "}
                    {line.units_per_package} bottles
                  </td>

                  <td>{line.package_quantity}</td>
                  <td>{line.base_quantity}</td>

                  {financial && (
                    <td>
                      {line.line_total_minor === undefined
                        ? "—"
                        : money(line.line_total_minor)}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {financial && (
          <>
            <div className="gs-metric-grid">
              {[
                {
                  name: "Order total",
                  amount: order.total_minor,
                },
                {
                  name: "Received",
                  amount: order.paid_minor,
                },
                {
                  name: "Outstanding",
                  amount: order.balance_minor,
                },
              ].map(item => (
                <article
                  className="gs-metric"
                  key={item.name}
                >
                  <span>{item.name}</span>

                  <strong>
                    {item.amount === undefined
                      ? "—"
                      : money(item.amount)}
                  </strong>
                </article>
              ))}
            </div>

            <section className="gs-panel">
              <h3>Recorded payments</h3>

              {payments.map(item => (
                <div
                  key={item.id}
                  className="gs-section-heading"
                >
                  <div>
                    <strong>
                      {money(item.amount_minor)}
                    </strong>

                    <p className="gs-muted">
                      {item.method.replaceAll("_", " ")}
                      {" · "}
                      {dateLabel(item.created_at)}
                    </p>

                    {item.reference && (
                      <p className="gs-muted">
                        {item.reference}
                      </p>
                    )}
                  </div>
                </div>
              ))}

              {!payments.length && (
                <p className="gs-muted">
                  No payments recorded.
                </p>
              )}
            </section>

            {(order.balance_minor ?? 0) > 0 && (
              <section className="gs-panel">
                <h3>
                  <Wallet size={17} />
                  Record additional payment
                </h3>

                <form onSubmit={payment}>
                  <fieldset disabled={disabled}>
                    <div className="gs-form-grid">
                      <label>
                        Amount received (₦)

                        <input
                          name="amount"
                          inputMode="decimal"
                          required
                        />
                      </label>

                      <label>
                        Method

                        <select name="method">
                          <option value="cash">
                            Cash
                          </option>

                          <option value="bank_transfer">
                            Bank transfer
                          </option>

                          <option value="card">
                            Card / POS
                          </option>
                        </select>
                      </label>

                      <label className="gs-full">
                        Payment reference

                        <input
                          name="reference"
                          maxLength={120}
                        />
                      </label>
                    </div>

                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <input
                        name="confirmed"
                        type="checkbox"
                        required
                      />

                      Payment has been received.
                    </label>

                    <Notice error>{error}</Notice>

                    <button
                      className="gd-primary"
                      type="submit"
                    >
                      Record payment
                    </button>
                  </fieldset>
                </form>
              </section>
            )}
          </>
        )}

        {access.canDispatch && !order.dispatched_at && (
          <section className="gs-panel">
            <h3>Confirm goods handover</h3>

            <p className="gs-muted">
              Confirm only when all goods have been
              handed over. The server checks available
              stock and records the stock deductions
              atomically.
            </p>

            <button
              className="gd-primary"
              disabled={disabled}
              onClick={dispatch}
            >
              <Truck size={17} />
              Confirm complete dispatch
            </button>
          </section>
        )}
      </section>
    </Modal>
  );
}

/* =========================================================
   SHARED WHOLESALE ORDER REGISTER
   ========================================================= */

function OrderRegister({
  api,
  staff,
  mode,
  access,
  disabled,
  refreshVersion,
  select,
}: Props & {
  access: WholesaleAccess;
  disabled: boolean;
  refreshVersion: number;
  select: (id: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const [locationId, setLocationId] = useState("");

  const loader = useCallback(
    () =>
      loadWholesaleOrders(
        api,
        staff,
        locationId,
        query,
        offset,
      ),

    // Refresh the live register after confirmed mutations.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api, staff, locationId, query, offset, refreshVersion],
  );

  const orders = useResource(loader);

  const financial =
    mode === "sales" && access.canSell;

  function renderOrder(order: WholesaleOrder) {
    return (
      <tr key={order.id}>
        <td>
          <strong>{reference(order.id)}</strong>

          <small>{dateLabel(order.created_at)}</small>
        </td>

        <td>
          <strong>{order.business_name}</strong>
          <small>{order.contact}</small>
        </td>

        <td>
          {access.items.find(
            item => item.id === order.location_id,
          )?.name ?? "Recorded location"}
        </td>

        {financial && (
          <>
            <td>
              {order.total_minor === undefined
                ? "—"
                : money(order.total_minor)}
            </td>

            <td>
              {order.balance_minor === undefined
                ? "—"
                : money(order.balance_minor)}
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
            className="gd-secondary"
            disabled={disabled}
            onClick={() => select(order.id)}
          >
            {mode === "dispatch"
              ? "Review handover"
              : "View order"}
          </button>
        </td>
      </tr>
    );
  }

  return (
    <section className="gs-panel">
      <div className="gs-section-heading">
        <h3>
          {mode === "dispatch"
            ? "Dispatch register"
            : "Wholesale orders"}
        </h3>

        <button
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
        onSubmit={event => {
          event.preventDefault();
          setQuery(search.trim());
          setOffset(0);
        }}
      >
        <div className="gs-search-input">
          <Search size={17} />

          <input
            placeholder="Business name, contact or reference"
            aria-label="Search wholesale orders"
            value={search}
            maxLength={100}
            onChange={event =>
              setSearch(event.target.value)
            }
          />
        </div>

        <select
          aria-label="Filter selling location"
          value={locationId}
          onChange={event => {
            setLocationId(event.target.value);
            setOffset(0);
          }}
        >
          <option value="">
            All authorized locations
          </option>

          {access.items.map(item => (
            <option
              key={item.id}
              value={item.id}
            >
              {item.name}
            </option>
          ))}
        </select>

        <button
          className="gd-primary"
          type="submit"
        >
          Search
        </button>
      </form>

      <Loading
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
                  <th>Reference</th>
                  <th>Business</th>
                  <th>Store</th>

                  {financial && (
                    <>
                      <th>Sale total</th>
                      <th>Outstanding</th>
                    </>
                  )}

                  <th>Dispatch status</th>
                  <th>Action</th>
                </tr>
              </thead>

              <tbody>
                {orders.data.items.map(renderOrder)}

                {!orders.data.items.length && (
                  <tr>
                    <td colSpan={financial ? 7 : 5}>
                      No matching wholesale orders.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            offset={offset}
            hasMore={orders.data.hasMore}
            change={setOffset}
          />
        </>
      )}
    </section>
  );
}

/* =========================================================
   WHOLESALE / DISPATCH WORKSPACE ENTRY POINT
   ========================================================= */

export function DesktopWholesale({
  api,
  staff,
  mode,
}: Props) {
  const loader = useCallback(
    () => loadWholesaleAccess(api, staff),
    [api, staff],
  );

  const accessResource = useResource(loader);

  const access = accessResource.data;

  const [creating, setCreating] = useState(false);

  const [selected, setSelected] =
    useState<string | null>(null);

  const [revision, setRevision] = useState(0);

  const [notice, setNotice] = useState("");

  const operationLock = useRef(false);

  const mutation = useRecoverableMutation<
    WholesaleMutation,
    WholesaleDetails
  >({
    storageKey:
      `golden-rose-desktop-wholesale:${staff.id}`,

    validate: isWholesaleMutation,

    send: async request => {
      const current = await loadWholesaleAccess(
        api,
        staff,
      );

      if (
        request.action === "dispatch"
          ? !current.canDispatch
          : !current.canSell
      ) {
        throw new Error(
          "Your current permissions do not permit this operation.",
        );
      }

      return saveWholesale(
        api,
        staff,
        request,
      );
    },
  });

  const disabled =
    mutation.busy ||
    mutation.blocked ||
    Boolean(mutation.pending);

  const mayUseModule = Boolean(
    access &&
    (
      mode === "sales"
        ? access.canSell
        : access.canDispatch
    ),
  );

  function saved(details: WholesaleDetails) {
    setNotice(
      `${reference(details.order.id)} confirmed and saved.`,
    );

    setCreating(false);
    setSelected(details.order.id);
    setRevision(value => value + 1);
  }

  async function submit(
    request: WholesaleMutation,
  ) {
    if (
      disabled ||
      operationLock.current ||
      !mayUseModule ||
      (
        mode === "dispatch" &&
        request.action !== "dispatch"
      )
    ) {
      return;
    }

    operationLock.current = true;
    setSelected(null);
    setNotice("");

    try {
      await mutation.start(request, saved);

    } finally {
      operationLock.current = false;
    }
  }

  const retryAllowed = Boolean(
    access &&
    mutation.pending &&
    (
      mutation.pending.action === "dispatch"
        ? access.canDispatch
        : mode === "sales" && access.canSell
    ),
  );

  return (
    <section className="gs-workspace">
      <header className="gs-heading">
        <div>
          <span className="gs-kicker">
            {mode === "sales"
              ? "BULK SALES OPERATIONS"
              : "GOODS HANDOVER"}
          </span>

          <h2>
            {mode === "sales"
              ? "Wholesale sales"
              : "Dispatch management"}
          </h2>

          <p>
            {mode === "sales"
              ? "Manage bulk orders, negotiated prices and customer payments."
              : "Review saved orders and confirm the physical handover of goods."}
          </p>
        </div>

        <div className="gs-actions">
          <button
            className="gd-secondary"
            onClick={() => {
              accessResource.refresh();
              setRevision(value => value + 1);
            }}
            disabled={mutation.busy}
          >
            <RefreshCw size={16} />
            Refresh
          </button>

          {mode === "sales" &&
            access?.canSell &&
            access.items.length > 0 && (
              <button
                className="gd-primary"
                disabled={disabled}
                onClick={() =>
                  setCreating(current => !current)
                }
              >
                <Boxes size={17} />

                {creating
                  ? "Close order editor"
                  : "New wholesale order"}
              </button>
            )}
        </div>
      </header>

      <Loading
        loading={accessResource.loading}
        error={accessResource.error}
        retry={accessResource.refresh}
      />

      <Notice>{notice}</Notice>

      {(mutation.pending ||
        mutation.blocked ||
        mutation.message) && (
        <section className="gs-recovery">
          <strong>Saved operation recovery</strong>

          <Notice>
            {mutation.message ||
              "A saved transaction is awaiting confirmation."}
          </Notice>

          {mutation.pending && (
            <div className="gs-actions">
              <button
                className="gd-primary"
                disabled={
                  mutation.busy || !retryAllowed
                }
                onClick={() =>
                  void mutation.retry(saved)
                }
              >
                Retry original operation
              </button>

              {staff.role === "owner" && (
                <button
                  className="gd-secondary"
                  disabled={mutation.busy}
                  onClick={
                    mutation.releaseAfterReview
                  }
                >
                  Release after verification
                </button>
              )}
            </div>
          )}

          {mutation.pending && !retryAllowed && (
            <Notice>
              Open the authorized module or contact the
              owner to resolve the saved operation.
            </Notice>
          )}
        </section>
      )}

      {access && !mayUseModule && (
        <Notice error>
          Your current account does not have permission
          to use this module.
        </Notice>
      )}

      {access && mayUseModule && (
        <>
          {creating &&
            mode === "sales" &&
            access.canSell && (
              <CreateOrder
                key={`${staff.id}:${revision}`}
                api={api}
                staff={staff}
                access={access}
                disabled={disabled}
                save={request => void submit(request)}
              />
            )}

          <OrderRegister
            api={api}
            staff={staff}
            mode={mode}
            access={access}
            disabled={disabled}
            refreshVersion={revision}
            select={setSelected}
          />

          {selected && (
            <OrderDetails
              key={`${selected}:${revision}`}
              api={api}
              staff={staff}
              mode={mode}
              access={access}
              orderId={selected}
              disabled={disabled}
              save={request =>
                void submit(request)
              }
              close={() => setSelected(null)}
            />
          )}
        </>
      )}
    </section>
  );
}