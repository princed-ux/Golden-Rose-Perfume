
import { useState } from "react";

import {
  Database,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
} from "lucide-react";

import type {
  DesktopApi,
  StaffIdentity,
} from "./api";

import {
  DesktopDataManagement as DataManagementCore,
} from "./DataManagementWorkspaceCore";

import {
  NativeMigrationWorkspace,
} from "./NativeMigrationWorkspace";

import "./stock-workspace.css";

/* =========================================================
   GOLDEN ROSE PERFUME
   COMPLETE DATA MANAGEMENT WORKSPACE

   Native catalogue import.
   Native historical sales migration.
   Native catalogue CSV and JSON exports.

   Preserve the existing secure website
   fallback and export implementation.
   ========================================================= */

interface Props {
  api: DesktopApi;
  staff: StaffIdentity;
}

export function DesktopDataManagement(
  props: Props,
) {
  return (
    <DataManagementContent
      key={`${props.staff.id}:${props.staff.role}`}
      {...props}
    />
  );
}

function DataManagementContent({
  api,
  staff,
}: Props) {
  const [nativeOpen, setNativeOpen] =
    useState(false);

  const owner =
    staff.role === "owner";

  return (
    <section className="gs-workspace">
      {owner && (
        <>
          <section className="gs-panel">
            <div className="gs-section-heading">
              <div>
                <h3>
                  <Database size={21} />

                  Native migration centre
                </h3>

                <p className="gs-muted">
                  Import catalogue files and
                  stage historical Odoo sales
                  directly inside the desktop
                  application.
                </p>
              </div>

              <button
                type="button"
                className="gd-primary"
                aria-expanded={nativeOpen}
                aria-controls="gd-native-migration"
                onClick={() =>
                  setNativeOpen(
                    current => !current,
                  )
                }
              >
                {nativeOpen ? (
                  <>
                    <ChevronUp size={17} />

                    Hide native migration
                  </>
                ) : (
                  <>
                    <ChevronDown size={17} />

                    Open native migration
                  </>
                )}
              </button>
            </div>

            <div className="gs-actions">
              <ShieldCheck size={16} />

              <span className="gs-muted">
                Owner-only access.
                Existing protected server
                migration services.
              </span>
            </div>
          </section>

          {nativeOpen && (
            <section id="gd-native-migration">
              <NativeMigrationWorkspace
                api={api}
                staff={staff}
              />
            </section>
          )}
        </>
      )}

      {/*
       * Preserve the existing native exports
       * and browser fallback.
       *
       * Non-owner employees retain only their
       * authorized catalogue export controls.
       */}

      <DataManagementCore
        api={api}
        staff={staff}
      />
    </section>
  );
}
