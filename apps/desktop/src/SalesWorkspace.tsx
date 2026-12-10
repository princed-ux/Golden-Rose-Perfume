
import { useState } from "react";

import {
  ReceiptText,
  ShoppingBag,
} from "lucide-react";

import type {
  DesktopApi,
  StaffIdentity,
} from "./api";

import {
  DesktopSales as DesktopSalesCore,
} from "./SalesWorkspaceCore";

import {
  DesktopCustomerOrders,
} from "./CustomerOrderWorkspace";

import "./stock-workspace.css";

/* =========================================================
   GOLDEN ROSE PERFUME
   UNIFIED SALES AND CUSTOMER ORDERS WORKSPACE

   Existing functionality:
   - Retail sales history
   - POS receipts
   - WhatsApp enquiries

   Additional functionality:
   - Customer order lifecycle
   - Order review and approval
   - Invoice issuance
   - Payment verification workflow
   - Preparation and dispatch tracking

   Customer order management remains restricted
   to the authorized business owner.
   ========================================================= */

interface Props {
  api: DesktopApi;

  staff: StaffIdentity;
}

type SalesSection =
  | "retail"
  | "customer-orders";

/* =========================================================
   WORKSPACE ENTRY POINT

   Reset workspace state whenever the
   authenticated employee identity changes.
   ========================================================= */

export function DesktopSales(
  props: Props,
) {
  return (
    <SalesWorkspaceContent
      key={[
        props.staff.id,
        props.staff.role,
      ].join(":")}
      {...props}
    />
  );
}

/* =========================================================
   SALES WORKSPACE CONTENT
   ========================================================= */

function SalesWorkspaceContent({
  api,
  staff,
}: Props) {
  const [section, setSection] =
    useState<SalesSection>(
      "retail",
    );

  const owner =
    staff.role === "owner";

  /*
   * Non-owner employees retain the
   * original authorized sales workspace.
   *
   * Do not expose owner-only customer
   * order approval operations.
   */

  if (!owner) {
    return (
      <DesktopSalesCore
        api={api}
        staff={staff}
      />
    );
  }

  return (
    <section className="gs-workspace">
      {/* ======================================
          OWNER SALES NAVIGATION
          ====================================== */}

      <nav
        className="gs-actions"
        aria-label="Sales workspace sections"
      >
        <button
          type="button"
          className={
            section === "retail"
              ? "gd-primary"
              : "gd-secondary"
          }
          aria-pressed={
            section === "retail"
          }
          onClick={() =>
            setSection("retail")
          }
        >
          <ReceiptText size={17} />

          Retail sales & enquiries
        </button>

        <button
          type="button"
          className={
            section === "customer-orders"
              ? "gd-primary"
              : "gd-secondary"
          }
          aria-pressed={
            section === "customer-orders"
          }
          onClick={() =>
            setSection(
              "customer-orders",
            )
          }
        >
          <ShoppingBag size={17} />

          Customer orders
        </button>
      </nav>

      {/* ======================================
          EXISTING RETAIL SALES WORKSPACE

          Preserve the original implementation
          and its existing navigation state.
          ====================================== */}

      <div
        hidden={section !== "retail"}
        style={{
          display:
            section === "retail"
              ? "block"
              : "none",
        }}
      >
        <DesktopSalesCore
          api={api}
          staff={staff}
        />
      </div>

      {/* ======================================
          CUSTOMER ORDER LIFECYCLE

          The customer order module independently
          verifies active owner authorization
          before retrieving or updating records.
          ====================================== */}

      {section === "customer-orders" && (
        <DesktopCustomerOrders
          api={api}
          staff={staff}
        />
      )}
    </section>
  );
}
