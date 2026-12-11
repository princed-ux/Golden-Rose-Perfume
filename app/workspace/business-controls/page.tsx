
import {
  Suspense,
} from "react";

import type {
  Metadata,
} from "next";

import {
  notFound,
} from "next/navigation";

import {
  requireStaff,
} from "@/src/lib/golden-rose/staff";

import ControlsClient from "./controls-client";

export const metadata: Metadata = {
  title: "Business Controls | Golden Rose Perfume",

  description:
    "Authorized inventory control, cashier reconciliation, customer opportunities and business accounting.",
};

const allowedRoles = new Set([
  "owner",
  "manager",
  "cashier",
  "inventory_staff",
  "sales_staff",
  "accountant",
]);

async function AuthorizedControls() {
  const staff =
    await requireStaff();

  if (!allowedRoles.has(staff.role)) {
    notFound();
  }

  return (
    <ControlsClient
      key={`${staff.userId}:${staff.role}`}
      actorId={staff.userId}
      role={staff.role}
    />
  );
}

export default function BusinessControlsPage() {
  return (
    <Suspense
      fallback={
        <p
          role="status"
          className="p-5 text-sm text-gr-muted"
        >
          Verifying business control permissions…
        </p>
      }
    >
      <AuthorizedControls />
    </Suspense>
  );
}