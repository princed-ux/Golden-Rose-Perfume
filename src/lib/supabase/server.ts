
import "server-only";

import {
  createServerClient,
} from "@supabase/ssr";

import {
  cookies,
} from "next/headers";

import {
  getSupabaseConfig,
} from "./config";

import {
  currentDesktopMigration,
} from "@/src/lib/golden-rose/desktop-migration-context";

/* =========================================================
   GOLDEN ROSE PERFUME
   SERVER-SIDE SUPABASE CLIENT

   Supported contexts:
   1. Existing website cookie-based authentication.
   2. Independently verified desktop migration requests.

   The desktop context never falls back to browser
   cookies or accepts an unverified access token.
   ========================================================= */

export async function createClient() {
  const desktop =
    currentDesktopMigration();

  if (desktop) {
    return desktop.client;
  }

  const {
    url,
    publishableKey,
  } = getSupabaseConfig();

  const cookieStore =
    await cookies();

  return createServerClient(
    url,
    publishableKey,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },

        setAll(cookiesToSet) {
          try {
            for (
              const {
                name,
                value,
                options,
              } of cookiesToSet
            ) {
              cookieStore.set(
                name,
                value,
                options,
              );
            }
          } catch {
            /*
             * Server Components have read-only
             * cookies. Refresh sessions in the
             * existing authentication proxy.
             */
          }
        },
      },
    },
  );
}
