
import {
  ApiError,
  type DesktopApi,
  type StaffIdentity,
} from "./api";

export type MigrationKind =
  | "catalogue"
  | "odoo";

export const MAX_MIGRATION_FILE =
  4_000_000;

const APPROVED_WORKSPACES = new Set([
  "https://goldenroseperfume.com.ng",
  "https://www.goldenroseperfume.com.ng",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
]);

/* =========================================================
   GOLDEN ROSE NATIVE MIGRATION TRANSPORT

   Existing Supabase user session only.

   Never send service-role keys or refresh tokens.
   Never place an access token in a URL.
   ========================================================= */

export async function migrationRequest<T>(
  api: DesktopApi,
  staff: StaffIdentity,
  kind: MigrationKind,
  query: Record<string, string> = {},
  body?: FormData | object,
  signal?: AbortSignal,
): Promise<T> {
  if (staff.role !== "owner") {
    throw new ApiError(
      "Owner access is required.",
      403,
    );
  }

  if (
    kind !== "catalogue" &&
    kind !== "odoo"
  ) {
    throw new ApiError(
      "Unknown migration service.",
      400,
    );
  }

  const workspace =
    new URL(api.config.workspaceUrl);

  if (
    !APPROVED_WORKSPACES.has(
      workspace.origin,
    ) ||
    workspace.username ||
    workspace.password
  ) {
    throw new ApiError(
      "The configured website is not an approved Golden Rose migration destination.",
      403,
    );
  }

  const endpoint =
    new URL(
      "/api/desktop/migration",
      workspace.origin,
    );

  endpoint.searchParams.set(
    "kind",
    kind,
  );

  for (
    const [key, value]
    of Object.entries(query)
  ) {
    if (
      kind === "catalogue" &&
      ["job", "workflow"].includes(key)
    ) {
      endpoint.searchParams.set(
        key,
        value,
      );
    }
  }

  const {
    data: { session },
    error,
  } = await api.auth.auth.getSession();

  if (
    error ||
    !session?.access_token ||
    session.user.id !== staff.id
  ) {
    throw new ApiError(
      "Your active owner session is required.",
      401,
    );
  }

  const headers =
    new Headers({
      Authorization:
        `Bearer ${session.access_token}`,

      Accept:
        "application/json",
    });

  const isForm =
    body instanceof FormData;

  if (body && !isForm) {
    headers.set(
      "Content-Type",
      "application/json",
    );
  }

  const timeout =
    AbortSignal.timeout(180000);

  const requestSignal = signal
    ? AbortSignal.any([
        timeout,
        signal,
      ])
    : timeout;

  let response: Response;

  try {
    response = await fetch(
      endpoint,
      {
        method:
          body ? "POST" : "GET",

        headers,

        body: isForm
          ? body
          : body
            ? JSON.stringify(body)
            : undefined,

        credentials:
          "omit",

        cache:
          "no-store",

        redirect:
          "error",

        referrerPolicy:
          "no-referrer",

        signal:
          requestSignal,
      },
    );

  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }

    throw new ApiError(
      body
        ? "The server could not confirm the request. Check migration history before retrying."
        : "Unable to reach the migration gateway. Check the connection and deployed website.",
      503,
    );
  }

  const result: unknown =
    await response.json().catch(
      () => null,
    );

  if (
    !response.ok ||
    !result ||
    typeof result !== "object" ||
    Array.isArray(result)
  ) {
    const message =
      result &&
      typeof result === "object" &&
      "error" in result &&
      typeof result.error === "string"
        ? result.error.slice(0, 300)
        : "The migration gateway returned an invalid response.";

    throw new ApiError(
      message,
      response.status,
    );
  }

  return result as T;
}

export function validateMigrationFile(
  file: File,
) {
  if (
    !file.size ||
    file.size > MAX_MIGRATION_FILE ||
    !/\.(csv|xlsx|json|zip)$/i.test(
      file.name,
    )
  ) {
    throw new Error(
      "Choose a non-empty CSV, XLSX, JSON or ZIP file up to 4 MB.",
    );
  }
}
