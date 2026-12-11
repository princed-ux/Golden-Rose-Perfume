"use strict";

const {
  app,
  Menu,
  dialog,
} = require("electron");

const path = require("node:path");

const {
  readFileSync,
} = require("node:fs");

const {
  execFile,
} = require("node:child_process");

const {
  promisify,
} = require("node:util");

const executeFile = promisify(execFile);

/* Preserve the entire existing Electron application. */

require("./main.cjs");

/* =====================================================
   GOLDEN ROSE PERFUME
   CONTROLLED WINDOWS UPDATE SERVICE

   - Stable releases only.
   - No automatic application termination.
   - No update installation without operator approval.
   - No unsigned update installation.
   - No update traffic during isolated acceptance tests.
===================================================== */

const CHECK_INTERVAL =
  6 * 60 * 60 * 1000;

let updater = null;

let configuration = null;

let checkTimer = null;

let downloadedFile = null;

let downloadedVersion = null;

let availableVersion = null;

let installationScheduled = false;

let busy = false;

let status = "Update service unavailable";

function readConfiguration() {
  try {
    return JSON.parse(
      readFileSync(
        path.join(
          __dirname,
          "..",
          "dist",
          "release-config.json",
        ),
        "utf8",
      ),
    );
  } catch {
    return null;
  }
}

function validVersion(value) {
  return (
    typeof value === "string" &&
    /^\d+\.\d+\.\d+$/.test(value)
  );
}

function updatesEnabled() {
  return (
    app.isPackaged &&
    process.platform === "win32" &&
    !process.env.GOLDEN_ROSE_TEST_PROFILE &&
    configuration?.updatesEnabled === true &&
    typeof configuration.publisherName === "string" &&
    configuration.publisherName.trim().length > 0
  );
}

/*
 * Verify the actual downloaded Windows executable.
 *
 * Fail closed if PowerShell is unavailable, the file
 * is unsigned, the certificate is invalid, or the
 * publisher does not match the embedded release identity.
 */

async function verifyInstaller(filename) {
  if (
    !updatesEnabled() ||
    typeof filename !== "string" ||
    !path.isAbsolute(filename) ||
    path.extname(filename).toLowerCase() !== ".exe"
  ) {
    throw new Error(
      "Installer verification is unavailable.",
    );
  }

  const windowsDirectory =
    process.env.SystemRoot || "C:\\Windows";

  const powershell = path.join(
    windowsDirectory,
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );

  const command = [
    "$ErrorActionPreference = 'Stop'",
    "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
    "$signature = Get-AuthenticodeSignature -LiteralPath $env:GR_UPDATE_FILE",
    "[pscustomobject]@{",
    "Status = [string]$signature.Status;",
    "SignatureType = [string]$signature.SignatureType;",
    "Subject = [string]$signature.SignerCertificate.Subject",
    "} | ConvertTo-Json -Compress",
  ].join("\n");

  const { stdout } = await executeFile(
    powershell,
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      command,
    ],
    {
      windowsHide: true,

      timeout: 30000,

      maxBuffer: 65536,

      encoding: "utf8",

      env: {
        ...process.env,
        GR_UPDATE_FILE: filename,
      },
    },
  );

  const signature = JSON.parse(stdout.trim());

  if (
    signature.Status !== "Valid" ||
    signature.SignatureType !== "Authenticode" ||
    signature.Subject !== configuration.publisherName
  ) {
    throw new Error(
      "The downloaded update does not have the approved publisher signature.",
    );
  }
}

function showMessage(title, message, detail = "") {
  return dialog.showMessageBox({
    type: "info",
    title,
    message,
    detail,
    buttons: ["OK"],
    defaultId: 0,
  });
}

function updateStatus(value) {
  status = value;
  installMenu();
}

function disableScheduledInstallation() {
  installationScheduled = false;

  if (updater) {
    updater.autoInstallOnAppQuit = false;
  }
}

async function checkForUpdates(interactive = false) {
  if (!updater || busy || installationScheduled) {
    if (interactive && !updater) {
      await showMessage(
        "Golden Rose Updates",
        "Automatic installation is not enabled in this build.",
        "Production updates require an approved signing identity.",
      );
    }

    return;
  }

  if (downloadedFile) {
    if (interactive) {
      await showMessage(
        "Golden Rose Updates",
        `Version ${downloadedVersion} is ready.`,
        "Use the application menu to schedule installation.",
      );
    }

    return;
  }

  busy = true;

  updateStatus("Checking for updates...");

  try {
    const result =
      await updater.checkForUpdates();

    if (!result) {
      updateStatus(
        "Update information unavailable",
      );
    }

    if (interactive) {
      await showMessage(
        "Golden Rose Updates",
        availableVersion
          ? `Version ${availableVersion} is available.`
          : status,
        `Installed version: ${app.getVersion()}`,
      );
    }

  } catch {
    updateStatus("Update check failed");

    if (interactive) {
      await showMessage(
        "Golden Rose Updates",
        "Unable to check for updates.",
        "Your existing application remains available. Try again later.",
      );
    }

  } finally {
    busy = false;
    installMenu();
  }
}

async function downloadUpdate() {
  if (
    !updater ||
    !availableVersion ||
    downloadedFile ||
    busy
  ) {
    return;
  }

  const requestedVersion =
    availableVersion;

  const choice = await dialog.showMessageBox({
    type: "question",

    title: "Golden Rose Update",

    message:
      `Download version ${requestedVersion}?`,

    detail:
      "You may continue using Golden Rose during the download. The application will not restart automatically.",

    buttons: [
      "Download update",
      "Not now",
    ],

    defaultId: 1,
    cancelId: 1,
  });

  if (
    choice.response !== 0 ||
    busy ||
    requestedVersion !== availableVersion
  ) {
    return;
  }

  busy = true;

  updateStatus("Downloading update...");

  try {
    await updater.downloadUpdate();

  } catch {
    downloadedFile = null;
    downloadedVersion = null;

    disableScheduledInstallation();

    updateStatus("Update download failed");

    await showMessage(
      "Golden Rose Updates",
      "The update could not be downloaded or verified.",
      "The installed application has not been changed.",
    );

  } finally {
    busy = false;
    installMenu();
  }
}

async function scheduleInstallation() {
  if (
    !updater ||
    !downloadedFile ||
    !downloadedVersion ||
    busy ||
    installationScheduled
  ) {
    return;
  }

  busy = true;
  installMenu();

  try {
    await verifyInstaller(downloadedFile);

    const result =
      await dialog.showMessageBox({
        type: "warning",

        title: "Install Golden Rose Update",

        message:
          `Install version ${downloadedVersion} when Golden Rose closes?`,

        detail: [
          "Finish all sales and payment confirmations.",
          "Complete receipt printing and save inventory changes.",
          "Sign out of your employee workspace.",
          "",
          "The application will not close itself. Installation starts only when you exit normally.",
        ].join("\n"),

        buttons: [
          "Schedule installation",
          "Keep working",
        ],

        defaultId: 1,
        cancelId: 1,
        noLink: true,
      });

    if (result.response !== 0) {
      return;
    }

    await verifyInstaller(downloadedFile);

    updater.autoInstallOnAppQuit = true;

    installationScheduled = true;

    updateStatus(
      "Update scheduled for application exit",
    );

  } catch {
    disableScheduledInstallation();

    downloadedFile = null;
    downloadedVersion = null;

    updateStatus(
      "Installation verification failed",
    );

    await showMessage(
      "Golden Rose Updates",
      "The update could not be verified.",
      "Installation has been blocked.",
    );

  } finally {
    busy = false;
    installMenu();
  }
}

function cancelInstallation() {
  disableScheduledInstallation();

  updateStatus(
    downloadedVersion
      ? `Version ${downloadedVersion} downloaded`
      : "Installation cancelled",
  );
}

function installMenu() {
  if (!app.isReady()) {
    return;
  }

  const template = [
    {
      label: "Golden Rose",

      submenu: [
        {
          label:
            `Version ${app.getVersion()}`,

          enabled: false,
        },

        {
          label: status,
          enabled: false,
        },

        {
          type: "separator",
        },

        {
          label: "Check for updates",

          enabled:
            !busy &&
            !installationScheduled,

          click: () => {
            void checkForUpdates(true);
          },
        },

        {
          label: availableVersion
            ? `Download version ${availableVersion}`
            : "Download update",

          enabled: Boolean(
            updater &&
            availableVersion &&
            !downloadedFile &&
            !busy,
          ),

          click: () => {
            void downloadUpdate();
          },
        },

        {
          label: "Install update when application closes",

          enabled: Boolean(
            updater &&
            downloadedFile &&
            !busy &&
            !installationScheduled,
          ),

          click: () => {
            void scheduleInstallation();
          },
        },

        {
          label: "Cancel scheduled installation",

          enabled:
            installationScheduled,

          click:
            cancelInstallation,
        },

        {
          type: "separator",
        },

        {
          role: "quit",
          label: "Exit Golden Rose",
        },
      ],
    },

    {
      role: "editMenu",
    },

    {
      label: "View",

      submenu: [
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { role: "togglefullscreen" },
      ],
    },

    {
      role: "windowMenu",
    },
  ];

  Menu.setApplicationMenu(
    Menu.buildFromTemplate(template),
  );
}

async function initializeUpdater() {
  configuration =
    readConfiguration();

  if (
    !app.isPackaged ||
    process.env.GOLDEN_ROSE_TEST_PROFILE
  ) {
    return;
  }

  if (!updatesEnabled()) {
    updateStatus(
      "Release candidate — installation disabled",
    );

    return;
  }

  try {
    const {
      autoUpdater,
    } = require("electron-updater");

    updater = autoUpdater;

    updater.autoDownload = false;

    updater.autoInstallOnAppQuit = false;

    updater.allowPrerelease = false;

    updater.allowDowngrade = false;

    updater.disableWebInstaller = true;

    /*
     * Do not rely solely on the updater library's
     * default Windows signature error handling.
     */

    updater.verifyUpdateCodeSignature =
      async (_publishers, filename) => {
        try {
          await verifyInstaller(filename);
          return null;
        } catch {
          return "Golden Rose publisher verification failed.";
        }
      };

    updater.on(
      "checking-for-update",
      () => {
        updateStatus("Checking for updates...");
      },
    );

    updater.on(
      "update-available",
      information => {
        if (!validVersion(information.version)) {
          availableVersion = null;

          updateStatus(
            "Unsupported release version",
          );

          return;
        }

        availableVersion =
          information.version;

        updateStatus(
          `Version ${availableVersion} available`,
        );
      },
    );

    updater.on(
      "update-not-available",
      () => {
        availableVersion = null;

        updateStatus(
          "Golden Rose is up to date",
        );
      },
    );

    updater.on(
      "download-progress",
      progress => {
        const percentage = Math.max(
          0,
          Math.min(
            100,
            Math.round(
              Number(progress.percent) || 0,
            ),
          ),
        );

        updateStatus(
          `Downloading update: ${percentage}%`,
        );
      },
    );

    updater.on(
      "update-downloaded",
      information => {
        const filename =
          information.downloadedFile;

        const version =
          information.version;

        void (async () => {
          try {
            if (
              !validVersion(version) ||
              version !== availableVersion
            ) {
              throw new Error(
                "Unexpected release version.",
              );
            }

            await verifyInstaller(filename);

            downloadedFile = filename;

            downloadedVersion = version;

            updateStatus(
              `Version ${version} downloaded`,
            );

          } catch {
            downloadedFile = null;
            downloadedVersion = null;

            disableScheduledInstallation();

            updateStatus(
              "Update signature verification failed",
            );
          }
        })();
      },
    );

    updater.on(
      "error",
      () => {
        downloadedFile = null;
        downloadedVersion = null;

        disableScheduledInstallation();

        updateStatus(
          "Update service encountered an error",
        );
      },
    );

    updateStatus(
      "Checking release availability",
    );

    void checkForUpdates();

    checkTimer = setInterval(
      () => {
        void checkForUpdates();
      },
      CHECK_INTERVAL,
    );

    checkTimer.unref?.();

  } catch {
    updater = null;

    updateStatus(
      "Update service initialization failed",
    );
  }
}

app.whenReady()
  .then(initializeUpdater)
  .catch(() => {
    updater = null;

    updateStatus(
      "Update service unavailable",
    );
  });

app.on("before-quit", () => {
  if (checkTimer) {
    clearInterval(checkTimer);
    checkTimer = null;
  }
});