
"use client";

import type {
  ComponentProps,
} from "react";

import {
  usePathname,
  useRouter,
} from "next/navigation";

import {
  ClipboardList,
} from "lucide-react";

import {
  WorkspaceNavigation as WorkspaceNavigationCore,
} from "./workspace-navigation-core";

/*
 * Preserve existing exports and the verified
 * delegated navigation context.
 */

export * from "./workspace-navigation-core";

type Props = ComponentProps<
  typeof WorkspaceNavigationCore
>;

const BUSINESS_CONTROLS =
  "/workspace/business-controls";

export function WorkspaceNavigation(
  props: Props,
) {
  const router = useRouter();
  const pathname = usePathname();

  const authorized = props.modules.some(
    item =>
      [
        "overview",
        "pos",
        "inventory",
        "customers",
        "reports",
        "invoices",
      ].includes(item.id),
  );

  const active =
    pathname === BUSINESS_CONTROLS ||
    pathname.startsWith(BUSINESS_CONTROLS + "/");

  return (
    <>
      <WorkspaceNavigationCore
        {...props}
      />

      {authorized && (
        <nav
          className="owner-nav"
          aria-label="Advanced business controls"
        >
          <button
            type="button"
            title="Business Controls"
            aria-label="Business Controls"
            aria-current={
              active ? "page" : undefined
            }
            onClick={() =>
              router.push(BUSINESS_CONTROLS)
            }
          >
            <ClipboardList
              size={18}
              strokeWidth={1.65}
              aria-hidden="true"
            />

            <span>Business Controls</span>
          </button>
        </nav>
      )}
    </>
  );
}