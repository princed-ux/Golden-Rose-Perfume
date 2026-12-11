import {
  spawnSync,
} from "node:child_process";

import {
  existsSync,
  writeFileSync,
} from "node:fs";

import {
  resolve,
} from "node:path";

import {
  fileURLToPath,
} from "node:url";

import {
  loadEnv,
} from "vite";

/* =====================================================
   GOLDEN ROSE — WINDOWS RELEASE PACKAGING

   Supports local and GitHub-hosted Windows builds.

   Unsigned builds are release candidates.
   Signed builds can enable remote updates.

   Packaging never publishes a release automatically.
===================================================== */

const directory = fileURLToPath(
  new URL("../", import.meta.url),
);

const env = loadEnv(
  "production",
  directory,
  "VITE_",
);

const workspace = URL.parse(
  env.VITE_WORKSPACE_URL ?? "",
);

const project =
  "https://eixbmsethgrtezhdmgsh.supabase.co";

const approvedWorkspace =
  "https://goldenroseperfume.com.ng";

if (
  workspace?.protocol !== "https:" ||
  workspace.origin !== approvedWorkspace ||
  workspace.username ||
  workspace.password ||
  workspace.pathname !== "/" ||
  workspace.search ||
  workspace.hash
) {
  throw new Error(
    "Set VITE_WORKSPACE_URL to the approved Golden Rose production HTTPS origin.",
  );
}

if (
  env.VITE_SUPABASE_URL !== project ||
  !env.VITE_SUPABASE_PUBLISHABLE_KEY?.startsWith(
    "sb_publishable_",
  )
) {
  throw new Error(
    "Set the Golden Rose production project URL and publishable API key before packaging.",
  );
}

/*
 * The publisher identity is the full certificate
 * subject, not an arbitrary application display name.
 */

const publisherName =
  process.env.GR_WINDOWS_PUBLISHER_NAME?.trim() || "";

const updatesEnabled =
  Boolean(publisherName);

if (
  publisherName.length > 1000 ||
  /[\r\n\0]/.test(publisherName)
) {
  throw new Error(
    "Invalid Windows publisher identity.",
  );
}

const childEnv = {
  ...process.env,

  VITE_SUPABASE_URL:
    project,

  VITE_SUPABASE_PUBLISHABLE_KEY:
    env.VITE_SUPABASE_PUBLISHABLE_KEY,

  VITE_WORKSPACE_URL:
    workspace.origin,
};

function run(script, args) {
  const result = spawnSync(
    process.execPath,
    [script, ...args],
    {
      cwd: directory,
      env: childEnv,
      stdio: "inherit",
    },
  );

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    process.exit(
      result.status ?? 1,
    );
  }
}

if (!process.env.npm_execpath) {
  throw new Error(
    "Run this script through npm run build:windows.",
  );
}

run(
  process.env.npm_execpath,
  ["run", "build"],
);

/*
 * Include only public application configuration.
 *
 * Never package a certificate password, private key,
 * service-role credential or GitHub access token.
 */

writeFileSync(
  new URL(
    "../dist/release-config.json",
    import.meta.url,
  ),

  JSON.stringify({
    workspaceOrigin:
      workspace.origin,

    updatesEnabled,

    publisherName:
      updatesEnabled
        ? publisherName
        : null,

    releaseChannel:
      "stable",
  }),
);

const packageArgs = [
  "--win",
  "nsis",
  "--x64",

  "--publish",
  "never",
];

/*
 * Require successful code signing before building
 * an update-enabled production package.
 */

if (updatesEnabled) {
  packageArgs.push(
    "--config.forceCodeSigning=true",

    "--config.win.publisherName=" +
      publisherName,
  );
}

const installedElectron = fileURLToPath(
  new URL(
    "../node_modules/electron/dist/",
    import.meta.url,
  ),
);

if (
  process.platform === "win32" &&
  process.arch === "x64" &&
  existsSync(
    resolve(
      installedElectron,
      "electron.exe",
    ),
  )
) {
  /*
   * Reuse the existing Electron distribution.
   * Avoid extracting another temporary Electron ZIP.
   */

  packageArgs.push(
    "--config.electronDist=" +
      installedElectron,
  );
}

if (
  process.env.GR_WINDOWS_RELEASE_DIR
) {
  packageArgs.push(
    "--config.directories.output=" +
      resolve(
        process.env.GR_WINDOWS_RELEASE_DIR,
      ),
  );
}

console.log(
  updatesEnabled
    ? "Building signed update-enabled Windows package."
    : "Building Windows release candidate. Automatic installation is disabled.",
);

run(
  fileURLToPath(
    new URL(
      "../node_modules/electron-builder/cli.js",
      import.meta.url,
    ),
  ),

  packageArgs,
);

console.log(
  "Golden Rose Windows packaging completed.",
);