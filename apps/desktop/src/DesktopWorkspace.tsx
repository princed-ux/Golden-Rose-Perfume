
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
} from "react";

import {
  ArrowLeft,
  BellRing,
  ClipboardList,
} from "lucide-react";

import {
  BusinessControls,
  businessControlModes,
  type BusinessRpc,
} from "../../../src/components/business-controls";

import {
  DesktopWorkspace as DesktopWorkspaceCore,
} from "./DesktopWorkspaceCore";

import {
  CustomerEngagementWorkspace,
} from "./CustomerEngagementWorkspace";

import "./business-controls-desktop.css";

type Props = ComponentProps<
  typeof DesktopWorkspaceCore
>;

type WorkspaceView =
  | "workspace"
  | "business"
  | "engagement";

export function DesktopWorkspace(
  props: Props,
) {
  return (
    <DesktopWorkspaceContent
      key={`${props.staff.id}:${props.staff.role}`}
      {...props}
    />
  );
}

function DesktopWorkspaceContent(
  props: Props,
) {
  const [view, setView] =
    useState<WorkspaceView>("workspace");

  const [businessVisited, setBusinessVisited] =
    useState(false);

  const [engagementVisited, setEngagementVisited] =
    useState(false);

  const controlsRoot = useRef<HTMLElement>(null);

  const businessAllowed =
    businessControlModes(
      props.staff.role,
    ).length > 0;

  const engagementAllowed =
    props.staff.role === "owner";

  const controlsOpen =
    view !== "workspace";

  const rpc =
    useCallback<BusinessRpc>(
      (name, args) =>
        props.api.auth.rpc(name, args),
      [props.api],
    );

  /*
   * Preserve the original register while preventing
   * its scanner and keyboard shortcuts from receiving
   * input intended for the advanced business modules.
   */

  useEffect(() => {
    if (!controlsOpen) return;

    function protectRegister(
      event: KeyboardEvent,
    ) {
      if (
        ["F2", "F4", "F6", "F8", "F12"].includes(
          event.key,
        )
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }

      if (
        event.target instanceof Node &&
        !controlsRoot.current?.contains(event.target)
      ) {
        event.stopImmediatePropagation();
      }
    }

    window.addEventListener(
      "keydown",
      protectRegister,
      true,
    );

    return () => {
      window.removeEventListener(
        "keydown",
        protectRegister,
        true,
      );
    };
  }, [controlsOpen]);

  function openBusiness() {
    if (!businessAllowed) return;

    setBusinessVisited(true);
    setView("business");
  }

  function openEngagement() {
    if (!engagementAllowed) return;

    setEngagementVisited(true);
    setView("engagement");
  }

  function returnToWorkspace() {
    /*
     * Visited modules remain mounted.
     * Unsaved form state and outstanding confirmations
     * are not discarded simply by switching workspaces.
     */

    setView("workspace");
  }

  if (!businessAllowed && !engagementAllowed) {
    return <DesktopWorkspaceCore {...props} />;
  }

  return (
    <div className="grbc-desktop-shell">
      <section
        ref={controlsRoot}
        className={
          controlsOpen
            ? "grbc-desktop-controls is-open"
            : "grbc-desktop-controls"
        }
        onKeyDown={event => {
          if (controlsOpen) event.stopPropagation();
        }}
      >
        <header className="grbc-desktop-toolbar">
          <div className="grbc-desktop-toolbar-title">
            {view === "engagement" ? (
              <BellRing size={17} aria-hidden="true" />
            ) : (
              <ClipboardList size={17} aria-hidden="true" />
            )}

            <strong>
              {view === "engagement"
                ? "Customer Engagement"
                : view === "business"
                  ? "Business Controls"
                  : "Golden Rose Business Suite"}
            </strong>
          </div>

          <nav
            className="grbc-actions"
            aria-label="Additional business workspaces"
          >
            {controlsOpen && (
              <button
                type="button"
                className="gd-secondary"
                onClick={returnToWorkspace}
              >
                <ArrowLeft size={16} />
                Return to workspace
              </button>
            )}

            {businessAllowed && (
              <button
                type="button"
                className={
                  view === "business"
                    ? "gd-primary"
                    : "gd-secondary"
                }
                aria-pressed={view === "business"}
                onClick={openBusiness}
              >
                <ClipboardList size={16} />
                Business Controls
              </button>
            )}

            {engagementAllowed && (
              <button
                type="button"
                className={
                  view === "engagement"
                    ? "gd-primary"
                    : "gd-secondary"
                }
                aria-pressed={view === "engagement"}
                onClick={openEngagement}
              >
                <BellRing size={16} />
                Customer Engagement
              </button>
            )}
          </nav>
        </header>

        {businessAllowed && businessVisited && (
          <main
            className="grbc-desktop-content"
            hidden={view !== "business"}
            inert={view !== "business"}
            style={{
              display:
                view === "business"
                  ? "block"
                  : "none",
            }}
          >
            <BusinessControls
              rpc={rpc}
              role={props.staff.role}
              actorId={props.staff.id}
            />
          </main>
        )}

        {engagementAllowed && engagementVisited && (
          <main
            className="grbc-desktop-content"
            hidden={view !== "engagement"}
            inert={view !== "engagement"}
            style={{
              display:
                view === "engagement"
                  ? "block"
                  : "none",
            }}
          >
            <CustomerEngagementWorkspace
              api={props.api}
              staff={props.staff}
            />
          </main>
        )}
      </section>

      {/*
       * Preserve the complete original application.
       * No existing register, invoice, wholesale,
       * purchasing or inventory functionality is replaced.
       */}

      <div
        className="grbc-desktop-core"
        hidden={controlsOpen}
        inert={controlsOpen}
        style={{
          display:
            controlsOpen
              ? "none"
              : "block",
        }}
      >
        <DesktopWorkspaceCore {...props} />
      </div>
    </div>
  );
}
