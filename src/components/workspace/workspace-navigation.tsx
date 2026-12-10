
'use client';

import {
  createContext,
  useContext,
  type ReactNode,
} from 'react';

import Image from 'next/image';

import {
  usePathname,
  useRouter,
} from 'next/navigation';

import {
  PackageCheck,
  ReceiptText,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Truck,
  type LucideIcon,
} from 'lucide-react';

import type {
  SuiteModuleId,
  WorkspaceModule,
} from './workspace-model';

import type {
  DelegatedModuleId,
} from '@/src/domain/workspace-delegation';

/* =====================================================
   GOLDEN ROSE — WORKSPACE NAVIGATION
===================================================== */

export const MOBILE_APPEARANCE_ROUTE =
  '/workspace/mobile-appearance';

export const CUSTOMER_ENGAGEMENT_ROUTE =
  '/workspace/customer-engagement';

export const CUSTOMER_ORDERS_ROUTE =
  '/workspace/customer-orders';

interface DelegatedNavigationItem {
  id: DelegatedModuleId;
  label: string;
  href: string;
  icon: LucideIcon;
}

const delegatedItems:
  readonly DelegatedNavigationItem[] = [
    {
      id: 'wholesale',
      label: 'Wholesale Sales',
      href: '/workspace/wholesale',
      icon: PackageCheck,
    },
    {
      id: 'dispatch',
      label: 'Dispatch Management',
      href: '/workspace/dispatch',
      icon: Truck,
    },
    {
      id: 'invoices',
      label: 'Invoices & Quotes',
      href: '/workspace/invoices',
      icon: ReceiptText,
    },
    {
      id: 'permissions',
      label: 'Staff Permissions',
      href: '/workspace/permissions',
      icon: ShieldCheck,
    },
  ];

/* =====================================================
   VERIFIED NAVIGATION CONTEXT

   Retain existing delegated permissions.

   Permission administration is an owner-only
   capability in the verified delegation resolver.
===================================================== */

const DelegatedNavigationContext =
  createContext<
    readonly DelegatedModuleId[] | null
  >(null);

export function WorkspaceNavigationAccess({
  modules,
  children,
}: {
  modules: readonly DelegatedModuleId[];
  children: ReactNode;
}) {
  return (
    <DelegatedNavigationContext.Provider
      value={modules}
    >
      {children}
    </DelegatedNavigationContext.Provider>
  );
}

/* =====================================================
   WORKSPACE BRANDING
===================================================== */

export function WorkspaceBrand() {
  return (
    <div className="owner-brand">
      <span className="owner-brand-logo">
        <Image
          src="/assets/brand/golden-rose-logo.png"
          alt=""
          width={40}
          height={44}
        />
      </span>

      <span className="owner-wordmark">
        Golden Rose
      </span>

      <span className="owner-brand-tagline">
        Beauty of Fragrance
      </span>
    </div>
  );
}

/* =====================================================
   EXACT ROUTE AND DESCENDANT MATCHING

   Customer order details belong to Customer Orders,
   not Executive Overview.

   Wholesale documents belong to Wholesale Sales.
===================================================== */

function matchesRoute(
  pathname: string | null,
  href: string,
): boolean {
  return Boolean(
    pathname &&
    (
      pathname === href ||
      pathname.startsWith(href + '/')
    ),
  );
}

/* =====================================================
   SHARED NAVIGATION BUTTON
===================================================== */

function NavigationButton({
  label,
  icon: Icon,
  active,
  navigate,
}: {
  label: string;
  icon: LucideIcon;
  active: boolean;
  navigate: () => void;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-current={
        active ? 'page' : undefined
      }
      onClick={navigate}
    >
      <Icon
        size={18}
        strokeWidth={1.65}
        aria-hidden="true"
      />

      <span>{label}</span>
    </button>
  );
}

/* =====================================================
   WORKSPACE NAVIGATION
===================================================== */

export function WorkspaceNavigation({
  label,
  modules,
  active,
  onNavigate,
}: {
  label: string;
  modules: readonly WorkspaceModule[];
  active: SuiteModuleId;
  onNavigate: (id: SuiteModuleId) => void;
}) {
  const pathname = usePathname();
  const router = useRouter();

  const delegated = useContext(
    DelegatedNavigationContext,
  );

  const livePermissions =
    delegated !== null;

  const authorized = new Set(
    delegated ?? [],
  );

  /*
   * The existing delegation resolver assigns
   * 'permissions' exclusively to verified owners.
   *
   * Navigation visibility is not authorization.
   * Customer Orders independently verifies the
   * owner session on every server-side request.
   */

  const ownerAccess =
    livePermissions &&
    authorized.has('permissions');

  const canManageMobileAppearance =
    ownerAccess;

  const canManageCustomerOrders =
    ownerAccess;

  const visibleModules =
    modules.filter(item => {
      if (
        livePermissions &&
        item.id === 'invoices'
      ) {
        return authorized.has('invoices');
      }

      return true;
    });

  /* ===================================================
     RESOLVE SPECIAL WORKSPACE ROUTES
  =================================================== */

  const isAppearanceRoute =
    matchesRoute(
      pathname,
      MOBILE_APPEARANCE_ROUTE,
    );

  const isEngagementRoute =
    matchesRoute(
      pathname,
      CUSTOMER_ENGAGEMENT_ROUTE,
    );

  const isCustomerOrdersRoute =
    matchesRoute(
      pathname,
      CUSTOMER_ORDERS_ROUTE,
    );

  /*
   * Prevent the shell's overview fallback from
   * highlighting an unrelated sidebar entry.
   */

  const isDelegatedRoute =
    livePermissions &&
    (
      isAppearanceRoute ||
      isEngagementRoute ||
      isCustomerOrdersRoute ||

      delegatedItems.some(item =>
        matchesRoute(
          pathname,
          item.href,
        ),
      )
    );

  /* ===================================================
     DELEGATED MODULE NAVIGATION
  =================================================== */

  function renderDelegated(
    id: DelegatedModuleId,
  ) {
    const item = delegatedItems.find(
      entry => entry.id === id,
    );

    if (!item || !authorized.has(id)) {
      return null;
    }

    return (
      <NavigationButton
        key={item.id}
        label={item.label}
        icon={item.icon}
        active={
          matchesRoute(
            pathname,
            item.href,
          )
        }
        navigate={() => {
          if (authorized.has(id)) {
            router.push(item.href);
          }
        }}
      />
    );
  }

  /* ===================================================
     CUSTOMER ORDERS — OWNER ONLY

     Keep customer enquiries separate from completed
     walk-in POS sales and wholesale business sales.
  =================================================== */

  function renderCustomerOrders() {
    if (!canManageCustomerOrders) {
      return null;
    }

    return (
      <NavigationButton
        key="customer-orders"
        label="Customer Orders"
        icon={ShoppingBag}
        active={isCustomerOrdersRoute}
        navigate={() => {
          if (canManageCustomerOrders) {
            router.push(
              CUSTOMER_ORDERS_ROUTE,
            );
          }
        }}
      />
    );
  }

  /* ===================================================
     CUSTOMER MOBILE APPEARANCE
  =================================================== */

  function renderMobileAppearance() {
    if (!canManageMobileAppearance) {
      return null;
    }

    return (
      <NavigationButton
        key="mobile-appearance"
        label="Mobile Appearance"
        icon={Smartphone}
        active={isAppearanceRoute}
        navigate={() => {
          if (canManageMobileAppearance) {
            router.push(
              MOBILE_APPEARANCE_ROUTE,
            );
          }
        }}
      />
    );
  }

  /* ===================================================
     CUSTOMER ENGAGEMENT
  =================================================== */

  function renderEngagement() {
    if (!ownerAccess) {
      return null;
    }

    return (
      <NavigationButton
        key="customer-engagement"
        label="Customer Engagement"
        icon={Smartphone}
        active={isEngagementRoute}
        navigate={() => {
          if (ownerAccess) {
            router.push(
              CUSTOMER_ENGAGEMENT_ROUTE,
            );
          }
        }}
      />
    );
  }

  /* ===================================================
     MODULE PLACEMENT

     Insert customer orders immediately after
     Sales & Orders.
  =================================================== */

  const hasOrders =
    visibleModules.some(
      item => item.id === 'orders',
    );

  const hasInvoices =
    visibleModules.some(
      item => item.id === 'invoices',
    );

  const hasStaff =
    visibleModules.some(
      item => item.id === 'staff',
    );

  const hasSettings =
    visibleModules.some(
      item => item.id === 'settings',
    );

  return (
    <nav
      className="owner-nav"
      aria-label={label}
    >
      {visibleModules.flatMap(item => {

        /*
         * Use verified delegated invoice access
         * rather than duplicating its entry.
         */

        if (
          livePermissions &&
          item.id === 'invoices'
        ) {
          return [
            renderDelegated('invoices'),
          ];
        }

        const entries = [
          <NavigationButton
            key={item.id}
            label={item.label}
            icon={item.icon}
            active={
              !isDelegatedRoute &&
              active === item.id
            }
            navigate={() =>
              onNavigate(item.id)
            }
          />,
        ];

        /* SALES AND CUSTOMER ORDER MODULES */

        if (item.id === 'orders') {
          return [
            ...entries,

            renderCustomerOrders(),

            renderDelegated('wholesale'),

            renderDelegated('dispatch'),

            !hasInvoices
              ? renderDelegated('invoices')
              : null,
          ];
        }

        /* STAFF MANAGEMENT AND PERMISSIONS */

        if (item.id === 'staff') {
          return [
            ...entries,

            renderDelegated('permissions'),
          ];
        }

        /* SETTINGS AND CUSTOMER SERVICES */

        if (item.id === 'settings') {
          return [
            ...entries,

            renderMobileAppearance(),

            renderEngagement(),
          ];
        }

        return entries;
      })}

      {/* PRESERVE DELEGATED MODULES FOR ROLES
          WITHOUT THE STANDARD SALES MODULE */}

      {!hasOrders && (
        <>
          {renderCustomerOrders()}

          {renderDelegated('wholesale')}

          {renderDelegated('dispatch')}

          {!hasInvoices &&
            renderDelegated('invoices')}
        </>
      )}

      {!hasStaff &&
        renderDelegated('permissions')}

      {!hasSettings && (
        <>
          {renderMobileAppearance()}

          {renderEngagement()}
        </>
      )}
    </nav>
  );
}
