
import "server-only";

import {
  connection,
} from "next/server";

import {
  DesktopMigrationAccessError,
  withDesktopMigration,
} from "@/src/lib/golden-rose/desktop-migration-context";

import {
  GET as catalogueGET,
  POST as cataloguePOST,
} from "@/app/workspace/migration/api/service";

import {
  GET as odooGET,
  POST as odooPOST,
} from "@/app/workspace/migration/odoo-sales/api/service";

/* =========================================================
   GOLDEN ROSE PERFUME
   NATIVE DESKTOP MIGRATION GATEWAY

   Fixed supported destinations:
   - catalogue
   - odoo

   Authentication:
   - Existing employee access token
   - Independently verified owner identity
   - Active employee session
   - Password enrollment verification

   Never forward arbitrary URLs or request headers.
   ========================================================= */

const ALLOWED_ORIGINS = new Set([
  "golden-rose://desktop",
  "http://127.0.0.1:1420",
  "http://localhost:1420",
]);

const MAX_REQUEST_BYTES =
  4_096_000;

type MigrationKind =
  | "catalogue"
  | "odoo";

function originOf(
  request: Request,
) {
  const origin =
    request.headers.get("origin");

  return origin &&
    ALLOWED_ORIGINS.has(origin)
    ? origin
    : null;
}

function responseHeaders(
  origin: string | null,
) {
  const headers = new Headers({
    "Cache-Control":
      "private, no-store, max-age=0",

    "X-Content-Type-Options":
      "nosniff",

    "Referrer-Policy":
      "no-referrer",

    "Vary":
      "Origin",
  });

  if (origin) {
    headers.set(
      "Access-Control-Allow-Origin",
      origin,
    );

    headers.set(
      "Access-Control-Allow-Methods",
      "GET, POST, OPTIONS",
    );

    headers.set(
      "Access-Control-Allow-Headers",
      "Authorization, Content-Type",
    );

    headers.set(
      "Access-Control-Max-Age",
      "600",
    );
  }

  return headers;
}

function reply(
  origin: string | null,
  data: object,
  status = 200,
) {
  return Response.json(data, {
    status,
    headers:
      responseHeaders(origin),
  });
}

function kindOf(
  request: Request,
): MigrationKind | null {
  const kind = new URL(
    request.url,
  ).searchParams.get("kind");

  return kind === "catalogue" ||
    kind === "odoo"
    ? kind
    : null;
}

/* =========================================================
   CORS PREFLIGHT

   Origin approval is not authentication.
   Every actual GET or POST still requires
   independent owner verification.
   ========================================================= */

export async function OPTIONS(
  request: Request,
) {
  const origin =
    originOf(request);

  if (!origin) {
    return reply(
      null,
      {
        error:
          "Desktop origin is not authorized.",
      },
      403,
    );
  }

  const method =
    request.headers.get(
      "access-control-request-method",
    );

  if (
    method &&
    method !== "GET" &&
    method !== "POST"
  ) {
    return reply(
      origin,
      {
        error:
          "Unsupported migration method.",
      },
      405,
    );
  }

  const requestedHeaders =
    request.headers
      .get(
        "access-control-request-headers",
      )
      ?.split(",")
      .map(value =>
        value.trim().toLowerCase(),
      )
      .filter(Boolean) ?? [];

  if (
    requestedHeaders.some(
      name =>
        name !== "authorization" &&
        name !== "content-type",
    )
  ) {
    return reply(
      origin,
      {
        error:
          "Unsupported migration headers.",
      },
      403,
    );
  }

  return new Response(null, {
    status: 204,
    headers:
      responseHeaders(origin),
  });
}

/* =========================================================
   INTERNAL SERVICE REQUEST

   This is constructed only after the owner
   has been verified by withDesktopMigration.

   The incoming browser cookies, origin,
   forwarded headers and Authorization header
   are not passed into the internal request.

   The original service receives its verified
   identity from the server-side request context.
   ========================================================= */

function serviceRequest(
  request: Request,
  kind: MigrationKind,
) {
  const incoming =
    new URL(request.url);

  const path =
    kind === "catalogue"
      ? "/workspace/migration/api"
      : "/workspace/migration/odoo-sales/api";

  const target =
    new URL(
      path,
      incoming.origin,
    );

  if (kind === "catalogue") {
    for (const key of ["job", "workflow"]) {
      const value =
        incoming.searchParams.get(key);

      if (value !== null) {
        target.searchParams.set(
          key,
          value,
        );
      }
    }
  }

  const headers =
    new Headers();

  for (
    const name of [
      "content-type",
      "content-length",
    ]
  ) {
    const value =
      request.headers.get(name);

    if (value !== null) {
      headers.set(
        name,
        value,
      );
    }
  }

  const options:
    RequestInit & { duplex?: "half" } = {
      method: request.method,
      headers,
      signal: request.signal,
    };

  if (request.method === "POST") {
    options.body = request.body;
    options.duplex = "half";
  }

  return new Request(
    target,
    options,
  );
}

/* =========================================================
   SAFE SERVICE RESPONSE
   ========================================================= */

function serviceResponse(
  origin: string,
  result: Response,
) {
  const headers =
    responseHeaders(origin);

  headers.set(
    "Content-Type",
    result.headers.get("content-type") ??
      "application/json; charset=utf-8",
  );

  return new Response(
    result.body,
    {
      status: result.status,
      headers,
    },
  );
}

/* =========================================================
   AUTHENTICATED REQUEST EXECUTION
   ========================================================= */

async function execute(
  request: Request,
) {
  await connection();

  const origin =
    originOf(request);

  if (!origin) {
    return reply(
      null,
      {
        error:
          "Desktop origin is not authorized.",
      },
      403,
    );
  }

  const kind =
    kindOf(request);

  if (!kind) {
    return reply(
      origin,
      {
        error:
          "Unknown migration destination.",
      },
      400,
    );
  }

  if (request.method === "POST") {
    const length =
      request.headers.get(
        "content-length",
      );

    if (
      length !== null &&
      (
        !/^\d+$/.test(length) ||
        Number(length) >
          MAX_REQUEST_BYTES
      )
    ) {
      return reply(
        origin,
        {
          error:
            "Choose an import file up to 4 MB.",
        },
        413,
      );
    }

    const contentType =
      request.headers.get(
        "content-type",
      ) ?? "";

    const multipart =
      contentType.startsWith(
        "multipart/form-data;",
      );

    const json =
      contentType.startsWith(
        "application/json",
      );

    if (
      !multipart &&
      !(kind === "catalogue" && json)
    ) {
      return reply(
        origin,
        {
          error:
            "Unsupported import request format.",
        },
        415,
      );
    }
  }

  try {
    const result =
      await withDesktopMigration(
        request,

        async () => {
          const internal =
            serviceRequest(
              request,
              kind,
            );

          if (kind === "catalogue") {
            return request.method === "GET"
              ? catalogueGET(internal)
              : cataloguePOST(internal);
          }

          return request.method === "GET"
            ? odooGET()
            : odooPOST(internal);
        },
      );

    return serviceResponse(
      origin,
      result,
    );

  } catch (error) {
    if (
      error instanceof
        DesktopMigrationAccessError
    ) {
      return reply(
        origin,
        {
          error: error.message,
        },
        error.status,
      );
    }

    return reply(
      origin,
      {
        error:
          "The migration service could not confirm this operation. Check import history before retrying.",
      },
      503,
    );
  }
}

export async function GET(
  request: Request,
) {
  return execute(request);
}

export async function POST(
  request: Request,
) {
  return execute(request);
}
