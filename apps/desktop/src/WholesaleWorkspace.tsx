
import { useState } from "react";

import {
  FileText,
  ChevronUp,
  ChevronDown,
} from "lucide-react";

import type {
  DesktopApi,
  StaffIdentity,
} from "./api";

import {
  DesktopWholesale as DesktopWholesaleCore,
} from "./WholesaleWorkspaceCore";

import {
  WholesaleDocumentsWorkspace,
} from "./WholesaleDocumentsWorkspace";

import "./stock-workspace.css";

/* =========================================================
   GOLDEN ROSE PERFUME
   UNIFIED WHOLESALE AND DISPATCH WORKSPACE

   The existing wholesale implementation remains
   completely intact.

   The document studio is an independent read-only
   extension of the same business workspace.

   Opening or closing documents does not reset
   the existing wholesale order editor.
   ========================================================= */

interface Props {
  api: DesktopApi;
  staff: StaffIdentity;
  mode: "sales" | "dispatch";
}

export function DesktopWholesale(
  props: Props,
) {
  return (
    <WholesaleWorkspaceContent
      key={[
        props.staff.id,
        props.staff.role,
        props.mode,
      ].join(":")}
      {...props}
    />
  );
}

function WholesaleWorkspaceContent({
  api,
  staff,
  mode,
}: Props) {
  const [documentsOpen, setDocumentsOpen] =
    useState(false);

  const dispatchMode =
    mode === "dispatch";

  return (
    <section className="gs-workspace">
      {/* DOCUMENT STUDIO NAVIGATION */}

      <section className="gs-panel">
        <div className="gs-section-heading">
          <div>
            <h3>
              <FileText size={19} />

              {dispatchMode
                ? "Supply & dispatch documents"
                : "Wholesale Documents Studio"}
            </h3>

            <p className="gs-muted">
              {dispatchMode
                ? "Print authorized supply documents without exposing financial details."
                : "Print saved business orders, wholesale statements and blank handwritten order sheets."}
            </p>
          </div>

          <button
            type="button"
            className="gd-secondary"
            aria-expanded={documentsOpen}
            aria-controls="gd-wholesale-documents"
            onClick={() =>
              setDocumentsOpen(
                current => !current,
              )
            }
          >
            {documentsOpen ? (
              <>
                <ChevronUp size={17} />

                Close documents
              </>
            ) : (
              <>
                <ChevronDown size={17} />

                Open documents studio
              </>
            )}
          </button>
        </div>
      </section>

      {/* READ-ONLY DOCUMENT WORKSPACE */}

      {documentsOpen && (
        <section id="gd-wholesale-documents">
          <WholesaleDocumentsWorkspace
            api={api}
            staff={staff}
            mode={mode}
          />
        </section>
      )}

      {/* EXISTING WHOLESALE WORKSPACE

          Keep the original workspace mounted
          when documents are opened or closed.

          This preserves basket entries,
          transaction recovery and editor state.
      */}

      <DesktopWholesaleCore
        api={api}
        staff={staff}
        mode={mode}
      />
    </section>
  );
}
