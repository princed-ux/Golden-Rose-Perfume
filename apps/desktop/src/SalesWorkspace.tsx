
import { useState } from "react";

import {
  Database,
  ChevronDown,
  ChevronUp,
} from "lucide-react";

import type {
  DesktopApi,
  StaffIdentity,
} from "./api";

import {
  DesktopProducts as DesktopProductsCore,
  DesktopInventory as DesktopInventoryCore,
} from "./StockWorkspaceCore";

import {
  DesktopDataManagement,
} from "./DataManagementWorkspace";

import {
  canViewModule,
} from "../../../src/domain/permissions";

import "./stock-workspace.css";

/*
 * Golden Rose Perfume
 *
 * Connect the existing product workspace
 * to native Data Management.
 *
 * Preserve all original product, inventory,
 * publication and receiving functionality.
 */

interface Props {
  api: DesktopApi;
  staff: StaffIdentity;
}

export function DesktopProducts(props: Props) {
  return (
    <ProductWorkspace
      key={`${props.staff.id}:${props.staff.role}`}
      {...props}
    />
  );
}

function ProductWorkspace({
  api,
  staff,
}: Props) {
  const [open, setOpen] = useState(false);

  const allowed = canViewModule(
    staff.role,
    "products",
  );

  const owner = staff.role === "owner";

  return (
    <section className="gs-workspace">
      {allowed && (
        <section className="gs-panel">
          <div className="gs-section-heading">
            <div>
              <h3>
                <Database size={19} />

                Catalogue Data Management
              </h3>

              <p className="gs-muted">
                {owner
                  ? "Import and export catalogue records, review import history and migrate historical Odoo sales."
                  : "Export authorized catalogue records as CSV or JSON."}
              </p>
            </div>

            <button
              type="button"
              className="gd-secondary"
              aria-expanded={open}
              aria-controls={
                open
                  ? "gd-catalogue-data-management"
                  : undefined
              }
              onClick={() =>
                setOpen(current => !current)
              }
            >
              {open ? (
                <>
                  <ChevronUp size={17} />

                  Close Data Management
                </>
              ) : (
                <>
                  <ChevronDown size={17} />

                  Open Data Management
                </>
              )}
            </button>
          </div>
        </section>
      )}

      {allowed && open && (
        <section id="gd-catalogue-data-management">
          <DesktopDataManagement
            api={api}
            staff={staff}
          />
        </section>
      )}

      {/*
       * Keep the original catalogue workspace
       * mounted to preserve product editor state
       * and transaction recovery.
       */}

      <DesktopProductsCore
        api={api}
        staff={staff}
      />
    </section>
  );
}

export function DesktopInventory(props: Props) {
  return (
    <DesktopInventoryCore
      {...props}
    />
  );
}