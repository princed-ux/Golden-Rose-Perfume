
import { defineConfig } from "@playwright/test";

/* =========================================================
   GOLDEN ROSE PERFUME
   DESKTOP AND WEB POS ACCEPTANCE CONFIGURATION

   Development acceptance:
   - Desktop renderer
   - Electron development application
   - Isolated web POS renderer

   Packaged acceptance:
   - Installed Windows executable
   - No development renderer dependency
   ========================================================= */

const RENDERER_PORT = 1420;

const RENDERER_ORIGIN =
  `http://127.0.0.1:${RENDERER_PORT}`;

const configuredPort =
  process.env.GR_BROWSER_FIXTURE_PORT;

const packagedExe =
  process.env.GR_ELECTRON_TEST_EXE?.trim();

const packagedAcceptance =
  Boolean(packagedExe);

/*
 * Keep the existing browser login fixture,
 * Electron development shell and Vite server
 * on the same authoritative development port.
 */

if (
  configuredPort &&
  Number(configuredPort) !== RENDERER_PORT
) {
  throw new Error(
    [
      "Golden Rose desktop acceptance requires port 1420.",
      "Remove GR_BROWSER_FIXTURE_PORT or set it to 1420.",
      "Close other development servers before running the tests.",
    ].join(" "),
  );
}

/* =========================================================
   ISOLATED TEST RENDERER CONFIGURATION

   The browser fixture intercepts Supabase
   requests. These values are not production
   credentials and must not be used for release
   packaging or production application builds.
   ========================================================= */

const fixtureEnvironment = {
  VITE_SUPABASE_URL:
    "https://eixbmsethgrtezhdmgsh.supabase.co",

  VITE_SUPABASE_PUBLISHABLE_KEY:
    "sb_publishable_golden_rose_isolated_fixture",

  VITE_WORKSPACE_URL:
    "https://goldenroseperfume.com.ng",
};

/* =========================================================
   ACCEPTANCE RUNNER
   ========================================================= */

export default defineConfig({
  testDir: "./tests/browser",

  /*
   * A packaged installer is tested independently
   * from development-only browser test cases.
   */

  ...(packagedAcceptance
    ? {
        testMatch: "**/electron.spec.ts",
      }
    : {}),

  fullyParallel: false,

  workers: 1,

  timeout: 60_000,

  expect: {
    timeout: 15_000,
  },

  retries: 0,

  reporter: "list",

  use: {
    baseURL: RENDERER_ORIGIN,

    browserName: "chromium",

    channel: "chrome",

    launchOptions: {
      args: ["--disable-gpu"],
    },

    viewport: {
      width: 1440,
      height: 900,
    },

    /*
     * Keep disk usage low on the development
     * machine. Individual acceptance tests
     * explicitly capture necessary evidence.
     */

    trace: "off",

    video: "off",

    screenshot: "off",
  },

  webServer: packagedAcceptance
    ? undefined
    : {
        command:
          "node node_modules/vite/bin/vite.js" +
          " --host 127.0.0.1" +
          ` --port ${RENDERER_PORT}` +
          " --strictPort",

        url: RENDERER_ORIGIN,

        /*
         * Never accidentally test an unrelated
         * development server or stale renderer.
         */

        reuseExistingServer: false,

        timeout: 90_000,

        env: fixtureEnvironment,
      },
});
