
import {
  Suspense,
  type ReactNode,
} from 'react';

import Link from 'next/link';

import { redirect } from 'next/navigation';

import {
  Sparkles,
  ArrowRight,
} from 'lucide-react';

import {
  getStaffAccess,
} from '@/src/lib/golden-rose/staff';

import {
  delegatedNavigation,
} from '@/src/domain/workspace-delegation';

import {
  WorkspaceShell,
} from '@/src/components/workspace/workspace-shell';

import {
  WorkspaceNavigationAccess,
} from '@/src/components/workspace/workspace-navigation';

import {
  FloatingCalculator,
} from '@/src/components/workspace/floating-calculator';

import {
  OwnerWholesaleFinancePanel,
} from '@/src/components/workspace/wholesale-finance-panel';

import {
  StaffAccessUnavailable,
} from '@/src/components/workspace/access-unavailable';

import {
  SignedInToast,
} from '@/src/components/auth-toast';

import {
  loadMyPermissions,
} from './permissions/actions';

import './page.css';

/* =====================================================
   GOLDEN ROSE — BUSINESS WORKSPACE
===================================================== */

interface WorkspaceLayoutProps {
  children: ReactNode;
}

export default function WorkspaceLayout({
  children,
}: WorkspaceLayoutProps) {
  return (
    <Suspense
      fallback={
        <p
          className="container page-spacing"
          role="status"
        >
          Verifying staff access…
        </p>
      }
    >
      <AuthenticatedWorkspace>
        {children}
      </AuthenticatedWorkspace>
    </Suspense>
  );
}

/* =====================================================
   VERIFIED OWNER ASSISTANT SHORTCUT
===================================================== */

function LiveAssistantShortcut() {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gr-border bg-gr-surface p-3 sm:px-4">
      <div className="flex min-w-0 items-center gap-3">
        <Sparkles
          size={21}
          className="shrink-0"
        />

        <div className="min-w-0">
          <p className="text-sm font-semibold">
            Amara business intelligence
          </p>

          <p className="text-xs leading-5 text-gr-muted">
            Ask questions using verified business reports.
          </p>
        </div>
      </div>

      <Link
        href="/workspace/assistant"
        className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-gr-border px-4 py-2 text-sm font-medium"
      >
        Open live Amara

        <ArrowRight size={16} />
      </Link>
    </div>
  );
}

/* =====================================================
   AUTHENTICATED WORKSPACE
===================================================== */

async function AuthenticatedWorkspace({
  children,
}: WorkspaceLayoutProps) {
  const staff =
    await getStaffAccess();

  /* Preserve existing staff enrollment,
     suspension and session protection. */

  if ('reason' in staff) {
    if (staff.reason === 'unavailable') {
      return <StaffAccessUnavailable />;
    }

    if (staff.reason === 'password') {
      redirect('/staff/change-password');
    }

    redirect(
      '/staff/login?reason=' +
      staff.reason,
    );
  }

  const {
    role,
    displayName,
    userId,
  } = staff;

  const isOwner =
    role === 'owner';

  /* =================================================
     VERIFIED INDIVIDUAL PERMISSIONS
  ================================================= */

  const access =
    await loadMyPermissions();

  const additionalModules =
    delegatedNavigation(
      {
        userId,
        role,
      },

      access.ok
        ? access.data
        : null,
    );

  const liveAssistantAllowed =
    isOwner &&
    access.ok &&
    access.data.userId === userId &&
    access.data.role === 'owner' &&
    access.data.assistantAllowed === true;

  /* =================================================
     EXISTING BUSINESS SHELL
  ================================================= */

  return (
    <WorkspaceNavigationAccess
      modules={additionalModules}
    >
      <WorkspaceShell
        staffRole={role}
        displayName={displayName}
      >
        <Suspense fallback={null}>
          <SignedInToast
            destination="workspace"
          />
        </Suspense>

        {liveAssistantAllowed && (
          <LiveAssistantShortcut />
        )}

        {children}

        {isOwner && (
          <Suspense fallback={null}>
            <OwnerWholesaleFinancePanel
              key={userId}
            />
          </Suspense>
        )}
      </WorkspaceShell>

      {/* Preserve the existing calculator.
          Its state is scoped to the staff identity. */}

      <FloatingCalculator
        key={userId}
        staffId={userId}
      />
    </WorkspaceNavigationAccess>
  );
}