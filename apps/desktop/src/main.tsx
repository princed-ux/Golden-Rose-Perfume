import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import packageInfo from "../package.json";

import "./styles.css";

/*
 * Golden Rose Perfume — desktop entry point.
 *
 * The application version comes directly from
 * package.json and matches the packaged release.
 *
 * Preserve the isolated customer display.
 */

const element = document.getElementById("root");

if (!element) {
  throw new Error(
    "Golden Rose application root is unavailable.",
  );
}

const root = createRoot(element);

const params = new URLSearchParams(
  window.location.search,
);

if (params.has("customer-display")) {
  document.title =
    "Golden Rose — Customer Screen";

  /*
   * The public customer display must never load
   * the authenticated employee application.
   */

  void import("./CustomerDisplay").then(
    ({ CustomerDisplay }) => {
      root.render(
        <StrictMode>
          <CustomerDisplay
            channelId={
              params.get("customer-display") ?? ""
            }
          />
        </StrictMode>,
      );
    },
  );

} else {

  document.title =
    `Golden Rose Perfume — v${packageInfo.version}`;

  void import("./App").then(({ App }) => {
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  });

}