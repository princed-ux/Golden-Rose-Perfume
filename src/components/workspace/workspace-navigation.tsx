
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

/* =========================================================
   GOLDEN ROSE — WORKSPACE NAVIGATION
========================================================= */

export const MOBILE_APPEARANCE_ROUTE =
  '/workspace/mobile-appearance';
export const CUSTOMER_ENGAGEMENT_ROUTE = '/workspace/customer-engagement';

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

/* =========================================================
   VERIFIED NAVIGATION CONTEXT
========================================================= */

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

/* =========================================================
   WORKSPACE BRANDING
========================================================= */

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

/* =========================================================
   ROUTE MATCHING
========================================================= */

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

/* =========================================================
   NAVIGATION BUTTON
========================================================= */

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

/* =========================================================
   WORKSPACE NAVIGATION
========================================================= */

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
   * In the verified workspace delegation system,
   * permission administration is exclusively
   * assigned to owners.
   *
   * This controls navigation visibility only.
   * The appearance page and database independently
   * verify owner authorization.
   */

  const canManageMobileAppearance =
    livePermissions &&
    authorized.has('permissions');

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

  const isAppearanceRoute =
    matchesRoute(
      pathname,
      MOBILE_APPEARANCE_ROUTE,
    );

  const isDelegatedRoute =
    livePermissions &&
    (
      isAppearanceRoute || matchesRoute(pathname, CUSTOMER_ENGAGEMENT_ROUTE) ||

      delegatedItems.some(item =>
        matchesRoute(pathname, item.href),
      )
    );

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

  function renderEngagement() {
    if (!canManageMobileAppearance) return null;
    return <NavigationButton key="customer-engagement" label="Customer Engagement" icon={Smartphone}
      active={matchesRoute(pathname, CUSTOMER_ENGAGEMENT_ROUTE)} navigate={() => router.push(CUSTOMER_ENGAGEMENT_ROUTE)} />;
  }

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

        if (item.id === 'orders') {
          return [
            ...entries,

            renderDelegated('wholesale'),

            renderDelegated('dispatch'),

            !hasInvoices
              ? renderDelegated('invoices')
              : null,
          ];
        }

        if (item.id === 'staff') {
          return [
            ...entries,

            renderDelegated('permissions'),
          ];
        }

        if (item.id === 'settings') {
          return [
            ...entries,

            renderMobileAppearance(),
            renderEngagement(),
          ];
        }

        return entries;
      })}

      {!hasOrders && (
        <>
          {renderDelegated('wholesale')}

          {renderDelegated('dispatch')}

          {!hasInvoices &&
            renderDelegated('invoices')}
        </>
      )}

      {!hasStaff &&
        renderDelegated('permissions')}

      {!hasSettings &&
        <>{renderMobileAppearance()}{renderEngagement()}</>}
    </nav>
  );
}
