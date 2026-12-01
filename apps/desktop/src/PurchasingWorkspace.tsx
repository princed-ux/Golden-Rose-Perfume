import {
  useCallback,
  useRef,
  useState,
  type FormEvent,
} from "react";

import {
  Boxes,
  Building2,
  ClipboardList,
  PackagePlus,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Truck,
} from "lucide-react";

import type {
  DesktopApi,
  StaffIdentity,
} from "./api";

import { money } from "./domain";

import {
  parseWholesaleMoney,
} from "../../../src/lib/golden-rose/wholesale";

import {
  loadSuppliers,
  saveSupplier,
  toggleSupplier,
  loadPurchases,
  loadPackaging,
  savePackaging,
  deactivatePackaging,
  savePurchase,
  approvePurchase,
  isPurchaseMutation,
  type Supplier,
  type PackagingProduct,
  type PackagedOrder,
  type PackagedLine,
  type PurchaseRegister,
  type PurchaseMutation,
} from "./business-api";

import {
  useResource,
  useRecoverableMutation,
} from "./stock-hooks";

import "./stock-workspace.css";

/* =========================================================
   SHARED BUSINESS CONTROLS
   ========================================================= */

interface Props {
  api: DesktopApi;
  staff: StaffIdentity;
}

function read(form: FormData, key: string) {
  return String(form.get(key) ?? "").trim();
}

function errorText(error: unknown) {
  return error instanceof Error
    ? error.message
    : "The operation could not be confirmed.";
}

function manager(staff: StaffIdentity) {
  return ["owner", "manager"].includes(staff.role);
}

function dateLabel(value: string) {
  return new Date(value).toLocaleString("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Lagos",
  });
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
      <Notice>Retrieving business records…</Notice>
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

/*
 * Non-idempotent supplier writes are deliberately not
 * automatically retried. After an ambiguous failure,
 * inspect the live directory before submitting again.
 */

function useBusinessAction() {
  const lock = useRef(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function execute(
    action: () => Promise<unknown>,
    success: string,
    after?: () => void,
  ) {
    if (lock.current) return;

    lock.current = true;

    setBusy(true);
    setError("");
    setNotice("");

    try {
      await action();

      setNotice(success);

      after?.();

    } catch (issue) {
      setError(
        errorText(issue) +
        " Refresh the live records before submitting again.",
      );

    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return {
    busy,
    error,
    notice,
    execute,
  };
}

/* =========================================================
   SUPPLIER EDITOR
   ========================================================= */

function SupplierEditor({
  supplier,
  disabled,
  submit,
  close,
}: {
  supplier: Supplier | null;
  disabled: boolean;
  submit: (value: {
    id: string | null;
    name: string;
    contactName: string;
    email: string;
    phone: string;
    address: string;
    termsDays: number;
  }) => void;
  close: () => void;
}) {
  function save(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (disabled) return;

    const values = new FormData(event.currentTarget);

    submit({
      id: supplier?.id ?? null,
      name: read(values, "name"),
      contactName: read(values, "contactName"),
      email: read(values, "email"),
      phone: read(values, "phone"),
      address: read(values, "address"),
      termsDays: Number(read(values, "termsDays")),
    });
  }

  return (
    <section className="gs-panel">
      <div className="gs-section-heading">
        <h3>
          {supplier ? "Edit supplier" : "New supplier"}
        </h3>

        <button
          className="gd-secondary"
          disabled={disabled}
          onClick={close}
        >
          Close editor
        </button>
      </div>

      <form onSubmit={save}>
        <fieldset disabled={disabled}>
          <div className="gs-form-grid">
            <label>
              Supplier / company name

              <input
                name="name"
                defaultValue={supplier?.name ?? ""}
                placeholder="e.g. Luxury Fragrance Distributors"
                minLength={2}
                maxLength={150}
                required
              />
            </label>

            <label>
              Contact person

              <input
                name="contactName"
                defaultValue={supplier?.contactName ?? ""}
                maxLength={120}
              />
            </label>

            <label>
              Email

              <input
                name="email"
                type="email"
                defaultValue={supplier?.email ?? ""}
                maxLength={254}
              />
            </label>

            <label>
              Telephone

              <input
                name="phone"
                defaultValue={supplier?.phone ?? ""}
                maxLength={40}
              />
            </label>

            <label>
              Payment terms (days)

              <input
                name="termsDays"
                type="number"
                defaultValue={supplier?.termsDays ?? 0}
                min={0}
                max={365}
                step={1}
                required
              />
            </label>

            <label className="gs-full">
              Business address

              <textarea
                name="address"
                defaultValue={supplier?.address ?? ""}
                maxLength={300}
                rows={3}
              />
            </label>
          </div>

          <button className="gd-primary" type="submit">
            <Building2 size={17} />
            Save supplier
          </button>
        </fieldset>
      </form>
    </section>
  );
}

/* =========================================================
   NATIVE SUPPLIER DIRECTORY
   ========================================================= */

export function DesktopSuppliers({
  api,
  staff,
}: Props) {
  const [search, setSearch] = useState("");

  const [status, setStatus] = useState<
    "all" | "active" | "inactive"
  >("all");

  const [editing, setEditing] = useState<
    Supplier | "create" | null
  >(null);

  const loader = useCallback(
    () => loadSuppliers(api, staff),
    [api, staff],
  );

  const directory = useResource(loader);

  const action = useBusinessAction();

  const mayManage = manager(staff);

  const suppliers = directory.data ?? [];

  const visible = suppliers.filter(supplier => {
    const matchesStatus =
      status === "all" ||
      supplier.active === (status === "active");

    const matchesSearch = [
      supplier.name,
      supplier.contactName,
      supplier.email,
      supplier.phone,
    ].some(value =>
      value.toLowerCase().includes(
        search.trim().toLowerCase(),
      ),
    );

    return matchesStatus && matchesSearch;
  });

  return (
    <section className="gs-workspace">
      <header className="gs-heading">
        <div>
          <span className="gs-kicker">
            SUPPLIER MANAGEMENT
          </span>

          <h2>Suppliers</h2>

          <p>
            Maintain your fragrance distributors,
            contact details and purchasing relationships.
          </p>
        </div>

        <div className="gs-actions">
          <button
            className="gd-secondary"
            disabled={directory.loading || action.busy}
            onClick={directory.refresh}
          >
            <RefreshCw size={16} />
            Refresh
          </button>

          {mayManage && (
            <button
              className="gd-primary"
              disabled={action.busy}
              onClick={() => setEditing("create")}
            >
              <Plus size={17} />
              Add supplier
            </button>
          )}
        </div>
      </header>

      <div className="gs-metric-grid">
        {[
          {
            name: "Total suppliers",
            value: suppliers.length,
          },
          {
            name: "Active suppliers",
            value: suppliers.filter(item => item.active).length,
          },
          {
            name: "Inactive suppliers",
            value: suppliers.filter(item => !item.active).length,
          },
        ].map(item => (
          <article className="gs-metric" key={item.name}>
            <span>{item.name}</span>

            <strong>
              {directory.data ? item.value : "—"}
            </strong>
          </article>
        ))}
      </div>

      <Notice>{action.notice}</Notice>
      <Notice error>{action.error}</Notice>

      {editing && mayManage && (
        <SupplierEditor
          key={editing === "create" ? "new" : editing.id}
          supplier={editing === "create" ? null : editing}
          disabled={action.busy}
          close={() => setEditing(null)}
          submit={supplier =>
            void action.execute(
              () => saveSupplier(api, staff, supplier),
              "Supplier saved successfully.",
              () => {
                setEditing(null);
                directory.refresh();
              },
            )
          }
        />
      )}

      <section className="gs-panel">
        <div className="gs-search">
          <div className="gs-search-input">
            <Search size={17} />

            <input
              aria-label="Search suppliers"
              placeholder="Supplier, email, contact or phone"
              value={search}
              onChange={event =>
                setSearch(event.target.value)
              }
            />
          </div>

          <select
            aria-label="Supplier status"
            value={status}
            onChange={event =>
              setStatus(
                event.target.value as typeof status,
              )
            }
          >
            <option value="all">All suppliers</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>

        <Feedback
          loading={directory.loading}
          error={directory.error}
          retry={directory.refresh}
        />

        {directory.data && (
          <div className="gs-table-scroll">
            <table className="gs-table">
              <thead>
                <tr>
                  <th>Supplier</th>
                  <th>Contact</th>
                  <th>Address</th>
                  <th>Terms</th>
                  <th>Status</th>
                  {mayManage && <th>Actions</th>}
                </tr>
              </thead>

              <tbody>
                {visible.map(supplier => (
                  <tr key={supplier.id}>
                    <td>
                      <strong>{supplier.name}</strong>
                      <small>{supplier.contactName}</small>
                    </td>

                    <td>
                      {supplier.phone || "—"}
                      <small>{supplier.email}</small>
                    </td>

                    <td>{supplier.address || "—"}</td>

                    <td>{supplier.termsDays} days</td>

                    <td>
                      <span className="gs-state">
                        {supplier.active ? "Active" : "Inactive"}
                      </span>
                    </td>

                    {mayManage && (
                      <td>
                        <div className="gs-actions">
                          <button
                            className="gd-secondary"
                            disabled={action.busy}
                            onClick={() => setEditing(supplier)}
                          >
                            Edit
                          </button>

                          <button
                            className="gd-secondary"
                            disabled={action.busy}
                            onClick={() => {
                              if (
                                !window.confirm(
                                  `${
                                    supplier.active
                                      ? "Deactivate"
                                      : "Reactivate"
                                  } ${supplier.name}?`,
                                )
                              ) {
                                return;
                              }

                              void action.execute(
                                () =>
                                  toggleSupplier(
                                    api,
                                    staff,
                                    supplier.id,
                                    !supplier.active,
                                  ),

                                "Supplier status updated.",

                                directory.refresh,
                              );
                            }}
                          >
                            {supplier.active
                              ? "Deactivate"
                              : "Reactivate"}
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}

                {!visible.length && (
                  <tr>
                    <td colSpan={mayManage ? 6 : 5}>
                      No suppliers match the selected filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}

/* =========================================================
   PRODUCT PACKAGING MANAGEMENT
   ========================================================= */

function PackagingWorkspace({
  api,
  staff,
}: Props) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");

  const loader = useCallback(
    () => loadPackaging(api, staff, query),
    [api, staff, query],
  );

  const catalogue = useResource(loader);

  const action = useBusinessAction();

  const canManage =
    catalogue.data?.canManage === true &&
    manager(staff);

  function configure(
    product: PackagingProduct,
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    const values = new FormData(event.currentTarget);

    const unitName =
      read(values, "unitName").toLowerCase();

    const quantity =
      Number(read(values, "unitsPerPackage"));

    if (
      !window.confirm(
        `Configure ${unitName} as ${quantity} individual bottles for ${product.name}? Existing purchase and wholesale records retain their saved conversions.`,
      )
    ) {
      return;
    }

    void action.execute(
      () =>
        savePackaging(
          api,
          staff,
          product.id,
          unitName,
          quantity,
        ),

      "Packaging conversion saved.",

      catalogue.refresh,
    );
  }

  return (
    <section className="gs-workspace">
      <section className="gs-panel">
        <div className="gs-section-heading">
          <h3>
            <Boxes size={20} />
            Packaging & selling units
          </h3>
        </div>

        <p className="gs-muted">
          Configure packs, cartons and boxes against
          existing product variants. Inventory continues
          to count individual bottles.
        </p>

        <form
          className="gs-search"
          onSubmit={event => {
            event.preventDefault();
            setQuery(search.trim());
          }}
        >
          <div className="gs-search-input">
            <Search size={17} />

            <input
              value={search}
              aria-label="Find product packaging"
              placeholder="Search SKU or fragrance"
              maxLength={80}
              onChange={event =>
                setSearch(event.target.value)
              }
            />
          </div>

          <button className="gd-primary" type="submit">
            Search
          </button>
        </form>

        <p className="gs-muted">
          The existing packaging service returns up to
          25 matching variants. Refine the search to
          locate the exact SKU.
        </p>
      </section>

      <Notice>{action.notice}</Notice>
      <Notice error>{action.error}</Notice>

      <Feedback
        loading={catalogue.loading}
        error={catalogue.error}
        retry={catalogue.refresh}
      />

      {catalogue.data?.items.map(product => (
        <section className="gs-panel" key={product.id}>
          <div className="gs-section-heading">
            <div>
              <h3>{product.name}</h3>

              <p className="gs-muted">
                {product.sku}
                {product.sizeMl
                  ? ` · ${product.sizeMl} ml`
                  : ""}
              </p>
            </div>

            <span className="gs-state">
              Individual bottle available by default
            </span>
          </div>

          {product.packages.map(pack => (
            <div
              className="gs-section-heading"
              key={pack.id}
            >
              <div>
                <strong>{pack.unitName}</strong>

                <p className="gs-muted">
                  {pack.unitsPerPackage} bottles per unit
                  {" · "}
                  {pack.active ? "Active" : "Inactive"}
                </p>
              </div>

              {canManage && pack.active && (
                <button
                  className="gd-secondary"
                  disabled={action.busy}
                  onClick={() => {
                    if (
                      !window.confirm(
                        `Deactivate ${pack.unitName} for future orders?`,
                      )
                    ) {
                      return;
                    }

                    void action.execute(
                      () =>
                        deactivatePackaging(
                          api,
                          staff,
                          pack.id,
                        ),

                      "Package deactivated.",

                      catalogue.refresh,
                    );
                  }}
                >
                  Deactivate
                </button>
              )}
            </div>
          ))}

          {!product.packages.length && (
            <p className="gs-muted">
              No additional package types configured.
            </p>
          )}

          {canManage && (
            <form onSubmit={event => configure(product, event)}>
              <fieldset disabled={action.busy}>
                <div className="gs-form-grid">
                  <label>
                    Package name

                    <input
                      name="unitName"
                      placeholder="e.g. carton"
                      minLength={2}
                      maxLength={32}
                      required
                    />
                  </label>

                  <label>
                    Bottles per package

                    <input
                      name="unitsPerPackage"
                      type="number"
                      min={2}
                      max={100000}
                      step={1}
                      placeholder="e.g. 12"
                      required
                    />
                  </label>
                </div>

                <p className="gs-muted">
                  Using an existing package name updates
                  its conversion and reactivates it.
                </p>

                <button
                  className="gd-primary"
                  type="submit"
                >
                  Save package
                </button>
              </fieldset>
            </form>
          )}
        </section>
      ))}

      {catalogue.data &&
        !catalogue.data.items.length && (
          <Notice>No matching variants.</Notice>
        )}
    </section>
  );
}

/* =========================================================
   PURCHASE BASKET CONTRACT
   ========================================================= */

interface PurchaseBasketLine {
  id: string;
  product: PackagingProduct;
  packageId: string | null;
  unitName: string;
  unitsPerPackage: number;
  quantity: number;
  baseUnitCostMinor: number;
}

function calculatePurchase(
  lines: readonly PurchaseBasketLine[],
) {
  let totalMinor = 0;
  let bottles = 0;

  for (const line of lines) {
    const base =
      line.quantity * line.unitsPerPackage;

    const amount =
      base * line.baseUnitCostMinor;

    if (
      !Number.isSafeInteger(base) ||
      base < 1 ||
      base > 100000 ||
      !Number.isSafeInteger(amount) ||
      amount < 1
    ) {
      throw new Error(
        "Invalid purchase quantity or cost.",
      );
    }

    totalMinor += amount;
    bottles += base;

    if (
      !Number.isSafeInteger(totalMinor) ||
      totalMinor > 900000000000000
    ) {
      throw new Error(
        "Purchase total exceeds the supported limit.",
      );
    }
  }

  return { totalMinor, bottles };
}

/* =========================================================
   SELECT PURCHASE QUANTITIES AND COST
   ========================================================= */

function PurchaseProductForm({
  product,
  disabled,
  add,
  close,
}: {
  product: PackagingProduct;
  disabled: boolean;
  add: (line: PurchaseBasketLine) => void;
  close: () => void;
}) {
  const [packageId, setPackageId] = useState("");

  const [quantity, setQuantity] = useState("1");

  const [cost, setCost] = useState("");

  const [error, setError] = useState("");

  const selected = product.packages.find(
    pack => pack.id === packageId && pack.active,
  );

  const factor = selected?.unitsPerPackage ?? 1;

  const bottles = Number(quantity) * factor;

  function submit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (disabled) return;

    try {
      const unitCost = parseWholesaleMoney(cost);

      const line: PurchaseBasketLine = {
        id: crypto.randomUUID(),
        product,

        packageId: selected?.id ?? null,

        unitName:
          selected?.unitName ?? "Individual bottle",

        unitsPerPackage: factor,
        quantity: Number(quantity),
        baseUnitCostMinor: unitCost,
      };

      if (
        !Number.isSafeInteger(line.quantity) ||
        line.quantity < 1 ||
        line.quantity > 100000 ||
        unitCost <= 0 ||
        unitCost > 900000000000
      ) {
        throw new Error(
          "Enter a valid quantity and bottle cost.",
        );
      }

      calculatePurchase([line]);

      add(line);
      setError("");

    } catch (issue) {
      setError(errorText(issue));
    }
  }

  return (
    <section className="gs-panel">
      <div className="gs-section-heading">
        <h3>{product.name}</h3>

        <button
          className="gd-secondary"
          onClick={close}
        >
          Cancel selection
        </button>
      </div>

      <form onSubmit={submit}>
        <fieldset disabled={disabled}>
          <div className="gs-form-grid">
            <label className="gs-full">
              Purchase unit

              <select
                value={packageId}
                onChange={event =>
                  setPackageId(event.target.value)
                }
              >
                <option value="">
                  Individual bottle
                </option>

                {product.packages
                  .filter(pack => pack.active)
                  .map(pack => (
                    <option key={pack.id} value={pack.id}>
                      {pack.unitName}
                      {" · "}
                      {pack.unitsPerPackage} bottles
                    </option>
                  ))}
              </select>
            </label>

            <label>
              Number of selected units

              <input
                type="number"
                value={quantity}
                min={1}
                max={100000}
                step={1}
                required
                onChange={event =>
                  setQuantity(event.target.value)
                }
              />
            </label>

            <label>
              Purchase cost per individual bottle (₦)

              <input
                value={cost}
                inputMode="decimal"
                placeholder="e.g. 3500.00"
                required
                onChange={event =>
                  setCost(event.target.value)
                }
              />
            </label>
          </div>

          <p className="gs-muted">
            {Number.isSafeInteger(bottles) && bottles > 0
              ? `${bottles.toLocaleString("en-NG")} individual bottles`
              : "Enter a valid quantity."}
            {" · "}
            Cost is per bottle, not per carton.
          </p>

          <Notice error>{error}</Notice>

          <button className="gd-primary" type="submit">
            <Plus size={16} />
            Add purchase line
          </button>
        </fieldset>
      </form>
    </section>
  );
}

/* =========================================================
   PURCHASE PRODUCT SEARCH
   ========================================================= */

function PurchaseProductSearch({
  api,
  staff,
  disabled,
  add,
}: Props & {
  disabled: boolean;
  add: (line: PurchaseBasketLine) => void;
}) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");

  const [selected, setSelected] =
    useState<PackagingProduct | null>(null);

  const loader = useCallback(
    () => loadPackaging(api, staff, query),
    [api, staff, query],
  );

  const catalogue = useResource(loader);

  return (
    <section className="gs-panel">
      <h3>Find products to purchase</h3>

      <form
        className="gs-search"
        onSubmit={event => {
          event.preventDefault();
          setQuery(search.trim());
          setSelected(null);
        }}
      >
        <div className="gs-search-input">
          <Search size={17} />

          <input
            aria-label="Search purchase products"
            placeholder="Fragrance or SKU"
            maxLength={80}
            value={search}
            onChange={event =>
              setSearch(event.target.value)
            }
          />
        </div>

        <button className="gd-primary" type="submit">
          Search
        </button>
      </form>

      {selected && (
        <PurchaseProductForm
          key={selected.id}
          product={selected}
          disabled={disabled}
          close={() => setSelected(null)}
          add={line => {
            add(line);
            setSelected(null);
          }}
        />
      )}

      <Feedback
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
                  <th>Product</th>
                  <th>SKU</th>
                  <th>Active packaging</th>
                  <th>Action</th>
                </tr>
              </thead>

              <tbody>
                {catalogue.data.items.map(product => (
                  <tr key={product.id}>
                    <td>
                      <strong>{product.name}</strong>

                      <small>
                        {product.sizeMl
                          ? `${product.sizeMl} ml`
                          : ""}
                      </small>
                    </td>

                    <td>{product.sku}</td>

                    <td>
                      {product.packages
                        .filter(pack => pack.active)
                        .map(pack =>
                          `${pack.unitName} (${pack.unitsPerPackage})`,
                        )
                        .join(", ") ||
                        "Individual bottle"}
                    </td>

                    <td>
                      <button
                        className="gd-secondary"
                        disabled={disabled}
                        onClick={() => setSelected(product)}
                      >
                        Select
                      </button>
                    </td>
                  </tr>
                ))}

                {!catalogue.data.items.length && (
                  <tr>
                    <td colSpan={4}>No matching products.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <p className="gs-muted">
            Showing up to 25 matching variants.
            Search by SKU to find a specific product.
          </p>
        </>
      )}
    </section>
  );
}

/* =========================================================
   CREATE PURCHASE ORDER
   ========================================================= */

function PurchaseEditor({
  api,
  staff,
  register,
  disabled,
  save,
}: Props & {
  register: PurchaseRegister;
  disabled: boolean;
  save: (request: PurchaseMutation) => void;
}) {
  const [basket, setBasket] =
    useState<PurchaseBasketLine[]>([]);

  const [error, setError] = useState("");

  let totals = {
    totalMinor: 0,
    bottles: 0,
  };

  try {
    totals = calculatePurchase(basket);
  } catch {
    // Validation is repeated on submission.
  }

  function add(line: PurchaseBasketLine) {
    if (disabled) return;

    try {
      if (basket.length >= 40) {
        throw new Error(
          "A purchase supports up to 40 product lines.",
        );
      }

      if (
        basket.some(item =>
          item.product.id === line.product.id,
        )
      ) {
        throw new Error(
          "This SKU is already in the order. Remove its line before changing the package or quantity.",
        );
      }

      const next = [...basket, line];

      calculatePurchase(next);

      setBasket(next);
      setError("");

    } catch (issue) {
      setError(errorText(issue));
    }
  }

  function submit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (disabled) return;

    try {
      const values = new FormData(event.currentTarget);

      const result = calculatePurchase(basket);

      const request: PurchaseMutation = {
        action: "create",

        payload: {
          requestKey: crypto.randomUUID(),

          supplierId: read(values, "supplierId"),

          locationId: read(values, "locationId"),

          expectedDate:
            read(values, "expectedDate") || null,

          note: read(values, "note"),

          lines: basket.map(line => ({
            sku: line.product.sku,
            quantity: line.quantity,
            baseUnitCostMinor: line.baseUnitCostMinor,
            packageId: line.packageId,
          })),
        },
      };

      if (
        !basket.length ||
        !isPurchaseMutation(request)
      ) {
        throw new Error(
          "Choose a supplier, location and valid product lines.",
        );
      }

      if (
        !window.confirm(
          `Save a draft purchase for ${result.bottles} bottles, costing ${money(result.totalMinor)}? Stock is not received until approval and delivery confirmation.`,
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

  return (
    <section className="gs-workspace">
      <section className="gs-panel">
        <div className="gs-section-heading">
          <h3>New purchase order</h3>

          <span className="gs-state">
            Draft
          </span>
        </div>

        <Notice error>{error}</Notice>

        {/* Selected items stay above the catalogue. */}

        <div className="gs-table-scroll">
          <table className="gs-table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Unit</th>
                <th>Ordered</th>
                <th>Bottles</th>
                <th>Cost / bottle</th>
                <th>Line total</th>
                <th>Remove</th>
              </tr>
            </thead>

            <tbody>
              {basket.map(line => (
                <tr key={line.id}>
                  <td>
                    <strong>{line.product.name}</strong>
                    <small>{line.product.sku}</small>
                  </td>

                  <td>
                    {line.unitName}
                    <small>
                      {line.unitsPerPackage} per unit
                    </small>
                  </td>

                  <td>{line.quantity}</td>

                  <td>
                    {line.quantity * line.unitsPerPackage}
                  </td>

                  <td>{money(line.baseUnitCostMinor)}</td>

                  <td>
                    {money(
                      line.quantity *
                        line.unitsPerPackage *
                        line.baseUnitCostMinor,
                    )}
                  </td>

                  <td>
                    <button
                      className="gd-secondary"
                      aria-label={`Remove ${line.product.name}`}
                      disabled={disabled}
                      onClick={() =>
                        setBasket(current =>
                          current.filter(
                            item => item.id !== line.id,
                          ),
                        )
                      }
                    >
                      <Trash2 size={16} />
                    </button>
                  </td>
                </tr>
              ))}

              {!basket.length && (
                <tr>
                  <td colSpan={7}>
                    Search and select products below.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="gs-metric-grid">
          <article className="gs-metric">
            <span>Purchase lines</span>
            <strong>{basket.length}</strong>
          </article>

          <article className="gs-metric">
            <span>Individual bottles</span>
            <strong>{totals.bottles}</strong>
          </article>

          <article className="gs-metric">
            <span>Purchase commitment</span>
            <strong>{money(totals.totalMinor)}</strong>
          </article>
        </div>

        <form onSubmit={submit}>
          <fieldset disabled={disabled}>
            <div className="gs-form-grid">
              <label>
                Supplier

                <select name="supplierId" required>
                  <option value="">Select supplier</option>

                  {register.suppliers
                    .filter(item => item.active)
                    .map(item => (
                      <option key={item.id} value={item.id}>
                        {item.name}
                      </option>
                    ))}
                </select>
              </label>

              <label>
                Receiving location

                <select
                  name="locationId"
                  required
                  defaultValue={
                    register.locations.length === 1
                      ? register.locations[0].id
                      : ""
                  }
                >
                  <option value="">Select location</option>

                  {register.locations.map(item => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Expected delivery date

                <input
                  name="expectedDate"
                  type="date"
                />
              </label>

              <label className="gs-full">
                Purchase notes

                <textarea
                  name="note"
                  rows={3}
                  maxLength={500}
                />
              </label>
            </div>

            <button
              type="submit"
              className="gd-primary"
              disabled={
                !basket.length ||
                !register.suppliers.some(item => item.active) ||
                !register.locations.length
              }
            >
              <ClipboardList size={17} />
              Save purchase order
            </button>
          </fieldset>
        </form>
      </section>

      <PurchaseProductSearch
        api={api}
        staff={staff}
        disabled={disabled}
        add={add}
      />
    </section>
  );
}

/* =========================================================
   PURCHASE RECEIVING

   For packaged orders, entered quantities are in
   the original package units. The backend converts
   them to individual units using the saved snapshot.
   ========================================================= */

function ReceivePurchaseLine({
  line,
  disabled,
  receive,
}: {
  line: PackagedLine;
  disabled: boolean;
  receive: (request: PurchaseMutation) => void;
}) {
  const remaining =
    line.quantity - line.receivedQuantity;

  const factor =
    line.packageAware ? line.unitsPerEntry : 1;

  const maximum =
    Math.floor(remaining / factor);

  const [error, setError] = useState("");

  if (remaining <= 0) {
    return <span className="gs-state">Received</span>;
  }

  if (maximum <= 0) {
    return (
      <Notice error>
        Remaining stock is below one saved package unit.
        This legacy balance requires review.
      </Notice>
    );
  }

  function submit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (disabled) return;

    const values = new FormData(event.currentTarget);

    const quantity =
      Number(read(values, "quantity"));

    if (
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      quantity > maximum
    ) {
      setError(
        "Receipt exceeds the outstanding purchase quantity.",
      );
      return;
    }

    if (
      !window.confirm(
        `Receive ${quantity} ${
          line.packageAware
            ? line.enteredUnit
            : "individual unit(s)"
        } (${quantity * factor} bottles) into live inventory?`,
      )
    ) {
      return;
    }

    setError("");

    receive({
      action: "receive",

      payload: {
        lineId: line.id,
        requestKey: crypto.randomUUID(),
        quantity,
        packageAware: line.packageAware,
      },
    });
  }

  return (
    <form onSubmit={submit}>
      <fieldset disabled={disabled}>
        <label>
          Receive {line.packageAware
            ? line.enteredUnit
            : "bottle"} quantity

          <input
            name="quantity"
            type="number"
            min={1}
            max={maximum}
            step={1}
            required
            placeholder={`Max ${maximum}`}
          />
        </label>

        <Notice error>{error}</Notice>

        <button className="gd-secondary" type="submit">
          <PackagePlus size={15} />
          Receive
        </button>
      </fieldset>
    </form>
  );
}

/* =========================================================
   PURCHASE ORDER DETAILS
   ========================================================= */

function PurchaseDetails({
  order,
  canApprove,
  disabled,
  approve,
  receive,
  close,
}: {
  order: PackagedOrder;
  canApprove: boolean;
  disabled: boolean;
  approve: () => void;
  receive: (request: PurchaseMutation) => void;
  close: () => void;
}) {
  const receivingAllowed =
    order.status === "approved" ||
    order.status === "partially_received";

  return (
    <section className="gs-panel">
      <div className="gs-section-heading">
        <div>
          <h3>
            PO-{order.id.slice(0, 8).toUpperCase()}
          </h3>

          <p className="gs-muted">
            {order.supplierName}
            {" · "}
            {order.locationName}
          </p>
        </div>

        <button
          className="gd-secondary"
          onClick={close}
        >
          Close details
        </button>
      </div>

      <div className="gs-actions">
        <span className="gs-state">
          {order.status.replaceAll("_", " ")}
        </span>

        <span>
          {money(order.totalMinor)}
        </span>

        {order.status === "draft" && canApprove && (
          <button
            className="gd-primary"
            disabled={disabled}
            onClick={approve}
          >
            Approve purchase
          </button>
        )}
      </div>

      <p className="gs-muted">
        Created: {dateLabel(order.createdAt)}
        {" · "}
        Expected: {order.expectedDate || "Not specified"}
      </p>

      {order.note && <Notice>{order.note}</Notice>}

      <div className="gs-table-scroll">
        <table className="gs-table">
          <thead>
            <tr>
              <th>Product</th>
              <th>Ordered packages</th>
              <th>Ordered bottles</th>
              <th>Received bottles</th>
              <th>Outstanding bottles</th>
              <th>Cost / bottle</th>
              {receivingAllowed && <th>Receive</th>}
            </tr>
          </thead>

          <tbody>
            {order.lines.map(line => (
              <tr key={line.id}>
                <td>
                  <strong>{line.productName}</strong>
                  <small>{line.sku}</small>
                </td>

                <td>
                  {line.enteredQuantity}
                  {" × "}
                  {line.enteredUnit}

                  <small>
                    {line.unitsPerEntry} bottles per unit
                  </small>
                </td>

                <td>{line.quantity}</td>
                <td>{line.receivedQuantity}</td>

                <td>
                  {line.quantity - line.receivedQuantity}
                </td>

                <td>{money(line.unitCostMinor)}</td>

                {receivingAllowed && (
                  <td>
                    <ReceivePurchaseLine
                      line={line}
                      disabled={disabled}
                      receive={receive}
                    />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {order.status === "draft" && (
        <Notice>
          This purchase must be approved before stock
          can be received.
        </Notice>
      )}
    </section>
  );
}

/* =========================================================
   NATIVE PURCHASING WORKSPACE
   ========================================================= */

function PurchaseOrders({
  api,
  staff,
}: Props) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");

  const [creating, setCreating] = useState(false);

  const [selected, setSelected] =
    useState<string | null>(null);

  const [revision, setRevision] = useState(0);

  const [notice, setNotice] = useState("");

  const loader = useCallback(
    () => loadPurchases(api, staff),
    [api, staff],
  );

  const resource = useResource(loader);

  const register = resource.data;

  const approval = useBusinessAction();

  const mutation = useRecoverableMutation<
    PurchaseMutation,
    string
  >({
    storageKey:
      `golden-rose-desktop-purchases:${staff.id}`,

    validate: isPurchaseMutation,

    send: request =>
      savePurchase(api, staff, request),
  });

  const disabled =
    mutation.busy ||
    mutation.blocked ||
    approval.busy ||
    Boolean(mutation.pending);

  const purchases = register?.purchases ?? [];

  const selectedOrder = purchases.find(
    item => item.id === selected,
  );

  function saved(id: string) {
    const wasCreate =
      mutation.pending?.action === "create" ||
      creating;

    setNotice(
      wasCreate
        ? "Purchase order saved successfully."
        : "Stock receipt confirmed successfully.",
    );

    if (wasCreate) {
      setSelected(id);
      setCreating(false);
    }

    setRevision(value => value + 1);
    resource.refresh();
  }

  function submit(request: PurchaseMutation) {
    if (disabled) return;

    setNotice("");

    void mutation.start(
      request,
      id => {
        if (request.action === "create") {
          setSelected(id);
          setCreating(false);
        }

        setNotice(
          request.action === "create"
            ? "Purchase order created."
            : "Stock receipt confirmed.",
        );

        setRevision(value => value + 1);
        resource.refresh();
      },
    );
  }

  const filtered = purchases.filter(order =>
    (
      status === "all" ||
      order.status === status
    ) &&
    [
      order.supplierName,
      order.locationName,
      order.id,
      `PO-${order.id.slice(0, 8)}`,
      ...order.lines.map(line => line.sku),
    ].some(value =>
      value.toLowerCase().includes(
        search.trim().toLowerCase(),
      ),
    ),
  );

  return (
    <section className="gs-workspace">
      <div className="gs-section-heading">
        <h3>Purchase register</h3>

        <div className="gs-actions">
          <button
            className="gd-secondary"
            disabled={resource.loading || mutation.busy}
            onClick={resource.refresh}
          >
            <RefreshCw size={16} />
            Refresh
          </button>

          <button
            className="gd-primary"
            disabled={!register || disabled}
            onClick={() => {
              setSelected(null);
              setCreating(value => !value);
            }}
          >
            <Plus size={17} />
            {creating
              ? "Close purchase editor"
              : "New purchase"}
          </button>
        </div>
      </div>

      <div className="gs-metric-grid">
        {[
          {
            label: "Purchase orders",
            value: purchases.length,
          },
          {
            label: "Awaiting approval",
            value: purchases.filter(
              item => item.status === "draft",
            ).length,
          },
          {
            label: "Awaiting deliveries",
            value: purchases.filter(item =>
              ["approved", "partially_received"]
                .includes(item.status),
            ).length,
          },
          {
            label: "Fully received",
            value: purchases.filter(
              item => item.status === "received",
            ).length,
          },
        ].map(item => (
          <article
            key={item.label}
            className="gs-metric"
          >
            <span>{item.label}</span>

            <strong>
              {register ? item.value : "—"}
            </strong>
          </article>
        ))}
      </div>

      <Notice>{notice}</Notice>
      <Notice>{approval.notice}</Notice>
      <Notice error>{approval.error}</Notice>

      {(mutation.pending ||
        mutation.blocked ||
        mutation.message) && (
        <section className="gs-recovery">
          <strong>Purchase request recovery</strong>

          <Notice>
            {mutation.message ||
              "A submitted purchase or delivery is awaiting confirmation."}
          </Notice>

          {mutation.pending && (
            <div className="gs-actions">
              <button
                className="gd-primary"
                disabled={mutation.busy}
                onClick={() =>
                  void mutation.retry(saved)
                }
              >
                Retry saved request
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
        loading={resource.loading}
        error={resource.error}
        retry={resource.refresh}
      />

      {register && (
        <>
          {!register.suppliers.some(item => item.active) && (
            <Notice>
              No active suppliers are available. Create
              or reactivate a supplier before purchasing.
            </Notice>
          )}

          {creating && (
            <PurchaseEditor
              key={`${staff.id}:${revision}`}
              api={api}
              staff={staff}
              register={register}
              disabled={disabled}
              save={submit}
            />
          )}

          {selectedOrder && (
            <PurchaseDetails
              key={`${selectedOrder.id}:${revision}`}
              order={selectedOrder}
              canApprove={manager(staff)}
              disabled={disabled}
              close={() => setSelected(null)}
              receive={submit}
              approve={() => {
                if (
                  !window.confirm(
                    "Approve this purchase order for stock receiving?",
                  )
                ) {
                  return;
                }

                void approval.execute(
                  () =>
                    approvePurchase(
                      api,
                      staff,
                      selectedOrder.id,
                    ),

                  "Purchase approved.",

                  () => {
                    setRevision(value => value + 1);
                    resource.refresh();
                  },
                );
              }}
            />
          )}

          <section className="gs-panel">
            <div className="gs-search">
              <div className="gs-search-input">
                <Search size={17} />

                <input
                  value={search}
                  aria-label="Search purchase orders"
                  placeholder="Supplier, SKU or purchase reference"
                  onChange={event =>
                    setSearch(event.target.value)
                  }
                />
              </div>

              <select
                aria-label="Purchase status"
                value={status}
                onChange={event =>
                  setStatus(event.target.value)
                }
              >
                <option value="all">All statuses</option>
                <option value="draft">Draft</option>
                <option value="approved">Approved</option>

                <option value="partially_received">
                  Partially received
                </option>

                <option value="received">Received</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>

            <div className="gs-table-scroll">
              <table className="gs-table">
                <thead>
                  <tr>
                    <th>Purchase</th>
                    <th>Supplier</th>
                    <th>Location</th>
                    <th>Total cost</th>
                    <th>Received / ordered</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>

                <tbody>
                  {filtered.map(order => {
                    const received = order.lines.reduce(
                      (sum, line) =>
                        sum + line.receivedQuantity,
                      0,
                    );

                    const ordered = order.lines.reduce(
                      (sum, line) =>
                        sum + line.quantity,
                      0,
                    );

                    return (
                      <tr key={order.id}>
                        <td>
                          <strong>
                            PO-{order.id.slice(0, 8).toUpperCase()}
                          </strong>

                          <small>{dateLabel(order.createdAt)}</small>
                        </td>

                        <td>{order.supplierName}</td>
                        <td>{order.locationName}</td>
                        <td>{money(order.totalMinor)}</td>

                        <td>
                          {received} / {ordered} bottles
                        </td>

                        <td>
                          <span className="gs-state">
                            {order.status.replaceAll("_", " ")}
                          </span>
                        </td>

                        <td>
                          <button
                            className="gd-secondary"
                            onClick={() => {
                              setCreating(false);
                              setSelected(order.id);
                            }}
                          >
                            Open purchase
                          </button>
                        </td>
                      </tr>
                    );
                  })}

                  {!filtered.length && (
                    <tr>
                      <td colSpan={7}>
                        No purchase orders match these filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </section>
  );
}

/* =========================================================
   PURCHASING ENTRY POINT
   ========================================================= */

export function DesktopPurchasing({
  api,
  staff,
}: Props) {
  const [tab, setTab] = useState<
    "orders" | "packaging"
  >("orders");

  function changeTab(next: typeof tab) {
    if (next === tab) return;

    if (
      !window.confirm(
        "Switch purchasing views? Any unsaved form entries will be discarded. Submitted requests remain available for recovery.",
      )
    ) {
      return;
    }

    setTab(next);
  }

  return (
    <section className="gs-workspace">
      <header className="gs-heading">
        <div>
          <span className="gs-kicker">
            PROCUREMENT & STOCK RECEIVING
          </span>

          <h2>Purchasing</h2>

          <p>
            Order products from suppliers, manage packs
            and cartons, and receive deliveries into inventory.
          </p>
        </div>
      </header>

      <div className="gs-actions">
        <button
          className={
            tab === "orders"
              ? "gd-primary"
              : "gd-secondary"
          }
          aria-pressed={tab === "orders"}
          onClick={() => changeTab("orders")}
        >
          <Truck size={17} />
          Purchase orders
        </button>

        <button
          className={
            tab === "packaging"
              ? "gd-primary"
              : "gd-secondary"
          }
          aria-pressed={tab === "packaging"}
          onClick={() => changeTab("packaging")}
        >
          <Boxes size={17} />
          Packaging & units
        </button>
      </div>

      {tab === "orders" ? (
        <PurchaseOrders
          api={api}
          staff={staff}
        />
      ) : (
        <PackagingWorkspace
          api={api}
          staff={staff}
        />
      )}
    </section>
  );
}