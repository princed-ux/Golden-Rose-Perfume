
import {
  test,
  expect,
  _electron,
} from "@playwright/test";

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

import {
  backend,
  products,
} from "./fixtures";

/* =========================================================
   GOLDEN ROSE PERFUME
   NATIVE WINDOWS / ELECTRON ACCEPTANCE

   Covers:
   - Native renderer startup
   - Brand asset loading
   - Staff authentication
   - Barcode scanning
   - Repeated basket quantities
   - Isolated customer-facing display
   - Cash checkout
   - Receipt PDF generation
   - Customer display reset on sign-out

   All transactions use the isolated fixture.
   No genuine retail sale is created.
   ========================================================= */

const DEVELOPMENT_ORIGIN =
  "http://127.0.0.1:1420/";

const PACKAGED_ORIGIN =
  "golden-rose://desktop/";

test(
  "Electron authenticates the fixture cashier, scans, prints and isolates the customer display",

  async ({}, info) => {
    test.setTimeout(120_000);

    const packagedExe =
      process.env.GR_ELECTRON_TEST_EXE?.trim();

    const profile = await mkdtemp(
      join(
        tmpdir(),
        "golden-rose-desktop-acceptance-",
      ),
    );

    /*
     * Preserve the operating system environment
     * but prevent inherited Electron CLI modes
     * from changing native application startup.
     */

    const env: Record<string, string> = {};

    for (
      const [name, value]
      of Object.entries(process.env)
    ) {
      if (
        value !== undefined &&
        name !== "ELECTRON_RUN_AS_NODE"
      ) {
        env[name] = value;
      }
    }

    /*
     * Never use the real employee's Electron
     * profile or persisted authentication state.
     */

    env.GOLDEN_ROSE_TEST_PROFILE = profile;

    try {
      const application =
        await _electron.launch({
          executablePath:
            packagedExe ||
            resolve(
              "node_modules/electron/dist/electron.exe",
            ),

          args: packagedExe
            ? ["--disable-gpu"]
            : [
                "--disable-gpu",
                "electron-shell",
              ],

          env,

          timeout: 60_000,
        });

      try {
        const cashier =
          await application.firstWindow();

        /*
         * Install the isolated backend before
         * entering credentials or making sales.
         */

        const requests =
          await backend(cashier);

        const expectedOrigin =
          packagedExe
            ? PACKAGED_ORIGIN
            : DEVELOPMENT_ORIGIN;

        /* ==========================================
           RENDERER STARTUP
           ========================================== */

        await expect
          .poll(
            () => cashier.url(),
            {
              timeout: 30_000,

              message:
                "Electron must open the correct application renderer.",
            },
          )
          .toBe(expectedOrigin);

        if (packagedExe) {
          expect(
            await cashier.evaluate(
              () =>
                isSecureContext &&
                !("require" in window),
            ),
          ).toBe(true);
        }

        const logo =
          cashier.locator(".login-brand img");

        await expect(logo).toBeVisible({
          timeout: 30_000,
        });

        await expect
          .poll(
            () =>
              logo.evaluate(node => {
                const image =
                  node as HTMLImageElement;

                return image.complete
                  ? image.naturalWidth
                  : 0;
              }),
            {
              timeout: 30_000,

              message:
                "Golden Rose brand image must finish loading.",
            },
          )
          .toBeGreaterThan(0);

        /* ==========================================
           NATIVE STAFF AUTHENTICATION

           Do not use the shared browser login
           helper here. That helper navigates to
           localhost and is intended for browser
           development tests only.
           ========================================== */

        await cashier
          .getByLabel("Work email")
          .fill("fixture@example.test");

        await cashier
          .getByLabel(
            "Password",
            { exact: true },
          )
          .fill("fixture password");

        await cashier
          .getByRole("button", {
            name: "Sign in",
            exact: true,
          })
          .click();

        const search =
          cashier.getByRole("textbox", {
            name:
              "Search products or scan barcode",
          });

        await expect(search).toBeVisible({
          timeout: 30_000,
        });

        /* ==========================================
           BARCODE SCANNING
           ========================================== */

        await search.fill(
          products[0].barcode,
        );

        await search.press("Enter");

        await expect(
          cashier.getByLabel(
            "Quantity for " +
              products[0].name,
          ),
        ).toHaveValue("1");

        /* ==========================================
           NATIVE CUSTOMER DISPLAY
           ========================================== */

        await cashier
          .getByRole("button", {
            name: "Customer display",
            exact: true,
          })
          .click();

        const customer = async (
          expression: string,
        ) =>
          application.evaluate(
            async (
              { BrowserWindow },
              expression,
            ) => {
              const window =
                BrowserWindow
                  .getAllWindows()
                  .find(item =>
                    item.webContents
                      .getURL()
                      .includes(
                        "customer-display",
                      ),
                  );

              if (!window) {
                return null;
              }

              return window.webContents
                .executeJavaScript(
                  expression,
                );
            },

            expression,
          );

        await expect
          .poll(
            () =>
              customer(
                "document.querySelector('.customer-total')?.textContent",
              ),
            { timeout: 20_000 },
          )
          .toBe("₦12,500");

        /*
         * Customer-facing screen must not expose
         * staff tokens, staff controls or private
         * employee information.
         */

        expect(
          await customer(
            "localStorage.getItem('golden-rose-desktop-auth')",
          ),
        ).toBeNull();

        expect(
          await customer(
            "typeof window.goldenRoseDisplay?.open",
          ),
        ).toBe("undefined");

        expect(
          await customer(
            "document.querySelectorAll('button').length",
          ),
        ).toBe(0);

        expect(
          await customer(
            "document.body.textContent",
          ),
        ).not.toContain(
          "fixture@example.test",
        );

        /* ==========================================
           ACCEPTANCE SCREENSHOT EVIDENCE
           ========================================== */

        const cashierPng =
          await application.evaluate(
            async ({ BrowserWindow }) => {
              const window =
                BrowserWindow
                  .getAllWindows()
                  .find(item =>
                    !item.webContents
                      .getURL()
                      .includes(
                        "customer-display",
                      ),
                  );

              if (!window) {
                throw new Error(
                  "Cashier window unavailable.",
                );
              }

              return (
                await window.capturePage()
              )
                .toPNG()
                .toString("base64");
            },
          );

        await writeFile(
          info.outputPath(
            "native-cashier.png",
          ),

          Buffer.from(
            cashierPng,
            "base64",
          ),
        );

        const customerPng =
          await application.evaluate(
            async ({ BrowserWindow }) => {
              const window =
                BrowserWindow
                  .getAllWindows()
                  .find(item =>
                    item.webContents
                      .getURL()
                      .includes(
                        "customer-display",
                      ),
                  );

              if (!window) {
                throw new Error(
                  "Customer display unavailable.",
                );
              }

              return (
                await window.capturePage()
              )
                .toPNG()
                .toString("base64");
            },
          );

        await writeFile(
          info.outputPath(
            "native-customer-display.png",
          ),

          Buffer.from(
            customerPng,
            "base64",
          ),
        );

        /* ==========================================
           REPEATED BASKET QUANTITIES
           ========================================== */

        await cashier
          .getByRole("button", {
            name:
              "Add " + products[0].name,

            exact: true,
          })
          .click();

        await expect(
          cashier.getByLabel(
            "Quantity for " +
              products[0].name,
          ),
        ).toHaveValue("2");

        await expect
          .poll(
            () =>
              customer(
                "document.querySelector('.customer-total')?.textContent",
              ),
            { timeout: 20_000 },
          )
          .toBe("₦25,000");

        /* ==========================================
           CASH CHECKOUT
           ========================================== */

        expect(requests).toHaveLength(0);

        await cashier
          .getByRole("button", {
            name: /^Checkout/,
          })
          .click();

        await expect(
          cashier.getByRole("heading", {
            name: "Confirm sale",
            exact: true,
          }),
        ).toBeVisible();

        await cashier
          .getByRole("button", {
            name: "Cash payment",
            exact: true,
          })
          .click();

        await cashier
          .getByRole("button", {
            name: "Exact cash",
            exact: true,
          })
          .click();

        await cashier
          .getByRole("button", {
            name: "Confirm cash payment",
            exact: true,
          })
          .click();

        await expect(
          cashier.getByRole("heading", {
            name: "Receipt",
            exact: true,
          }),
        ).toBeVisible();

        /*
         * Exactly one sale must be submitted.
         */

        expect(requests).toHaveLength(1);

        /* ==========================================
           NATIVE RECEIPT PDF
           ========================================== */

        const receipt =
          await application.evaluate(
            async ({ BrowserWindow }) => {
              const window =
                BrowserWindow
                  .getAllWindows()
                  .find(item =>
                    !item.webContents
                      .getURL()
                      .includes(
                        "customer-display",
                      ),
                  );

              if (!window) {
                throw new Error(
                  "Cashier window unavailable.",
                );
              }

              const pdf =
                await window.webContents
                  .printToPDF({});

              return pdf.toString(
                "base64",
              );
            },
          );

        const pdf = Buffer.from(
          receipt,
          "base64",
        );

        expect(
          pdf.subarray(0, 5).toString(),
        ).toBe("%PDF-");

        await writeFile(
          info.outputPath(
            "fixture-receipt.pdf",
          ),

          pdf,
        );

        /* ==========================================
           SIGN-OUT AND DISPLAY RESET
           ========================================== */

        await cashier
          .getByRole("button", {
            name: "Close dialog",
            exact: true,
          })
          .click();

        await cashier
          .getByRole("button", {
            name: "Sign out",
            exact: true,
          })
          .click();

        await expect
          .poll(
            () =>
              customer(
                "document.querySelector('.customer-welcome h2')?.textContent",
              ),
            { timeout: 20_000 },
          )
          .toBe(
            "Find your signature fragrance.",
          );

        await expect(
          cashier.getByLabel("Work email"),
        ).toBeVisible();

      } finally {
        await application.close();
      }

    } finally {
      /*
       * Remove only the isolated temporary
       * acceptance profile created by this test.
       *
       * Never remove the genuine installed
       * application's user data or staff session.
       */

      try {
        await rm(profile, {
          recursive: true,
          force: true,
          maxRetries: 3,
          retryDelay: 250,
        });

      } catch (error) {
        console.warn(
          "Temporary Electron fixture cleanup failed:",
          error,
        );
      }
    }
  },
);
