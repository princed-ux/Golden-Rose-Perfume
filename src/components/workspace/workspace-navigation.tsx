"use client";

import type { ComponentProps } from "react";

import {
  usePathname,
  useRouter,
} from "next/navigation";

import {
  ClipboardList,
  Download,
} from "lucide-react";

import {
  WorkspaceNavigation as WorkspaceNavigationCore,
} from "./workspace-navigation-core";

export * from "./workspace-navigation-core";

type Props = ComponentProps<
  typeof WorkspaceNavigationCore
>;

const BUSINESS_CONTROLS =
  "/workspace/business-controls";

const DOWNLOADS =
  "/downloads";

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
    pathname.startsWith(
      BUSINESS_CONTROLS + "/",
    );

  return (
    <>
      <WorkspaceNavigationCore
        {...props}
      />

      <nav
        className="owner-nav"
        aria-label="Additional business services"
      >

        {authorized && (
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
        )}

        <button
          type="button"
          title="Download Golden Rose applications"
          aria-label="Download Golden Rose applications"
          onClick={() =>
            router.push(DOWNLOADS)
          }
        >
          <Download
            size={18}
            strokeWidth={1.65}
            aria-hidden="true"
          />

          <span>Download Applications</span>
        </button>

      </nav>
    </>
  );
}