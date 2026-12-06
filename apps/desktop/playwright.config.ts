import { defineConfig } from "@playwright/test";

const rendererPort = Number(process.env.GR_BROWSER_FIXTURE_PORT ?? 1420);
if (!Number.isInteger(rendererPort) || rendererPort < 1024 || rendererPort > 65535) {
  throw new Error("GR_BROWSER_FIXTURE_PORT must be a valid local port.");
}
const rendererOrigin = "http://127.0.0.1:" + rendererPort;

export default defineConfig({
  testDir: "./tests/browser",
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  use: {
    baseURL: rendererOrigin,
    browserName: "chromium",
    channel: "chrome",
    launchOptions: { args: ["--disable-gpu"] },
    viewport: { width: 1440, height: 900 },
    trace: "off",
  },
  webServer: process.env.GR_ELECTRON_TEST_EXE ? undefined : {
    command: "node node_modules/vite/bin/vite.js --host 127.0.0.1 --strictPort --port " + rendererPort,
    url: rendererOrigin,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
