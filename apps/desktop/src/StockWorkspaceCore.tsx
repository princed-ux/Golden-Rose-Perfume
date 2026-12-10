import {
  useCallback,
  useState,
  type FormEvent,
} from "react";

import {
  ArrowLeft,
  ArrowRight,
  Barcode,
  Boxes,
  Package,
  PackagePlus,
  Plus,
  RefreshCw,
  Search,
  Warehouse,
  X,
} from "lucide-react";

import type {
  DesktopApi,
  StaffIdentity,
} from "./api";

import {
  UUID,
  canManageStockSetup,
  canReceiveStock,
  formatPrice,
  isStockReceipt,
  type StockReceipt,
} from "../../../src/lib/golden-rose/contracts";

import {
  cataloguePayload,
  type CatalogueCommand,
  type CataloguePublication,
  type ManagedProduct,
  type ManagedVariant,
} from "../../../src/lib/golden-rose/catalogue-management";

import {
  showStockQuantity,
  stockLabels,
  stockState,
} from "../../../src/lib/golden-rose/stock-evidence";

import {
  STOCK_PAGE_SIZE,
  isCatalogueMutation,
  loadCatalogue,
  loadProduct,
  saveCatalogue,
  loadInventory,
  loadInventorySummary,
  receiveInventory,
  type CatalogueMutation,
  type InventoryRow,
} from "./stock-api";

import {
  useResource,
  useRecoverableMutation,
} from "./stock-hooks";

import "./stock-workspace.css";

/* =========================================================
   SHARED MODULE CONTRACTS
   ========================================================= */

interface ModuleProps {
  api: DesktopApi;
  staff: StaffIdentity;
}

const number = (value: number) =>
  value.toLocaleString("en-NG");

function Notice({
  message,
  error = false,
}: {
  message: string;
  error?: boolean;
}) {
  if (!message) return null;

  return (
    <p
      className={
        "gs-notice" +
        (error ? " gs-notice--error" : "")
      }
      role={error ? "alert" : "status"}
    >
      {message}
    </p>
  );
}

function RecoveryNotice({
  message,
  pending,
  busy,
  blocked,
  retry,
  release,
}: {
  message: string;
  pending: boolean;
  busy: boolean;
  blocked: boolean;
  retry: () => void;
  release: () => void;
}) {
  if (!pending && !blocked && !message) {
    return null;
  }

  return (
    <section className="gs-recovery">
      <strong>Operation recovery</strong>

      <Notice
        message={
          message ||
          "A saved operation is awaiting confirmation."
        }
      />

      {pending && (
        <div className="gs-actions">
          <button
            className="gd-primary"
            disabled={busy}
            onClick={retry}
          >
            {busy ? "CheckingΓÇª" : "Retry saved request"}
          </button>

          <button
            className="gd-secondary"
            disabled={busy}
            onClick={release}
          >
            Release after verification
          </button>
        </div>
      )}
    </section>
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
      <p className="gs-notice" role="status">
        Loading live business recordsΓÇª
      </p>
    );
  }

  if (!error) return null;

  return (
    <div className="gs-recovery">
      <Notice message={error} error />

      <button
        className="gd-secondary"
        onClick={retry}
      >
        <RefreshCw size={15} />
        Retry
      </button>
    </div>
  );
}

function Metric({
  label,
  value,
}: {
  label: string;
  value: number | undefined;
}) {
  return (
    <article className="gs-metric">
      <span>{label}</span>

      <strong>
        {value === undefined ? "ΓÇö" : number(value)}
      </strong>
    </article>
  );
}

function Pagination({
  label,
  previous,
  next,
  canPrevious,
  canNext,
  disabled,
}: {
  label: string;
  previous: () => void;
  next: () => void;
  canPrevious: boolean;
  canNext: boolean;
  disabled?: boolean;
}) {
  return (
    <nav
      className="gs-pagination"
      aria-label="Record pagination"
    >
      <button
        disabled={disabled || !canPrevious}
        onClick={previous}
      >
        <ArrowLeft size={15} />
        Previous
      </button>

      <span>{label}</span>

      <button
        disabled={disabled || !canNext}
        onClick={next}
      >
        Next
        <ArrowRight size={15} />
      </button>
    </nav>
  );
}

/* =========================================================
   PRODUCT DETAIL FORM
   ========================================================= */

function ProductFields({
  product,
}: {
  product?: ManagedProduct;
}) {
  return (
    <div className="gs-form-grid">
      <label>
        Product name

        <input
          name="name"
          defaultValue={product?.name}
          placeholder="e.g. Oud Rose"
          required
          minLength={2}
          maxLength={200}
        />
      </label>

      <label>
        URL slug

        <input
          name="slug"
          defaultValue={product?.slug}
          placeholder="Automatically generated if empty"
          maxLength={240}
        />
      </label>

      <label>
        Brand

        <input
          name="brandName"
          defaultValue={product?.brand ?? ""}
          placeholder="e.g. Golden Rose"
          required={!product}
          maxLength={150}
        />
      </label>

      <label>
        Category

        <input
          name="categoryName"
          defaultValue={product?.category ?? ""}
          placeholder="e.g. Eau de Parfum"
          required={!product}
          maxLength={150}
        />
      </label>

      <label className="gs-full">
        Description

        <textarea
          name="description"
          defaultValue={product?.description ?? ""}
          placeholder="Fragrance notes and product information"
          maxLength={5000}
          rows={4}
        />
      </label>
    </div>
  );
}

function ProductIdentity({
  product,
}: {
  product: ManagedProduct;
}) {
  return (
    <>
      <input
        type="hidden"
        name="productId"
        value={product.productId}
      />

      <input
        type="hidden"
        name="revision"
        value={product.revision}
      />
    </>
  );
}

/* =========================================================
   VARIANT EDITING
   ========================================================= */

function VariantFields({
  variant,
  creating = false,
}: {
  variant?: ManagedVariant;
  creating?: boolean;
}) {
  return (
    <div className="gs-form-grid">
      {variant && (
        <input
          type="hidden"
          name="variantId"
          value={variant.variantId}
        />
      )}

      <label>
        Variant name

        <input
          name="variantName"
          defaultValue={variant?.name ?? ""}
          placeholder="e.g. 100 ml Spray"
          maxLength={150}
        />
      </label>

      <label>
        Concentration

        <input
          name="concentration"
          defaultValue={variant?.concentration ?? ""}
          placeholder="e.g. Eau de Parfum"
          maxLength={100}
        />
      </label>

      <label>
        SKU

        <input
          name="sku"
          defaultValue={variant?.sku ?? ""}
          placeholder="e.g. GR-001-100"
          required
          minLength={2}
          maxLength={80}
        />
      </label>

      <label>
        Barcode

        <input
          name="barcode"
          defaultValue={variant?.barcode ?? ""}
          placeholder="Scan or enter barcode"
          maxLength={128}
        />
      </label>

      <label>
        Bottle size (ml)

        <input
          name="sizeMl"
          type="number"
          step="0.01"
          min="0.01"
          max="99999999.99"
          defaultValue={variant?.sizeMl ?? ""}
          placeholder="e.g. 100"
          required={!variant || variant.sizeMl !== null}
        />
      </label>

      <label>
        Selling price (Γéª)

        <input
          name="price"
          inputMode="decimal"
          defaultValue={
            variant
              ? (variant.priceMinor / 100).toFixed(2)
              : ""
          }
          placeholder="e.g. 25000.00"
          required
        />
      </label>

      {!creating && (
        <label>
          Availability

          <select
            name="active"
            defaultValue={
              variant?.active === false
                ? "false"
                : "true"
            }
          >
            <option value="true">Active</option>
            <option value="false">Inactive</option>
          </select>
        </label>
      )}
    </div>
  );
}

type SubmitProduct = (
  action: CatalogueCommand,
  event: FormEvent<HTMLFormElement>,
) => void;

/* =========================================================
   CREATE PRODUCT
   ========================================================= */

function CreateProduct({
  disabled,
  submit,
}: {
  disabled: boolean;
  submit: SubmitProduct;
}) {
  return (
    <section className="gs-panel">
      <div className="gs-section-heading">
        <h3>New product</h3>

        <span className="gs-state">Draft</span>
      </div>

      <p className="gs-muted">
        Create the product and its first selling variant.
        Review it before publishing to customers.
      </p>

      <form
        onSubmit={event =>
          submit("create", event)
        }
      >
        <fieldset disabled={disabled}>
          <ProductFields />

          <h4>First selling variant</h4>

          <VariantFields creating />

          <div className="gs-actions">
            <button
              className="gd-primary"
              type="submit"
            >
              <Plus size={16} />
              Create product
            </button>
          </div>
        </fieldset>
      </form>
    </section>
  );
}

/* =========================================================
   EXISTING PRODUCT EDITOR
   ========================================================= */

function ProductEditor({
  api,
  staff,
  productId,
  disabled,
  submit,
}: ModuleProps & {
  productId: string;
  disabled: boolean;
  submit: SubmitProduct;
}) {
  const loader = useCallback(
    () => loadProduct(api, staff, productId),
    [api, staff, productId],
  );

  const resource = useResource(loader);
  const product = resource.data;

  if (!product) {
    return (
      <Loading
        loading={resource.loading}
        error={resource.error}
        retry={resource.refresh}
      />
    );
  }

  const editable =
    canManageStockSetup(staff.role) &&
    product.active;

  return (
    <div className="gs-editor">
      <section className="gs-panel">
        <div className="gs-section-heading">
          <div>
            <h3>{product.name}</h3>

            <p className="gs-muted">
              {product.variants.length} selling variant(s)
            </p>
          </div>

          <span className="gs-state">
            {!product.active
              ? "Inactive"
              : product.published
                ? "Published"
                : "Draft"}
          </span>
        </div>

        <form
          onSubmit={event =>
            submit("details", event)
          }
        >
          <fieldset disabled={disabled || !editable}>
            <ProductIdentity product={product} />

            <ProductFields product={product} />

            {editable && (
              <button
                className="gd-primary"
                type="submit"
              >
                Save product details
              </button>
            )}
          </fieldset>
        </form>

        {editable && (
          <form
            onSubmit={event => {
              event.preventDefault();

              if (
                window.confirm(
                  product.published
                    ? "Remove this product from the online shop?"
                    : "Publish this product to the online shop?",
                )
              ) {
                submit("publication", event);
              }
            }}
            className="gs-actions gs-publication"
          >
            <ProductIdentity product={product} />

            <input
              type="hidden"
              name="published"
              value={String(!product.published)}
            />

            <button
              className="gd-secondary"
              type="submit"
              disabled={disabled}
            >
              {product.published
                ? "Unpublish product"
                : "Publish product"}
            </button>
          </form>
        )}
      </section>

      <section className="gs-panel">
        <h3>Selling variants</h3>

        {product.variants.map(variant => (
          <details
            key={variant.variantId}
            className="gs-variant"
          >
            <summary>
              <span>
                {variant.name ||
                  (
                    variant.sizeMl
                      ? `${variant.sizeMl} ml`
                      : variant.sku || "Variant"
                  )}

                <small>
                  {variant.sku || "No SKU"}
                  {" ┬╖ "}
                  {formatPrice(
                    variant.priceMinor,
                    variant.currency,
                  )}
                </small>
              </span>

              <span className="gs-state">
                {variant.active ? "Active" : "Inactive"}
              </span>
            </summary>

            <form
              onSubmit={event =>
                submit("variant", event)
              }
            >
              <fieldset
                disabled={
                  disabled ||
                  !editable ||
                  variant.currency !== "NGN"
                }
              >
                <ProductIdentity product={product} />

                <VariantFields variant={variant} />

                {editable &&
                  variant.currency === "NGN" && (
                    <button
                      className="gd-primary"
                      type="submit"
                    >
                      Save variant
                    </button>
                  )}
              </fieldset>
            </form>

            {variant.currency !== "NGN" && (
              <Notice
                message="This variant retains its original currency and is read-only."
              />
            )}
          </details>
        ))}

        {editable && (
          <details className="gs-variant">
            <summary>
              <Plus size={17} />
              Add another variant
            </summary>

            <form
              onSubmit={event =>
                submit("variant", event)
              }
            >
              <fieldset disabled={disabled}>
                <ProductIdentity product={product} />

                <VariantFields />

                <button
                  className="gd-primary"
                  type="submit"
                >
                  Add variant
                </button>
              </fieldset>
            </form>
          </details>
        )}
      </section>

      {!editable && (
        <Notice message="This product is available in read-only mode for your account." />
      )}
    </div>
  );
}

/* =========================================================
   NATIVE PRODUCTS WORKSPACE
   ========================================================= */

export function DesktopProducts({
  api,
  staff,
}: ModuleProps) {
  const [search, setSearch] = useState("");

  const [filter, setFilter] = useState<{
    query: string;
    publication: CataloguePublication;
    page: number;
  }>({
    query: "",
    publication: "all",
    page: 1,
  });

  const [editor, setEditor] =
    useState<string | null>(null);

  const [editorRevision, setEditorRevision] =
    useState(0);

  const [notice, setNotice] = useState("");

  const [validationError, setValidationError] =
    useState("");

  const loader = useCallback(
    () =>
      loadCatalogue(
        api,
        staff,
        filter.query,
        filter.publication,
        filter.page,
      ),
    [
      api,
      staff,
      filter.query,
      filter.publication,
      filter.page,
    ],
  );

  const catalogue = useResource(loader);

  const mutation = useRecoverableMutation<
    CatalogueMutation,
    ManagedProduct
  >({
    storageKey:
      `golden-rose-desktop-catalogue:${staff.id}`,
    validate: isCatalogueMutation,
    send: request =>
      saveCatalogue(api, staff, request),
  });

  const data = catalogue.data;
  const overview = data?.overview;

  const mayEdit = canManageStockSetup(staff.role);

  const disabled =
    mutation.busy ||
    mutation.blocked ||
    Boolean(mutation.pending);

  function saved(product: ManagedProduct) {
    setNotice(
      `${product.name} was confirmed and saved.`,
    );

    setValidationError("");
    setEditor(product.productId);
    setEditorRevision(value => value + 1);

    catalogue.refresh();
  }

  const submit: SubmitProduct = (action, event) => {
    event.preventDefault();

    if (!mayEdit || disabled) return;

    const form = new FormData(event.currentTarget);

    form.set("requestId", crypto.randomUUID());

    const result = cataloguePayload(action, form);

    if (!result.data) {
      setValidationError(
        result.error || "Check the product details.",
      );
      return;
    }

    setValidationError("");
    setNotice("");

    void mutation.start(
      {
        action,
        payload: result.data,
      },
      saved,
    );
  };

  function refresh() {
    catalogue.refresh();
    setEditorRevision(value => value + 1);
  }

  return (
    <section className="gs-workspace">
      <header className="gs-heading">
        <div>
          <span className="gs-kicker">
            CATALOGUE MANAGEMENT
          </span>

          <h2>Products & fragrances</h2>

          <p>
            Manage the same live product collection
            used by the website and POS.
          </p>
        </div>

        <div className="gs-actions">
          <button
            className="gd-secondary"
            disabled={catalogue.loading}
            onClick={refresh}
          >
            <RefreshCw size={16} />
            Refresh
          </button>

          {mayEdit && (
            <button
              className="gd-primary"
              disabled={disabled}
              onClick={() => setEditor("create")}
            >
              <Plus size={17} />
              Add product
            </button>
          )}
        </div>
      </header>

      <div className="gs-metric-grid">
        <Metric
          label="Total products"
          value={overview?.totalProducts}
        />

        <Metric
          label="Published"
          value={overview?.publishedProducts}
        />

        <Metric
          label="Draft products"
          value={overview?.draftProducts}
        />

        <Metric
          label="Barcoded variants"
          value={overview?.barcodedVariants}
        />
      </div>

      <RecoveryNotice
        message={mutation.message}
        pending={Boolean(mutation.pending)}
        busy={mutation.busy}
        blocked={mutation.blocked}
        retry={() => void mutation.retry(saved)}
        release={mutation.releaseAfterReview}
      />

      <Notice message={notice} />

      <Notice
        message={validationError}
        error
      />

      {editor && (
        <div className="gs-editor-container">
          <div className="gs-section-heading">
            <strong>Product management</strong>

            <button
              className="gd-secondary"
              onClick={() => {
                setEditor(null);
                setValidationError("");
              }}
            >
              <X size={15} />
              Close editor
            </button>
          </div>

          {editor === "create" ? (
            <CreateProduct
              disabled={disabled}
              submit={submit}
            />
          ) : (
            <ProductEditor
              key={`${editor}:${editorRevision}`}
              api={api}
              staff={staff}
              productId={editor}
              disabled={disabled}
              submit={submit}
            />
          )}
        </div>
      )}

      <section className="gs-panel">
        <form
          className="gs-search"
          onSubmit={event => {
            event.preventDefault();

            setFilter(current => ({
              ...current,
              query: search.trim(),
              page: 1,
            }));
          }}
        >
          <div className="gs-search-input">
            <Search size={18} />

            <input
              aria-label="Search complete catalogue"
              value={search}
              onChange={event =>
                setSearch(event.target.value)
              }
              placeholder="Product, SKU or barcode"
              maxLength={80}
            />
          </div>

          <select
            aria-label="Publication status"
            value={filter.publication}
            onChange={event => {
              const publication =
                event.target.value as CataloguePublication;

              setFilter(current => ({
                ...current,
                publication,
                page: 1,
              }));
            }}
          >
            <option value="all">All products</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
          </select>

          <button
            type="submit"
            className="gd-primary"
          >
            Search
          </button>
        </form>

        <Loading
          loading={catalogue.loading}
          error={catalogue.error}
          retry={catalogue.refresh}
        />

        {data && (
          <>
            <p className="gs-muted">
              {number(data.total)} matching products
            </p>

            <div className="gs-table-scroll">
              <table className="gs-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Brand / category</th>
                    <th>Variants</th>
                    <th>Selling prices</th>
                    <th>Publication</th>
                    <th>Action</th>
                  </tr>
                </thead>

                <tbody>
                  {data.items.map(product => {
                    const prices =
                      product.variants
                        .filter(variant =>
                          variant.active &&
                          variant.currency === "NGN",
                        )
                        .map(variant =>
                          variant.priceMinor,
                        );

                    return (
                      <tr key={product.productId}>
                        <td>
                          <strong>{product.name}</strong>

                          <small>{product.slug}</small>
                        </td>

                        <td>
                          {product.brand || "ΓÇö"}

                          <small>
                            {product.category || "Uncategorized"}
                          </small>
                        </td>

                        <td>
                          {product.variants.length}

                          <small>
                            {product.variants
                              .filter(variant => variant.active)
                              .length} active
                          </small>
                        </td>

                        <td>
                          {prices.length
                            ? formatPrice(Math.min(...prices))
                            : "ΓÇö"}

                          {prices.length > 1 &&
                            Math.max(...prices) !==
                              Math.min(...prices) && (
                              <small>
                                to {formatPrice(Math.max(...prices))}
                              </small>
                            )}
                        </td>

                        <td>
                          <span className="gs-state">
                            {!product.active
                              ? "Inactive"
                              : product.published
                                ? "Published"
                                : "Draft"}
                          </span>
                        </td>

                        <td>
                          <button
                            className="gd-secondary"
                            onClick={() => {
                              setEditor(product.productId);
                              setValidationError("");
                            }}
                          >
                            {mayEdit ? "Manage" : "View"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}

                  {!data.items.length && (
                    <tr>
                      <td colSpan={6}>
                        No products match your search.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <Pagination
              label={`Page ${data.page} of ${data.pageCount}`}
              canPrevious={data.page > 1}
              canNext={data.page < data.pageCount}
              previous={() =>
                setFilter(current => ({
                  ...current,
                  page: data.page - 1,
                }))
              }
              next={() =>
                setFilter(current => ({
                  ...current,
                  page: data.page + 1,
                }))
              }
            />
          </>
        )}
      </section>
    </section>
  );
}

/* =========================================================
   STOCK BALANCE PRESENTATION
   ========================================================= */

function StockQuantity({
  item,
  value,
}: {
  item: InventoryRow;
  value: number;
}) {
  return (
    <>
      {showStockQuantity(item)
        ? number(value)
        : "ΓÇö"}
    </>
  );
}

/* =========================================================
   NATIVE STOCK RECEIVING
   ========================================================= */

function ReceivingForm({
  api,
  staff,
  locations,
  disabled,
  submit,
}: ModuleProps & {
  locations: {
    id: string;
    name: string;
  }[];
  disabled: boolean;
  submit: (receipt: StockReceipt) => void;
}) {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");

  const loader = useCallback(
    () => loadCatalogue(api, staff, query, "all", page),
    [api, staff, query, page],
  );

  const catalogue = useResource(loader);

  const variants =
    catalogue.data?.items
      .filter(product => product.active)
      .flatMap(product =>
        product.variants
          .filter(variant => variant.active)
          .map(variant => ({
            id: variant.variantId,

            label: [
              product.name,
              variant.sizeMl
                ? `${variant.sizeMl} ml`
                : variant.name,
              variant.sku,
              variant.barcode,
            ]
              .filter(Boolean)
              .join(" ┬╖ "),
          })),
      ) ?? [];

  function receive(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (disabled) return;

    const form = new FormData(event.currentTarget);

    const variantId = String(
      form.get("variantId") ?? "",
    );

    const locationId = String(
      form.get("locationId") ?? "",
    );

    const receipt: StockReceipt = {
      variantId,
      locationId,

      quantity: Number(form.get("quantity")),

      referenceId:
        String(form.get("referenceId") ?? "").trim() ||
        null,

      idempotencyKey: crypto.randomUUID(),
    };

    if (
      !isStockReceipt(receipt) ||
      !variants.some(item => item.id === variantId) ||
      !locations.some(item => item.id === locationId)
    ) {
      setError(
        "Choose a valid product, store and whole-number quantity.",
      );

      return;
    }

    const variant =
      variants.find(item => item.id === variantId);

    const location =
      locations.find(item => item.id === locationId);

    if (
      !window.confirm(
        `Receive ${receipt.quantity} units of ${variant?.label} into ${location?.name}? This updates live inventory.`,
      )
    ) {
      return;
    }

    setError("");
    submit(receipt);
  }

  return (
    <section className="gs-panel">
      <div className="gs-section-heading">
        <h3>
          <PackagePlus size={20} />
          Receive stock
        </h3>
      </div>

      <p className="gs-muted">
        Search the complete catalogue, choose a variant
        and record the quantity physically received.
      </p>

      <form
        className="gs-search"
        onSubmit={event => {
          event.preventDefault();
          setQuery(search.trim());
          setPage(1);
        }}
      >
        <div className="gs-search-input">
          <Barcode size={18} />

          <input
            aria-label="Find a product to receive"
            placeholder="Scan barcode or search SKU / product"
            value={search}
            onChange={event =>
              setSearch(event.target.value)
            }
            maxLength={80}
            disabled={disabled}
          />
        </div>

        <button
          type="submit"
          className="gd-secondary"
          disabled={disabled}
        >
          Find product
        </button>
      </form>

      <Loading
        loading={catalogue.loading}
        error={catalogue.error}
        retry={catalogue.refresh}
      />

      {catalogue.data && (
        <Pagination
          label={
            `Product page ${catalogue.data.page} ` +
            `of ${catalogue.data.pageCount}`
          }
          canPrevious={catalogue.data.page > 1}
          canNext={
            catalogue.data.page <
            catalogue.data.pageCount
          }
          disabled={disabled}
          previous={() =>
            setPage(catalogue.data!.page - 1)
          }
          next={() =>
            setPage(catalogue.data!.page + 1)
          }
        />
      )}

      <Notice message={error} error />

      <form onSubmit={receive}>
        <fieldset
          disabled={
            disabled ||
            catalogue.loading ||
            !variants.length ||
            !locations.length
          }
        >
          <div className="gs-form-grid">
            <label className="gs-full">
              Product / variant

              <select
                name="variantId"
                key={`${query}:${page}`}
                required
                defaultValue=""
              >
                <option value="" disabled>
                  Select a fragrance
                </option>

                {variants.map(item => (
                  <option
                    key={item.id}
                    value={item.id}
                  >
                    {item.label}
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
                  locations.length === 1
                    ? locations[0].id
                    : ""
                }
              >
                <option value="" disabled>
                  Select location
                </option>

                {locations.map(location => (
                  <option
                    key={location.id}
                    value={location.id}
                  >
                    {location.name}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Quantity received

              <input
                type="number"
                name="quantity"
                placeholder="e.g. 24"
                step={1}
                min={1}
                max={1000000}
                required
              />
            </label>

            <label className="gs-full">
              Delivery / receipt reference (optional)

              <input
                name="referenceId"
                placeholder="Supplier delivery note reference"
                maxLength={128}
              />
            </label>
          </div>

          <div className="gs-actions">
            <button
              type="submit"
              className="gd-primary"
            >
              <PackagePlus size={17} />
              Confirm stock receipt
            </button>
          </div>
        </fieldset>
      </form>
    </section>
  );
}

/* =========================================================
   NATIVE INVENTORY WORKSPACE
   ========================================================= */

export function DesktopInventory({
  api,
  staff,
}: ModuleProps) {
  const [offset, setOffset] = useState(0);

  const [receiving, setReceiving] = useState(false);

  const [receivingRevision, setReceivingRevision] =
    useState(0);

  const [notice, setNotice] = useState("");

  const loader = useCallback(
    () => loadInventory(api, staff, offset),
    [api, staff, offset],
  );

  const summaryLoader = useCallback(
    () => loadInventorySummary(api, staff),
    [api, staff],
  );

  const inventory = useResource(loader);

  const summary = useResource(summaryLoader);

  const mutation = useRecoverableMutation<
    StockReceipt,
    string
  >({
    storageKey:
      `golden-rose-desktop-receiving:${staff.id}`,

    validate: isStockReceipt,

    send: receipt =>
      receiveInventory(api, staff, receipt),
  });

  const mayReceive = canReceiveStock(staff.role);

  const disabled =
    mutation.busy ||
    mutation.blocked ||
    Boolean(mutation.pending);

  function refresh() {
    inventory.refresh();
    summary.refresh();
  }

  function received(movementId: string) {
    setNotice(
      `Stock receipt confirmed. Movement reference: ${movementId}`,
    );

    setReceiving(false);
    setReceivingRevision(value => value + 1);

    refresh();
  }

  const locations =
    inventory.data?.locations.filter(
      location =>
        location.active &&
        UUID.test(location.id),
    ) ?? [];

  const totals = summary.data;

  return (
    <section className="gs-workspace">
      <header className="gs-heading">
        <div>
          <span className="gs-kicker">
            STOCK OPERATIONS
          </span>

          <h2>Inventory & stock</h2>

          <p>
            Monitor physical stock, available quantities
            and receipts across authorized locations.
          </p>
        </div>

        <div className="gs-actions">
          <button
            className="gd-secondary"
            disabled={inventory.loading || summary.loading}
            onClick={refresh}
          >
            <RefreshCw size={16} />
            Refresh
          </button>

          {mayReceive && (
            <button
              className="gd-primary"
              disabled={disabled}
              onClick={() =>
                setReceiving(value => !value)
              }
            >
              <PackagePlus size={17} />

              {receiving
                ? "Close receiving"
                : "Receive stock"}
            </button>
          )}
        </div>
      </header>

      <div className="gs-metric-grid">
        <Metric
          label="Physical stock"
          value={totals?.physicalOnHand}
        />

        <Metric
          label="Available units"
          value={totals?.availableUnits}
        />

        <Metric
          label="Reserved units"
          value={totals?.reservedUnits}
        />

        <Metric
          label="Low stock records"
          value={totals?.lowRecordedRows}
        />
      </div>

      <Loading
        loading={summary.loading}
        error={summary.error}
        retry={summary.refresh}
      />

      {totals && (
        <p className="gs-muted">
          {number(totals.activeStores)} active store(s)
          {" ┬╖ "}
          {number(totals.missingBalanceRows)} missing
          balance record(s)
        </p>
      )}

      <RecoveryNotice
        message={mutation.message}
        pending={Boolean(mutation.pending)}
        busy={mutation.busy}
        blocked={mutation.blocked}
        retry={() => void mutation.retry(received)}
        release={mutation.releaseAfterReview}
      />

      <Notice message={notice} />

      {receiving && mayReceive && (
        <ReceivingForm
          key={receivingRevision}
          api={api}
          staff={staff}
          locations={locations}
          disabled={disabled}
          submit={receipt => {
            setNotice("");

            void mutation.start(
              receipt,
              received,
            );
          }}
        />
      )}

      <section className="gs-panel">
        <div className="gs-section-heading">
          <h3>
            <Warehouse size={19} />
            Stock register
          </h3>

          <span className="gs-muted">
            All authorized stock locations
          </span>
        </div>

        <Loading
          loading={inventory.loading}
          error={inventory.error}
          retry={inventory.refresh}
        />

        {inventory.data && (
          <>
            <div className="gs-table-scroll">
              <table className="gs-table">
                <thead>
                  <tr>
                    <th>Product / SKU</th>
                    <th>Location</th>
                    <th>Physical</th>
                    <th>Reserved</th>
                    <th>Available</th>
                    <th>Stock status</th>
                  </tr>
                </thead>

                <tbody>
                  {inventory.data.items.map(item => (
                    <tr
                      key={`${item.variantId}:${item.locationId}`}
                    >
                      <td>
                        <strong>{item.name}</strong>

                        <small>
                          {[
                            item.sku,
                            item.sizeMl
                              ? `${item.sizeMl} ml`
                              : "",
                          ]
                            .filter(Boolean)
                            .join(" ┬╖ ")}
                        </small>

                        {item.barcode && (
                          <small>{item.barcode}</small>
                        )}
                      </td>

                      <td>{item.locationName}</td>

                      <td>
                        <StockQuantity
                          item={item}
                          value={item.onHand}
                        />
                      </td>

                      <td>
                        <StockQuantity
                          item={item}
                          value={item.reserved}
                        />
                      </td>

                      <td>
                        <strong>
                          <StockQuantity
                            item={item}
                            value={item.available}
                          />
                        </strong>
                      </td>

                      <td>
                        <span className="gs-state">
                          {!item.active
                            ? "Inactive product"
                            : stockLabels[stockState(item)]}
                        </span>
                      </td>
                    </tr>
                  ))}

                  {!inventory.data.items.length && (
                    <tr>
                      <td colSpan={6}>
                        No stock records on this page.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <p className="gs-muted">
              A dash indicates an unavailable or
              unverified quantity, not confirmed zero stock.
            </p>

            <Pagination
              label={`Page ${Math.floor(offset / STOCK_PAGE_SIZE) + 1}`}
              canPrevious={offset > 0}
              canNext={inventory.data.hasNext}
              previous={() =>
                setOffset(value =>
                  Math.max(0, value - STOCK_PAGE_SIZE),
                )
              }
              next={() =>
                setOffset(value =>
                  value + STOCK_PAGE_SIZE,
                )
              }
            />
          </>
        )}
      </section>

      <section className="gs-panel">
        <div className="gs-section-heading">
          <h3>
            <Boxes size={19} />
            Stock locations
          </h3>
        </div>

        <div className="gs-location-grid">
          {inventory.data?.locations.map(location => (
            <article
              key={location.id}
              className="gs-location"
            >
              <Package size={20} />

              <div>
                <strong>{location.name}</strong>

                <small>
                  {location.code}
                  {" ┬╖ "}
                  {location.type}
                  {" ┬╖ "}
                  {location.active ? "Active" : "Inactive"}
                </small>
              </div>
            </article>
          ))}
        </div>
      </section>
    </section>
  );
}
