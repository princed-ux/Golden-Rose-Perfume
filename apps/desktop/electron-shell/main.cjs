const {
  app,
  BrowserWindow,
  screen,
  ipcMain,
  shell,
  net,
  protocol,
  session,
} = require("electron");

const path = require("node:path");
const { readFileSync } = require("node:fs");
const { pathToFileURL } = require("node:url");

const PROJECT_ORIGIN = "https://eixbmsethgrtezhdmgsh.supabase.co";
const DISPLAY_PARTITION = "golden-rose-customer-screen";
const DIST = path.join(__dirname, "..", "dist");
const APP_SCHEME = "golden-rose";
const APP_URL = app.isPackaged ? APP_SCHEME + "://desktop/" : "http://127.0.0.1:1420/";
const appLocation = new URL(APP_URL);
const workspaceOrigin = app.isPackaged
  ? new URL(JSON.parse(readFileSync(path.join(DIST, "release-config.json"), "utf8")).workspaceOrigin).origin
  : null;

if (app.isPackaged) {
  protocol.registerSchemesAsPrivileged([
    { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  ]);
}

function isAppUrl(url) {
  return url.protocol === appLocation.protocol && url.host === appLocation.host && !url.username && !url.password;
}

function openWorkspaceLink(value) {
  try {
    const target = new URL(value);
    const allowedOrigin = app.isPackaged
      ? target.origin === workspaceOrigin
      : target.protocol === "https:" || target.origin === "http://localhost:3000";
    if (allowedOrigin && !target.username && !target.password &&
      (target.pathname === "/workspace" || target.pathname.startsWith("/workspace/"))) {
      void shell.openExternal(target.href).catch(console.error);
    }
  } catch {
    // Invalid URLs have no navigation privileges.
  }
}

function configureSession(targetSession, customerDisplay = false) {
  targetSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  targetSession.setPermissionCheckHandler(() => false);
  if (!app.isPackaged) return;

  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: " + PROJECT_ORIGIN,
    "connect-src 'self'" + (customerDisplay ? "" : " " + PROJECT_ORIGIN + " " + PROJECT_ORIGIN.replace("https:", "wss:") + " " + workspaceOrigin),
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
  targetSession.protocol.handle(APP_SCHEME, async request => {
    try {
      const url = new URL(request.url);
      const resource = decodeURIComponent(url.pathname);
      if (!isAppUrl(url) || !["GET", "HEAD"].includes(request.method) ||
        resource.includes("\\") || resource.includes("\0")) {
        return new Response(null, { status: 403 });
      }
      const file = path.resolve(DIST, "." + (resource === "/" ? "/index.html" : resource));
      const relative = path.relative(DIST, file);
      if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
        return new Response(null, { status: 403 });
      }
      const asset = await net.fetch(pathToFileURL(file).href);
      const headers = new Headers(asset.headers);
      headers.set("Content-Security-Policy", csp);
      headers.set("X-Content-Type-Options", "nosniff");
      return new Response(request.method === "HEAD" ? null : asset.body, { status: asset.status, headers });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}

const PRELOAD = path.join(
  __dirname,
  "preload.cjs",
);

let cashierWindow = null;
let customerWindow = null;
let customerMonitorId = null;
let quitting = false;

const testProfile =
  process.env.GOLDEN_ROSE_TEST_PROFILE;

if (testProfile) {
  app.setPath("userData", testProfile);
}

/* ==========================================
   CUSTOMER-SAFE TRANSACTION DATA
   ========================================== */

function emptySale() {
  return {
    status: "idle",
    items: [],
    subtotalMinor: 0,
    discountMinor: 0,
    totalMinor: 0,
  };
}

let currentSale = emptySale();

function validMoney(value) {
  return (
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function sanitizeSale(value) {
  if (
    !value ||
    typeof value !== "object" ||
    ![
      "idle",
      "shopping",
      "confirming",
      "complete",
    ].includes(value.status) ||
    !Array.isArray(value.items) ||
    value.items.length > 40 ||
    !validMoney(value.subtotalMinor) ||
    !validMoney(value.discountMinor) ||
    !validMoney(value.totalMinor) ||
    value.discountMinor > value.subtotalMinor
  ) {
    return null;
  }

  const items = [];

  for (const item of value.items) {
    if (
      !item ||
      typeof item.name !== "string" ||
      item.name.length > 300 ||
      !Number.isSafeInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > 100 ||
      !validMoney(item.priceMinor)
    ) {
      return null;
    }

    items.push({
      name: item.name,
      quantity: item.quantity,
      priceMinor: item.priceMinor,
    });
  }

  if (value.status === "idle") {
    return emptySale();
  }

  return {
    status: value.status,
    items,
    subtotalMinor: value.subtotalMinor,
    discountMinor: value.discountMinor,
    totalMinor: value.totalMinor,
  };
}

function sendCustomerSale() {
  if (
    customerWindow &&
    !customerWindow.isDestroyed()
  ) {
    customerWindow.webContents.send(
      "golden-rose:customer-sale",
      currentSale,
    );
  }
}

function resetCustomerSale() {
  currentSale = emptySale();
  sendCustomerSale();
}

/* ==========================================
   MONITOR DETECTION
   ========================================== */

function getCustomerMonitor() {
  const displays = screen.getAllDisplays();

  if (displays.length < 2) {
    return null;
  }

  const cashierMonitor =
    cashierWindow &&
    !cashierWindow.isDestroyed()
      ? screen.getDisplayMatching(
          cashierWindow.getBounds(),
        )
      : screen.getPrimaryDisplay();

  return (
    displays.find(
      display =>
        display.id === customerMonitorId &&
        display.id !== cashierMonitor.id,
    ) ||
    displays.find(
      display =>
        display.id !== cashierMonitor.id,
    ) ||
    null
  );
}

/* ==========================================
   CUSTOMER WINDOW
   ========================================== */

function closeCustomerWindow() {
  const window = customerWindow;

  customerWindow = null;
  customerMonitorId = null;

  if (window && !window.isDestroyed()) {
    window.destroy();
  }
}

async function openCustomerWindow(
  allowPreview = false,
) {
  const monitor = getCustomerMonitor();

  if (!monitor && !allowPreview) {
    return false;
  }

  if (
    customerWindow &&
    !customerWindow.isDestroyed()
  ) {
    if (monitor) {
      customerMonitorId = monitor.id;

      customerWindow.setBounds(
        monitor.bounds,
      );

      customerWindow.setFullScreen(true);
    }

    customerWindow.showInactive();
    sendCustomerSale();

    return true;
  }

  const bounds = monitor
    ? monitor.bounds
    : {
        width: 1000,
        height: 700,
      };

  const window = new BrowserWindow({
    ...bounds,

    title: "Golden Rose — Customer Screen",

    show: false,
    frame: !monitor,
    fullscreen: false,
    autoHideMenuBar: true,

    alwaysOnTop: Boolean(monitor),
    focusable: !monitor,
    skipTaskbar: Boolean(monitor),

    backgroundColor: "#F7F4EF",

    webPreferences: {
      preload: PRELOAD,

      additionalArguments: [
        "--golden-rose-customer-display",
      ],

      partition: DISPLAY_PARTITION,

      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,

      backgroundThrottling: false,
    },
  });

  customerWindow = window;

  customerMonitorId =
    monitor?.id ?? null;

  window.removeMenu();

  window.webContents.setWindowOpenHandler(
    () => ({ action: "deny" }),
  );

  const customerURL = new URL(APP_URL);

  customerURL.searchParams.set(
    "customer-display",
    "native",
  );

  window.webContents.on(
    "will-navigate",
    (event, url) => {
      if (url !== customerURL.href) {
        event.preventDefault();
      }
    },
  );

  window.on("closed", () => {
    if (customerWindow === window) {
      customerWindow = null;
      customerMonitorId = null;
    }
  });

  window.once("ready-to-show", () => {
    if (window.isDestroyed()) return;

    if (monitor) {
      window.setBounds(monitor.bounds);
      window.setFullScreen(true);
    }

    window.showInactive();
    sendCustomerSale();
  });

  try {
    await window.loadURL(customerURL.href);

    return true;

  } catch (error) {
    if (customerWindow === window) {
      closeCustomerWindow();
    }

    throw error;
  }
}

/* ==========================================
   AUTOMATIC SCREEN CONNECTION
   ========================================== */

async function synchronizeMonitors() {
  if (quitting) return;

  const monitor = getCustomerMonitor();

  if (!monitor) {
    if (customerMonitorId !== null) {
      closeCustomerWindow();
    }

    return;
  }

  if (
    customerWindow &&
    !customerWindow.isDestroyed() &&
    customerMonitorId === monitor.id
  ) {
    customerWindow.setBounds(
      monitor.bounds,
    );

    return;
  }

  closeCustomerWindow();

  await openCustomerWindow();
}

/* ==========================================
   IPC SECURITY
   ========================================== */

function trustedCashier(event) {
  return (
    cashierWindow &&
    !cashierWindow.isDestroyed() &&
    event.sender === cashierWindow.webContents &&
    event.senderFrame ===
      cashierWindow.webContents.mainFrame
  );
}

function trustedCustomer(event) {
  return (
    customerWindow &&
    !customerWindow.isDestroyed() &&
    event.sender === customerWindow.webContents &&
    event.senderFrame ===
      customerWindow.webContents.mainFrame
  );
}

ipcMain.handle(
  "golden-rose:open-display",
  async event => {
    if (!trustedCashier(event)) {
      throw new Error("Unauthorized display request.");
    }

    const opened = await openCustomerWindow(
      Boolean(testProfile),
    );

    if (!opened) {
      throw new Error(
        "No independent customer screen detected. Connect the rear POS screen and enable Extend displays in Windows.",
      );
    }
  },
);

ipcMain.on(
  "golden-rose:publish-sale",
  (event, value) => {
    if (!trustedCashier(event)) return;

    const sale = sanitizeSale(value);

    if (!sale) {
      resetCustomerSale();
      return;
    }

    currentSale = sale;

    sendCustomerSale();
  },
);

ipcMain.on(
  "golden-rose:display-ready",
  event => {
    if (!trustedCustomer(event)) return;

    sendCustomerSale();
  },
);

/* ==========================================
   MAIN CASHIER APPLICATION
   ========================================== */

async function createWindow() {
  const window = new BrowserWindow({
    title: "Golden Rose Perfume",

    width: 1440,
    height: 900,

    minWidth: 960,
    minHeight: 650,

    autoHideMenuBar: true,

    backgroundColor: "#F7F4EF",

    webPreferences: {
      preload: PRELOAD,

      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,

      backgroundThrottling: false,
    },
  });

  cashierWindow = window;

  window.webContents.setWindowOpenHandler(
    ({ url }) => {
      openWorkspaceLink(url);

      return { action: "deny" };
    },
  );

  window.webContents.on(
    "will-navigate",
    (event, url) => {
      try {
        const target = new URL(url);

        if (
          isAppUrl(target) &&
          target.pathname === "/" &&
          !target.searchParams.has(
            "customer-display",
          )
        ) {
          return;
        }

        event.preventDefault();

        openWorkspaceLink(target.href);

      } catch {
        event.preventDefault();
      }
    },
  );

  window.webContents.on(
    "render-process-gone",
    () => resetCustomerSale(),
  );

  window.webContents.on(
    "did-start-navigation",
    (
      _event,
      _url,
      isInPlace,
      isMainFrame,
    ) => {
      if (isMainFrame && !isInPlace) {
        resetCustomerSale();
      }
    },
  );

  window.on("closed", () => {
    cashierWindow = null;
    resetCustomerSale();
    closeCustomerWindow();
  });

  window.on("moved", () => {
    void synchronizeMonitors().catch(
      console.error,
    );
  });

  await window.loadURL(APP_URL);

  await synchronizeMonitors();
}

/* ==========================================
   APPLICATION LIFECYCLE
   ========================================== */

app.whenReady().then(async () => {
  configureSession(session.defaultSession);
  configureSession(session.fromPartition(DISPLAY_PARTITION), true);
  await createWindow();

  for (const event of [
    "display-added",
    "display-removed",
    "display-metrics-changed",
  ]) {
    screen.on(event, () => {
      void synchronizeMonitors().catch(
        console.error,
      );
    });
  }
}).catch(console.error);

app.on("before-quit", () => {
  quitting = true;
  closeCustomerWindow();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (!cashierWindow) {
    void createWindow().catch(console.error);
  }
});
