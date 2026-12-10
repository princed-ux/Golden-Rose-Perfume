
import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";

import {
  createClient,
  type SupabaseClient,
} from "@supabase/supabase-js";

import {
  getSupabaseConfig,
} from "@/src/lib/supabase/config";

import {
  callEdge,
  EdgeError,
} from "./edge";

import {
  UUID,
} from "./contracts";

/* =========================================================
   GOLDEN ROSE PERFUME
   VERIFIED DESKTOP MIGRATION REQUEST CONTEXT

   The desktop sends its existing user access token.

   The server independently verifies:
   - Supabase identity
   - Confirmed email
   - Active employee session
   - Owner role
   - Password enrollment state

   No service-role credential is accepted from
   the desktop or returned to the desktop.
   ========================================================= */

interface VerifiedOwner {
  role: "owner";
  userId: string;
  token: string;
  displayName: string;
}

interface MigrationContext {
  owner: VerifiedOwner;
  client: SupabaseClient;
}

const requestContext =
  new AsyncLocalStorage<MigrationContext>();

export class DesktopMigrationAccessError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "DesktopMigrationAccessError";
  }
}

/* Only populated inside a verified gateway request. */

export function currentDesktopMigration() {
  return requestContext.getStore();
}

/* =========================================================
   VALIDATE AUTHORIZATION HEADER
   ========================================================= */

function bearerToken(request: Request) {
  const authorization =
    request.headers.get("authorization") ?? "";

  if (authorization.length > 16000) {
    throw new DesktopMigrationAccessError(
      "Invalid authorization header.",
      401,
    );
  }

  const match =
    /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i
      .exec(authorization);

  if (!match) {
    throw new DesktopMigrationAccessError(
      "Sign in with your Golden Rose owner account.",
      401,
    );
  }

  return match[1];
}

/* =========================================================
   SERVER-SIDE OWNER VERIFICATION
   ========================================================= */

async function verifyOwner(
  request: Request,
): Promise<MigrationContext> {
  const token = bearerToken(request);

  const {
    url,
    publishableKey,
  } = getSupabaseConfig();

  const client = createClient(
    url,
    publishableKey,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },

      global: {
        headers: {
          Authorization: `Bearer ${token}`,
        },

        fetch: (input, init) =>
          fetch(input, {
            ...init,
            cache: "no-store",
            redirect: "error",
            signal: init?.signal
              ? AbortSignal.any([
                  init.signal,
                  AbortSignal.timeout(20000),
                ])
              : AbortSignal.timeout(20000),
          }),
      },
    },
  );

  try {
    const [
      identity,
      employee,
      password,
    ] = await Promise.all([
      client.auth.getUser(token),

      callEdge<{
        isStaff: boolean;
        role?: string;
      }>("staff-session", { token }),

      client.rpc("gr_employee_password_state"),
    ]);

    if (identity.error) {
      throw new DesktopMigrationAccessError(
        "Your owner session could not be verified.",
        identity.error.status === 403
          ? 403
          : identity.error.status === 401 ||
            identity.error.status === 400
            ? 401
            : 503,
      );
    }

    const user = identity.data.user;

    if (
      !user ||
      !UUID.test(user.id) ||
      !user.email_confirmed_at ||
      user.is_anonymous
    ) {
      throw new DesktopMigrationAccessError(
        "An active, verified owner identity is required.",
        403,
      );
    }

    if (
      employee.isStaff !== true ||
      employee.role !== "owner"
    ) {
      throw new DesktopMigrationAccessError(
        "Only the active business owner can perform data imports.",
        403,
      );
    }

    if (
      password.error ||
      typeof password.data !== "string" ||
      password.data === "store_unavailable"
    ) {
      throw new DesktopMigrationAccessError(
        "Employee credential verification is temporarily unavailable.",
        503,
      );
    }

    if (password.data !== "none") {
      throw new DesktopMigrationAccessError(
        "Complete your employee password setup or sign in again.",
        403,
      );
    }

    const names = [
      "full_name",
      "name",
      "display_name",
      "first_name",
    ].map(key => user.user_metadata?.[key]);

    const displayName =
      names.find(
        (name): name is string =>
          typeof name === "string" &&
          Boolean(name.trim()),
      )?.trim().slice(0, 100) ?? "";

    return {
      client,
      owner: {
        role: "owner",
        userId: user.id,
        token,
        displayName,
      },
    };

  } catch (error) {
    if (error instanceof DesktopMigrationAccessError) {
      throw error;
    }

    if (
      error instanceof EdgeError &&
      [401, 403].includes(error.status)
    ) {
      throw new DesktopMigrationAccessError(
        "Your owner session is no longer authorized.",
        error.status,
      );
    }

    throw new DesktopMigrationAccessError(
      "Owner verification is temporarily unavailable.",
      503,
    );
  }
}

/* =========================================================
   EXECUTE A VERIFIED MIGRATION REQUEST

   AsyncLocalStorage isolates concurrent requests.

   Never populate this context from unverified claims
   or client-supplied employee identifiers.
   ========================================================= */

export async function withDesktopMigration<T>(
  request: Request,
  operation: () => Promise<T>,
): Promise<T> {
  const verified =
    await verifyOwner(request);

  return requestContext.run(
    verified,
    operation,
  );
}
 