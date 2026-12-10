
import {
  test,
  expect,
  type Page,
} from "@playwright/test";

import {
  createServer,
  type ViteDevServer,
} from "vite";

import react from "@vitejs/plugin-react";

import {
  mkdtemp,
  writeFile,
  rm,
} from "node:fs/promises";

import { tmpdir } from "node:os";

import {
  join,
  resolve,
} from "node:path";

import { products } from "./fixtures";

/* =========================================================
   GOLDEN ROSE PERFUME
   WEB POS ACCEPTANCE FROM DESKTOP TEST SUITE

   The actual website register is mounted inside
   an isolated Vite testing environment.

   Production Next.js authentication and server
   actions are not modified.

   Test coverage:
   - Current website POS register
   - Product catalogue rendering
   - Large customer baskets
   - Responsive desktop layouts
   - Checkout visibility
   - Payment confirmation sequence
   - Exactly one confirmed sale
   - Mobile checkout drawer
   ========================================================= */

const repositoryRoot =
  resolve("../..");

const PROJECT_URL =
  "https://eixbmsethgrtezhdmgsh.supabase.co";

const FIXTURE_STAFF_ID =
  "00000000-0000-4000-8000-000000000001";

const FIXTURE_LOCATION_ID =
  "00000000-0000-4000-8000-000000000002";

const FIXTURE_SALE_ID =
  "00000000-0000-4000-8000-000000009999";

let server: ViteDevServer | undefined;

let fixtureRoot: string | undefined;

let address = "";

/* =========================================================
   ISOLATED FIXTURE CONTRACT
   ========================================================= */

const catalogue = {
  items: products,

  selectedLocationId:
    FIXTURE_LOCATION_ID,

  locations: [
    {
      id: FIXTURE_LOCATION_ID,

      name: "Fixture store",

      code: "TEST",

      type: "store",
    },
  ],

  hasMore: false,

  /*
   * Deliberately use the legacy cash-only
   * payment contract in these two tests.
   *
   * Non-cash availability requires separate
   * positive acceptance tests against the
   * version-two payment contract.
   */

  paymentVersion: 1,

  receivingAccount: null,
};

/* =========================================================
   TEST ENVIRONMENT SETUP
   ========================================================= */

test.beforeAll(async () => {
  fixtureRoot = await mkdtemp(
    join(
      tmpdir(),
      "golden-rose-web-pos-",
    ),
  );

  const root = fixtureRoot;

  /* ==========================================
     TEST DOCUMENT
     ========================================== */

  await writeFile(
    join(root, "index.html"),

    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta
      name="viewport"
      content="width=device-width,initial-scale=1"
    />
    <title>Golden Rose POS acceptance</title>
  </head>
  <body style="margin:0;background:#fcfaf9">
    <div id="root"></div>
    <script type="module" src="/entry.tsx"></script>
  </body>
</html>`,
  );

  /* ==========================================
     ACTUAL WEBSITE REGISTER ENTRY POINT

     The required staffId is supplied so that
     held-sale ownership and session storage
     behave according to the current contract.
     ========================================== */

  await writeFile(
    join(root, "entry.tsx"),

    `
import React from "react";

import { createRoot } from "react-dom/client";

import { PosRegister } from "@web-register";

import "@web-styles";

const initial = ${JSON.stringify(catalogue)};

const staffId = ${JSON.stringify(FIXTURE_STAFF_ID)};

createRoot(
  document.getElementById("root")
).render(
  <PosRegister
    initial={initial}
    loadError={null}
    role="cashier"
    staffId={staffId}
  />
);
`,
  );

  /* ==========================================
     ISOLATED NEXT.JS IMAGE ADAPTER

     The website uses next/image. The isolated
     test renderer uses a normal browser image
     without requiring the Next.js image server.
     ========================================== */

  await writeFile(
    join(root, "image.tsx"),

    `
import React from "react";

export default function Image({
  src,
  alt,
  width,
  height,
  className,
  style,
  fill,
  priority,
  unoptimized,
  quality,
  sizes,
  loader,
  placeholder,
  blurDataURL,
  onLoadingComplete,
  ...props
}) {
  const source =
    typeof src === "string"
      ? src
      : src?.src;

  const imageStyle = fill
    ? {
        position: "absolute",
        width: "100%",
        height: "100%",
        inset: 0,
        ...style
      }
    : style;

  return (
    <img
      {...props}
      src={source}
      alt={alt || ""}
      width={fill ? undefined : width}
      height={fill ? undefined : height}
      className={className}
      style={imageStyle}
    />
  );
}
`,
  );

  /* ==========================================
     ISOLATED NEXT.JS LINK ADAPTER
     ========================================== */

  await writeFile(
    join(root, "link.tsx"),

    `
import React from "react";

export default function Link({
  prefetch,
  replace,
  scroll,
  shallow,
  locale,
  ...props
}) {
  return <a {...props} />;
}
`,
  );

  /* ==========================================
     ISOLATED NEXT.JS NAVIGATION ADAPTER

     The real ActionButton / ActionScope
     implementation imports next/navigation.

     Keep those components intact and provide
     only the framework adapter required by
     this isolated test environment.
     ========================================== */

  await writeFile(
    join(root, "navigation.ts"),

    `
const router = {
  push(href) {
    window.history.pushState(null, "", href);
  },

  replace(href) {
    window.history.replaceState(null, "", href);
  },

  refresh() {},

  prefetch() {
    return Promise.resolve();
  },

  back() {
    window.history.back();
  },

  forward() {
    window.history.forward();
  }
};

export function useRouter() {
  return router;
}

export function usePathname() {
  return window.location.pathname;
}

export function useSearchParams() {
  return new URLSearchParams(
    window.location.search
  );
}

export function unstable_rethrow() {
  /*
   * The isolated fixture does not execute
   * Next.js server redirects or framework
   * control-flow exceptions.
   */
}
`,
  );

  /* ==========================================
     ISOLATED POS SERVER ACTIONS

     The production action module is replaced
     only within this test server.

     No real sale, stock movement, invoice or
     payment is created by these tests.
     ========================================== */

  await writeFile(
    join(root, "actions.ts"),

    `
const catalogue =
  ${JSON.stringify(catalogue)};

const staffId =
  ${JSON.stringify(FIXTURE_STAFF_ID)};

const saleId =
  ${JSON.stringify(FIXTURE_SALE_ID)};

const confirmedRequests = new Map();

export async function loadPosCatalogue(
  search = "",
  locationId = null,
  offset = 0
) {
  const query =
    String(search).trim().toLowerCase();

  const items =
    catalogue.items.filter(product => {
      if (!query) return true;

      return [
        product.name,
        product.brand,
        product.sku,
        product.barcode
      ].some(value =>
        String(value || "")
          .toLowerCase()
          .includes(query)
      );
    });

  return {
    ...catalogue,

    selectedLocationId:
      locationId ||
      catalogue.selectedLocationId,

    items: items.slice(offset)
  };
}

export async function completeCashSale(request) {
  if (
    !request ||
    typeof request.idempotencyKey !== "string" ||
    !request.idempotencyKey.trim()
  ) {
    throw new Error(
      "Invalid fixture transaction reference."
    );
  }

  window.__webCheckoutRequests ??= [];

  window.__webCheckoutRequests.push(
    structuredClone(request)
  );

  const fingerprint =
    JSON.stringify(request);

  const existing =
    confirmedRequests.get(
      request.idempotencyKey
    );

  if (existing) {
    if (
      existing.fingerprint !== fingerprint
    ) {
      throw new Error(
        "Fixture transaction reference conflict."
      );
    }

    return structuredClone(
      existing.receipt
    );
  }

  if (
    request.method !== "cash" ||
    request.locationId !==
      catalogue.selectedLocationId
  ) {
    throw new Error(
      "Unsupported fixture payment or location."
    );
  }

  if (
    !Array.isArray(request.items) ||
    !request.items.length ||
    request.items.length > 40
  ) {
    throw new Error(
      "Invalid fixture basket."
    );
  }

  const seen = new Set();

  const items =
    request.items.map(line => {
      const product =
        catalogue.items.find(
          item =>
            item.id === line.variantId
        );

      if (
        !product ||
        seen.has(line.variantId) ||
        !Number.isSafeInteger(
          line.quantity
        ) ||
        line.quantity < 1 ||
        line.quantity >
          product.available ||
        line.expectedPriceMinor !==
          product.priceMinor
      ) {
        throw new Error(
          "Fixture product, stock or price validation failed."
        );
      }

      seen.add(line.variantId);

      return {
        variantId: product.id,

        name: product.name,

        sku: product.sku,

        sizeMl: product.sizeMl,

        quantity: line.quantity,

        unitPriceMinor:
          product.priceMinor,

        lineTotalMinor:
          line.quantity *
          product.priceMinor
      };
    });

  const subtotalMinor =
    items.reduce(
      (sum, line) =>
        sum + line.lineTotalMinor,

      0
    );

  const discountMinor =
    request.discountMinor ?? 0;

  if (
    !Number.isSafeInteger(
      discountMinor
    ) ||
    discountMinor < 0 ||
    discountMinor >= subtotalMinor
  ) {
    throw new Error(
      "Invalid fixture discount."
    );
  }

  const totalMinor =
    subtotalMinor - discountMinor;

  const tenderedMinor =
    request.tenderedMinor;

  if (
    !Number.isSafeInteger(
      tenderedMinor
    ) ||
    tenderedMinor < totalMinor
  ) {
    throw new Error(
      "Insufficient fixture cash payment."
    );
  }

  const receipt = {
    saleId,

    saleNumber: 1,

    createdAt:
      new Date().toISOString(),

    locationId:
      request.locationId,

    locationName:
      "Fixture store",

    cashierId:
      staffId,

    currency:
      "NGN",

    method:
      "cash",

    customerName:
      request.customerName || null,

    ...(request.payments
      ? {
          payments:
            request.payments
        }
      : {}),

    ...(typeof request.manualConfirmed === "boolean"
      ? {
          manualConfirmed:
            request.manualConfirmed
        }
      : {}),

    items,

    subtotalMinor,

    discountMinor,

    taxMinor: 0,

    totalMinor,

    tenderedMinor,

    changeMinor:
      tenderedMinor -
      totalMinor
  };

  confirmedRequests.set(
    request.idempotencyKey,

    {
      fingerprint,
      receipt
    }
  );

  return structuredClone(
    receipt
  );
}
`,
  );

  /* ==========================================
     VITE TEST RENDERER

     IMPORTANT:
     configFile:false disables inheritance of
     the regular desktop Vite configuration.

     Explicit aliases are therefore necessary
     for every shared website import.
     ========================================== */

  server = await createServer({
    configFile: false,

    root,

    publicDir:
      resolve(
        repositoryRoot,
        "public",
      ),

    plugins: [
      react(),
    ],

    define: {
      "process.env.NEXT_PUBLIC_SUPABASE_URL":
        JSON.stringify(PROJECT_URL),
    },

    resolve: {
      alias: [
        {
          find: "@web-register",

          replacement: resolve(
            repositoryRoot,
            "app/workspace/pos/register.tsx",
          ),
        },

        {
          find: "@web-styles",

          replacement: resolve(
            repositoryRoot,
            "app/workspace/pos/pos.css",
          ),
        },

        {
          find: "@",

          replacement:
            repositoryRoot,
        },

        {
          find: "next/image",

          replacement:
            join(root, "image.tsx"),
        },

        {
          find: "next/link",

          replacement:
            join(root, "link.tsx"),
        },

        {
          find: "next/navigation",

          replacement:
            join(root, "navigation.ts"),
        },

        {
          find: /^\.\/actions$/,

          replacement:
            join(root, "actions.ts"),
        },

        {
          find: "react-dom",

          replacement:
            resolve(
              "node_modules/react-dom",
            ),
        },

        {
          find: "react",

          replacement:
            resolve(
              "node_modules/react",
            ),
        },

        {
          find: "lucide-react",

          replacement:
            resolve(
              "node_modules/lucide-react",
            ),
        },
      ],

      dedupe: [
        "react",
        "react-dom",
      ],
    },

    server: {
      host: "127.0.0.1",

      port: 0,

      fs: {
        allow: [
          root,
          repositoryRoot,
        ],
      },
    },
  });

  await server.listen();

  const origin =
    server.resolvedUrls?.local?.[0];

  if (!origin) {
    throw new Error(
      "The isolated web POS renderer did not start.",
    );
  }

  address = origin;
});

/* =========================================================
   FIXTURE NETWORK ISOLATION
   ========================================================= */

test.beforeEach(async ({ page }) => {
  /*
   * Apply this protection to every test,
   * including the mobile viewport test.
   */

  await page.route(
    `${PROJECT_URL}/**`,

    route => route.abort(),
  );
});

/* =========================================================
   TEST ENVIRONMENT CLEANUP
   ========================================================= */

test.afterAll(async () => {
  try {
    await server?.close();

  } finally {
    if (fixtureRoot) {
      try {
        await rm(fixtureRoot, {
          recursive: true,

          force: true,

          maxRetries: 3,

          retryDelay: 250,
        });

      } catch (error) {
        console.warn(
          "Temporary web POS fixture cleanup failed:",
          error,
        );
      }
    }
  }
});

/* =========================================================
   CURRENT REGISTER SELECTORS
   ========================================================= */

function addProduct(
  page: Page,
  name: string,
) {
  return page.getByRole(
    "button",

    {
      name:
        `Add ${name} to sale`,

      exact: true,
    },
  );
}

function checkoutButton(
  page: Page,
) {
  /*
   * The checkout button includes its current
   * payable amount in its accessible name.
   */

  return page.getByRole(
    "button",

    {
      name: /^Checkout\b/,
    },
  );
}

async function checkoutRequests(
  page: Page,
) {
  return page.evaluate(() => {
    const fixtureWindow =
      window as unknown as {
        __webCheckoutRequests?: {
          method: string;

          items: unknown[];

          tenderedMinor?: number;
        }[];
      };

    return (
      fixtureWindow
        .__webCheckoutRequests ?? []
    );
  });
}

/* =========================================================
   TEST 1 — DESKTOP WEB REGISTER

   Preserve checkout accessibility for a
   21-line customer basket.

   Verify the actual current payment modal
   sequence and exactly one confirmed sale.
   ========================================================= */

test(
  "web register keeps checkout visible for 21 lines and uses the new modal sequence",

  async ({ page }, info) => {
    await page.goto(address);

    await expect(
      page.locator(
        ".pos-product-table",
      ),
    ).toBeVisible();

    for (
      const product
      of products.slice(0, 21)
    ) {
      await addProduct(
        page,
        product.name,
      ).click();
    }

    const checkout =
      checkoutButton(page);

    await expect(
      checkout,
    ).toBeEnabled();

    await expect(
      checkout,
    ).toBeInViewport();

    /* ======================================
       RESPONSIVE DESKTOP VIEWPORTS
       ====================================== */

    for (
      const [width, height]
      of [
        [1440, 900],
        [1024, 768],
      ]
    ) {
      await page.setViewportSize({
        width,
        height,
      });

      await expect(
        checkout,
      ).toBeInViewport();

      expect(
        await page.evaluate(
          () =>
            document.documentElement
              .scrollHeight <=
            innerHeight,
        ),
      ).toBe(true);

      expect(
        await page.evaluate(
          () =>
            document.documentElement
              .scrollWidth <=
            innerWidth,
        ),
      ).toBe(true);

      await page.screenshot({
        path: info.outputPath(
          `web-register-${width}.png`,
        ),
      });
    }

    /* ======================================
       CONFIRM SALE
       ====================================== */

    await checkout.click();

    await expect(
      page.getByRole("heading", {
        name: "Confirm sale",

        exact: true,
      }),
    ).toBeVisible();

    /*
     * This fixture represents a store that
     * has not enabled the newer non-cash
     * payment contract.
     */

    await expect(
      page.getByRole("button", {
        name: "Bank payment",

        exact: true,
      }),
    ).toBeDisabled();

    await expect(
      page.getByRole("button", {
        name: /^POS terminal/,
      }),
    ).toBeDisabled();

    await expect(
      page.getByRole("button", {
        name: "Split payment",

        exact: true,
      }),
    ).toBeDisabled();

    /*
     * Keyboard shortcuts must not complete
     * a sale before a payment is selected.
     */

    await page.keyboard.press(
      "Control+Enter",
    );

    expect(
      await checkoutRequests(page),
    ).toHaveLength(0);

    /* ======================================
       CASH PAYMENT DETAILS
       ====================================== */

    await page
      .getByRole("button", {
        name: "Cash payment",

        exact: true,
      })
      .click();

    await expect(
      page.getByRole("heading", {
        name: "Cash payment",

        exact: true,
      }),
    ).toBeVisible();

    const cash =
      page.getByLabel(
        "Cash received (₦)",
      );

    await cash.fill("1000");

    const confirmPayment =
      page.getByRole("button", {
        name: "Confirm cash payment",

        exact: true,
      });

    /*
     * Insufficient cash must not enable
     * transaction confirmation.
     */

    await expect(
      confirmPayment,
    ).toBeDisabled();

    expect(
      await checkoutRequests(page),
    ).toHaveLength(0);

    await page
      .getByRole("button", {
        name: "Exact",

        exact: true,
      })
      .click();

    await expect(
      confirmPayment,
    ).toBeEnabled();

    await page.screenshot({
      path: info.outputPath(
        "web-payment-details.png",
      ),
    });

    /* ======================================
       COMPLETE EXACTLY ONE SALE
       ====================================== */

    await confirmPayment.click();

    await expect(
      page.locator(
        ".pos-receipt-paper",
      ),
    ).toBeVisible();

    const requests =
      await checkoutRequests(page);

    expect(requests).toHaveLength(1);

    expect(
      requests[0].method,
    ).toBe("cash");

    expect(
      requests[0].items,
    ).toHaveLength(21);

    expect(
      requests[0].tenderedMinor,
    ).toBe(
      products
        .slice(0, 21)
        .reduce(
          (total, product) =>
            total +
            product.priceMinor,

          0,
        ),
    );

    await page.screenshot({
      path: info.outputPath(
        "web-receipt.png",
      ),
    });
  },
);

/* =========================================================
   TEST 2 — RESPONSIVE MOBILE WEB POS

   The mobile cashier must be able to add a
   product, open the current sale drawer and
   access the confirmation modal without
   horizontal document overflow.
   ========================================================= */

test(
  "web mobile drawer and confirm-sale dialog fit a 390px screen",

  async ({ page }, info) => {
    await page.setViewportSize({
      width: 390,

      height: 844,
    });

    await page.goto(address);

    await expect(
      page.locator(
        ".pos-product-table",
      ),
    ).toBeVisible();

    await addProduct(
      page,
      products[0].name,
    ).click();

    const currentSale =
      page.getByRole(
        "button",

        {
          name: /^View current sale/,
        },
      );

    await expect(
      currentSale,
    ).toBeVisible();

    await currentSale.click();

    const checkout =
      checkoutButton(page);

    await expect(
      checkout,
    ).toBeVisible();

    await expect(
      checkout,
    ).toBeEnabled();

    await checkout.click();

    await expect(
      page.getByRole("heading", {
        name: "Confirm sale",

        exact: true,
      }),
    ).toBeVisible();

    expect(
      await page.evaluate(
        () =>
          document.documentElement
            .scrollWidth <=
          innerWidth,
      ),
    ).toBe(true);

    /*
     * Merely opening checkout must not
     * create a sale.
     */

    expect(
      await checkoutRequests(page),
    ).toHaveLength(0);

    await page.screenshot({
      path: info.outputPath(
        "web-mobile-390.png",
      ),
    });
  },
);
