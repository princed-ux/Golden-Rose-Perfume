
"use client";

import {
  useState,
} from "react";

import {
  ClipboardList,
  RotateCcw,
  PackageCheck,
  BellRing,
  ChartNoAxesCombined,
} from "lucide-react";

import {
  BusinessControls as BusinessControlsCore,
  businessControlModes,
  type BusinessRpc as CoreBusinessRpc,
} from "./business-controls-core";

import {
  OperationalControls,
  operationalModes,
  operationalLabels,
  type OperationalMode,
} from "./operational-controls";

import "./business-controls.css";

/* =========================================================
   GOLDEN ROSE PERFUME
   UNIFIED BUSINESS MANAGEMENT SUITE

   Existing business controls:
   - Inventory control
   - Stock adjustments and approvals
   - Internal stock transfers
   - Cashier opening and closing shifts
   - Cash reconciliation
   - Advanced CRM and opportunities
   - Double-entry manual accounting

   Additional operational controls:
   - POS returns and refunds
   - Multi-product physical stocktaking
   - Automatic reorder alerts
   - Refund-adjusted POS reporting

   Shared by website and native desktop.
========================================================= */

export { businessControlModes };

type OriginalRpcName =
  Parameters<CoreBusinessRpc>[0];

type AdditionalRpcName =
  | "gr_pos_refunds"
  | "gr_stocktake_sessions"
  | "gr_reorder_alerts"
  | "gr_pos_refund_report";

type BusinessRpcName =
  | OriginalRpcName
  | AdditionalRpcName;

export type BusinessRpc = (
  name: BusinessRpcName,

  args: Parameters<CoreBusinessRpc>[1],
) => ReturnType<CoreBusinessRpc>;

interface Props {
  rpc: BusinessRpc;
  role: string;
  actorId: string;
}

type View =
  | "core"
  | OperationalMode;

const moduleIcons = {
  core: ClipboardList,
  refunds: RotateCcw,
  stocktake: PackageCheck,
  alerts: BellRing,
  "refund-report": ChartNoAxesCombined,
};

function availableViews(role: string): View[] {
  const views: View[] = [];

  if (businessControlModes(role).length > 0) {
    views.push("core");
  }

  views.push(...operationalModes(role));

  return views;
}

function viewLabel(view: View) {
  return view === "core"
    ? "Business management"
    : operationalLabels[view];
}

/* =========================================================
   SESSION-SCOPED ENTRY POINT

   Changing employee identity or role clears
   all previously mounted business interfaces.
========================================================= */

export function BusinessControls(
  props: Props,
) {
  return (
    <BusinessSuite
      key={`${props.actorId}:${props.role}`}
      {...props}
    />
  );
}

function BusinessSuite({
  rpc,
  role,
  actorId,
}: Props) {
  const views = availableViews(role);

  const [view, setView] =
    useState<View>(
      views[0] ?? "core",
    );

  const [visited, setVisited] =
    useState<View[]>([
      views[0] ?? "core",
    ]);

  function openView(next: View) {
    if (!views.includes(next)) return;

    setVisited(previous =>
      previous.includes(next)
        ? previous
        : [...previous, next],
    );

    setView(next);
  }

  if (!views.length) {
    return (
      <p
        role="alert"
        className="grbc-error"
      >
        Your employee role does not have
        access to Business Controls.
      </p>
    );
  }

  return (
    <section className="grbc">
      <header className="grbc-heading">
        <div>
          <small>
            GOLDEN ROSE PERFUME
          </small>

          <h2>
            Business Management Suite
          </h2>

          <p>
            Manage inventory, retail operations,
            customer relationships, replenishment
            and financial records.
          </p>
        </div>
      </header>

      <nav
        className="grbc-actions"
        aria-label="Business management modules"
      >
        {views.map(item => {
          const Icon = moduleIcons[item];

          return (
            <button
              key={item}
              type="button"
              className={
                view === item
                  ? "grbc-primary"
                  : ""
              }
              aria-pressed={view === item}
              onClick={() =>
                openView(item)
              }
            >
              <Icon
                size={17}
                aria-hidden="true"
              />

              {viewLabel(item)}
            </button>
          );
        })}
      </nav>

      {/* Preserve the complete original implementation. */}

      {views.includes("core") &&
       visited.includes("core") && (
        <div
          hidden={view !== "core"}
          inert={view !== "core"}
          style={{
            display:
              view === "core"
                ? "block"
                : "none",
          }}
        >
          <BusinessControlsCore
            rpc={rpc}
            role={role}
            actorId={actorId}
          />
        </div>
      )}

      {/*
       * Keep visited operational modules mounted.
       *
       * This preserves local drafts and pending
       * transaction references when switching tabs.
       *
       * Every database operation independently
       * verifies the authenticated employee.
       */}

      {operationalModes(role)
        .filter(item =>
          visited.includes(item),
        )
        .map(item => (
          <div
            key={item}
            hidden={view !== item}
            inert={view !== item}
            style={{
              display:
                view === item
                  ? "block"
                  : "none",
            }}
          >
            <OperationalControls
              rpc={rpc}
              role={role}
              actorId={actorId}
              mode={item}
              active={view === item}
            />
          </div>
        ))}
    </section>
  );
}
