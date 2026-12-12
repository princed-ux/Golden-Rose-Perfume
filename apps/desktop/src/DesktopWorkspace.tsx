import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from "react";

import {
  ArrowLeft,
  BellRing,
  ClipboardList,
  MessagesSquare,
  ShoppingBag,
} from "lucide-react";

import {
  BusinessControls,
  businessControlModes,
  type BusinessRpc,
} from "../../../src/components/business-controls";

import {
  OrderConversationInbox,
} from "../../../src/components/order-conversations";

import {
  createConversationTransport,
  CONVERSATION_REFERENCE,
} from "../../../src/domain/order-conversation";

import {
  DesktopWorkspace as DesktopWorkspaceCore,
} from "./DesktopWorkspaceCore";

import {
  CustomerEngagementWorkspace,
} from "./CustomerEngagementWorkspace";

import {
  DesktopCustomerOrders,
} from "./CustomerOrderWorkspace";

import "./business-controls-desktop.css";

/* =========================================================
   GOLDEN ROSE PERFUME
   NATIVE BUSINESS WORKSPACE

   Existing implementations retained:
   - Complete desktop workspace
   - POS register
   - Inventory and catalogue management
   - Purchasing and suppliers
   - Wholesale operations
   - Invoice Studio
   - Customer management
   - Financial reporting
   - Employee permissions
   - Business Controls
   - Customer Engagement

   Additional native owner services:
   - Customer order management
   - Private customer conversations
   - Payment evidence review
   - Customer replies
   - Delivery assistance prioritization

   All services share the existing Supabase project.
   ========================================================= */

type Props = ComponentProps<
  typeof DesktopWorkspaceCore
>;

type WorkspaceView =
  | "workspace"
  | "business"
  | "engagement"
  | "orders"
  | "messages";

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
    useState<WorkspaceView>(
      "workspace",
    );

  const [businessVisited, setBusinessVisited] =
    useState(false);

  const [engagementVisited, setEngagementVisited] =
    useState(false);

  const [ordersVisited, setOrdersVisited] =
    useState(false);

  const [messagesVisited, setMessagesVisited] =
    useState(false);

  const [orderHint, setOrderHint] =
    useState<string | null>(null);

  const controlsRoot =
    useRef<HTMLElement>(null);

  const businessAllowed =
    businessControlModes(
      props.staff.role,
    ).length > 0;

  const engagementAllowed =
    props.staff.role === "owner";

  const ordersAllowed =
    props.staff.role === "owner";

  const messagesAllowed =
    props.staff.role === "owner";

  const controlsOpen =
    view !== "workspace";

  const rpc =
    useCallback<BusinessRpc>(
      (name, args) =>
        props.api.auth.rpc(
          name,
          args,
        ),

      [props.api],
    );

  /* =======================================================
     OWNER CONVERSATION AUTHENTICATION

     Never expose a secret key or privileged
     service-role credential to the desktop renderer.

     Each request is scoped to the signed-in owner.

     The database independently checks active membership,
     valid employee session and password eligibility.
     ======================================================= */

  const conversationRequest =
    useMemo(
      () =>
        createConversationTransport({
          url:
            props.api.config.url,

          publishableKey:
            props.api.config.publishableKey,

          viewer:
            props.staff.id,

          role:
            "owner",

          session: async () => {
            if (
              props.staff.role !== "owner"
            ) {
              return null;
            }

            const {
              data,
              error,
            } =
              await props.api.auth.auth.getSession();

            if (
              error ||
              !data.session ||
              data.session.user.is_anonymous ||
              data.session.user.id !==
                props.staff.id
            ) {
              return null;
            }

            return {
              userId:
                data.session.user.id,

              token:
                data.session.access_token,
            };
          },
        }),

      [
        props.api,
        props.staff.id,
        props.staff.role,
      ],
    );

  /* =======================================================
     PROTECT THE ORIGINAL POS REGISTER

     Preserve scanner input, keyboard controls
     and existing register state.

     Prevent hidden register shortcuts from reacting
     while the owner is composing customer messages
     or using advanced business services.
     ======================================================= */

  useEffect(() => {
    if (!controlsOpen) return;

    function protectRegister(
      event: KeyboardEvent,
    ) {
      if (
        [
          "F2",
          "F4",
          "F6",
          "F8",
          "F12",
        ].includes(event.key)
      ) {
        event.preventDefault();

        event.stopImmediatePropagation();

        return;
      }

      if (
        event.target instanceof Node &&
        !controlsRoot.current?.contains(
          event.target,
        )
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

  /* =======================================================
     WORKSPACE NAVIGATION
     ======================================================= */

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

  function openOrders() {
    if (!ordersAllowed) return;

    setOrdersVisited(true);

    setView("orders");
  }

  function openMessages() {
    if (!messagesAllowed) return;

    setMessagesVisited(true);

    setView("messages");
  }

  function openAssociatedOrder(
    reference: string,
  ) {
    if (
      !ordersAllowed ||
      !CONVERSATION_REFERENCE.test(
        reference,
      )
    ) {
      return;
    }

    /*
     * The existing native order workspace has
     * its own verified reference search.
     *
     * Preserve that implementation and provide
     * the associated reference for navigation.
     */

    setOrderHint(reference);

    setOrdersVisited(true);

    setView("orders");
  }

  function returnToWorkspace() {
    /*
     * Previously visited modules stay mounted.
     *
     * Preserve unsent drafts, original register
     * state, customer conversations and pending
     * transaction confirmations.
     */

    setView("workspace");
  }

  const workspaceTitle =
    view === "messages"
      ? "Customer Messages"
      : view === "orders"
        ? "Customer Orders"
        : view === "engagement"
          ? "Customer Engagement"
          : view === "business"
            ? "Business Controls"
            : "Golden Rose Business Suite";

  if (
    !businessAllowed &&
    !engagementAllowed &&
    !ordersAllowed &&
    !messagesAllowed
  ) {
    return (
      <DesktopWorkspaceCore
        {...props}
      />
    );
  }

  return (
    <div className="grbc-desktop-shell">

      {/* ADDITIONAL BUSINESS SERVICES */}

      <section
        ref={controlsRoot}

        className={
          controlsOpen
            ? "grbc-desktop-controls is-open"
            : "grbc-desktop-controls"
        }

        onKeyDown={event => {
          if (controlsOpen) {
            event.stopPropagation();
          }
        }}
      >

        {/* WORKSPACE TOOLBAR */}

        <header className="grbc-desktop-toolbar">

          <div className="grbc-desktop-toolbar-title">

            {view === "messages" ? (
              <MessagesSquare
                size={19}

                aria-hidden="true"
              />
            ) : view === "orders" ? (
              <ShoppingBag
                size={19}

                aria-hidden="true"
              />
            ) : view === "engagement" ? (
              <BellRing
                size={19}

                aria-hidden="true"
              />
            ) : (
              <ClipboardList
                size={19}

                aria-hidden="true"
              />
            )}

            <strong>
              {workspaceTitle}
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

                onClick={
                  returnToWorkspace
                }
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

                aria-pressed={
                  view === "business"
                }

                onClick={openBusiness}
              >

                <ClipboardList size={16} />

                Business Controls

              </button>
            )}

            {ordersAllowed && (
              <button
                type="button"

                className={
                  view === "orders"
                    ? "gd-primary"
                    : "gd-secondary"
                }

                aria-pressed={
                  view === "orders"
                }

                onClick={openOrders}
              >

                <ShoppingBag size={16} />

                Customer Orders

              </button>
            )}

            {messagesAllowed && (
              <button
                type="button"

                className={
                  view === "messages"
                    ? "gd-primary"
                    : "gd-secondary"
                }

                aria-pressed={
                  view === "messages"
                }

                onClick={openMessages}
              >

                <MessagesSquare size={16} />

                Customer Messages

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

                aria-pressed={
                  view === "engagement"
                }

                onClick={openEngagement}
              >

                <BellRing size={16} />

                Customer Engagement

              </button>
            )}

          </nav>

        </header>

        {/* EXISTING ADVANCED BUSINESS CONTROLS */}

        {businessAllowed &&
          businessVisited && (
            <main
              className="grbc-desktop-content"

              hidden={
                view !== "business"
              }

              inert={
                view !== "business"
              }
            >

              <BusinessControls
                rpc={rpc}

                role={
                  props.staff.role
                }

                actorId={
                  props.staff.id
                }
              />

            </main>
          )}

        {/* EXISTING CUSTOMER ENGAGEMENT */}

        {engagementAllowed &&
          engagementVisited && (
            <main
              className="grbc-desktop-content"

              hidden={
                view !== "engagement"
              }

              inert={
                view !== "engagement"
              }
            >

              <CustomerEngagementWorkspace
                api={props.api}

                staff={props.staff}
              />

            </main>
          )}

        {/* NATIVE CUSTOMER ORDER MANAGEMENT */}

        {ordersAllowed &&
          ordersVisited && (
            <main
              className="grbc-desktop-content"

              hidden={
                view !== "orders"
              }

              inert={
                view !== "orders"
              }
            >

              {orderHint && (
                <section className="grbc-order-hint">

                  <div>

                    <strong>
                      Associated customer order
                    </strong>

                    <p>
                      Use this reference in the
                      existing order search below.
                    </p>

                  </div>

                  <label>
                    Order reference

                    <input
                      aria-label="Associated customer order reference"

                      value={orderHint}

                      readOnly

                      onFocus={event =>
                        event.currentTarget.select()
                      }
                    />
                  </label>

                  <div className="grbc-actions">

                    <button
                      type="button"

                      className="gd-secondary"

                      onClick={
                        openMessages
                      }
                    >
                      <MessagesSquare size={16} />

                      Return to messages
                    </button>

                    <button
                      type="button"

                      className="gd-secondary"

                      onClick={() =>
                        setOrderHint(null)
                      }
                    >
                      Dismiss reference
                    </button>

                  </div>

                </section>
              )}

              <DesktopCustomerOrders
                api={props.api}

                staff={props.staff}
              />

            </main>
          )}

        {/* PRIVATE OWNER CONVERSATIONS */}

        {messagesAllowed &&
          messagesVisited && (
            <main
              className="grbc-desktop-content"

              hidden={
                view !== "messages"
              }

              inert={
                view !== "messages"
              }
            >

              <OrderConversationInbox
                key={props.staff.id}

                request={
                  conversationRequest
                }

                enabled={
                  view === "messages"
                }

                renderOrderLink={
                  reference => (
                    <button
                      type="button"

                      className="gr-msg-button"

                      onClick={() =>
                        openAssociatedOrder(
                          reference,
                        )
                      }
                    >

                      <ShoppingBag size={17} />

                      Open order management

                    </button>
                  )
                }
              />

            </main>
          )}

      </section>

      {/* ===================================================
          COMPLETE ORIGINAL DESKTOP APPLICATION

          Do not replace or unmount existing
          retail, inventory, accounting or POS services.
          =================================================== */}

      <div
        className="grbc-desktop-core"

        hidden={controlsOpen}

        inert={controlsOpen}
      >

        <DesktopWorkspaceCore
          {...props}
        />

      </div>

    </div>
  );
}