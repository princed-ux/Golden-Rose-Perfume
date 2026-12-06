import { test, expect, _electron } from "@playwright/test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { backend, login, products } from "./fixtures";

test("Electron authenticates the fixture cashier, scans, prints and isolates the customer display", async ({}, info) => {
  test.setTimeout(90_000);
  const packagedExe = process.env.GR_ELECTRON_TEST_EXE;
  const profile = await mkdtemp(
    join(tmpdir(), "golden-rose-desktop-acceptance-"),
  );
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined && name !== "ELECTRON_RUN_AS_NODE")
      env[name] = value;
  }
  env.GOLDEN_ROSE_TEST_PROFILE = profile;
  const application = await _electron.launch({
    executablePath: packagedExe || resolve("node_modules/electron/dist/electron.exe"),
    args: packagedExe ? ["--disable-gpu"] : ["--disable-gpu", "electron-shell"],
    env,
    timeout: 35_000,
  });
  try {
    const cashier = await application.firstWindow();
    const requests = await backend(cashier);
    if (packagedExe) {
      expect(cashier.url()).toBe("golden-rose://desktop/");
      expect(await cashier.evaluate(() => isSecureContext && !("require" in window))).toBe(true);
    }
    await expect.poll(() => cashier.locator(".login-brand img").evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await login(cashier);
    const search = cashier.getByRole("textbox", { name: "Search products or scan barcode" });
    await search.fill(products[0].barcode);
    await search.press("Enter");
    await expect(cashier.getByLabel("Quantity for " + products[0].name)).toHaveValue("1");
    await cashier
      .getByRole("button", { name: "Customer display", exact: true })
      .click();
    const customer = async (expression: string) =>
      application.evaluate(async ({ BrowserWindow }, expression) => {
        const window = BrowserWindow.getAllWindows().find((item) =>
          item.webContents.getURL().includes("customer-display"),
        );
        return window ? window.webContents.executeJavaScript(expression) : null;
      }, expression);
    await expect
      .poll(() =>
        customer("document.querySelector('.customer-total')?.textContent"),
      )
      .toBe("₦12,500");
    expect(
      await customer("localStorage.getItem('golden-rose-desktop-auth')"),
    ).toBeNull();
    expect(await customer("typeof window.goldenRoseDisplay?.open")).toBe(
      "undefined",
    );
    expect(await customer("document.querySelectorAll('button').length")).toBe(
      0,
    );
    expect(await customer("document.body.textContent")).not.toContain(
      "fixture@example.test",
    );
    // Electron's compositor capture also works for hidden, isolated test windows.
    const cashierPng = await application.evaluate(async ({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows().find(
        (item) => !item.webContents.getURL().includes("customer-display"),
      )!;
      return (await window.capturePage()).toPNG().toString("base64");
    });
    await writeFile(
      info.outputPath("native-cashier.png"),
      Buffer.from(cashierPng, "base64"),
    );
    const png = await application.evaluate(async ({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows().find((item) =>
        item.webContents.getURL().includes("customer-display"),
      )!;
      return (await window.capturePage()).toPNG().toString("base64");
    });
    await writeFile(
      info.outputPath("native-customer-display.png"),
      Buffer.from(png, "base64"),
    );
    await cashier
      .getByRole("button", { name: "Add " + products[0].name, exact: true })
      .click();
    await expect
      .poll(() =>
        customer("document.querySelector('.customer-total')?.textContent"),
      )
      .toBe("₦25,000");
    await cashier.getByRole("button", { name: /^Checkout/ }).click();
    await cashier.getByRole("button", { name: "Cash payment", exact: true }).click();
    await cashier.getByRole("button", { name: "Exact cash", exact: true }).click();
    await cashier.getByRole("button", { name: "Confirm cash payment", exact: true }).click();
    await expect(cashier.getByRole("heading", { name: "Receipt", exact: true })).toBeVisible();
    expect(requests).toHaveLength(1);
    const receipt = await application.evaluate(async ({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows().find(item => !item.webContents.getURL().includes("customer-display"));
      if (!window) throw new Error("Cashier window unavailable");
      return (await window.webContents.printToPDF({})).toString("base64");
    });
    const pdf = Buffer.from(receipt, "base64");
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    await writeFile(info.outputPath("fixture-receipt.pdf"), pdf);
    await cashier.getByRole("button", { name: "Close dialog", exact: true }).click();
    await cashier
      .getByRole("button", { name: "Sign out", exact: true })
      .click();
    await expect
      .poll(() =>
        customer("document.querySelector('.customer-welcome h2')?.textContent"),
      )
      .toBe("Find your signature fragrance.");
  } finally {
    await application.close();
  }
});
