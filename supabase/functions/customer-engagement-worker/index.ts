import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

const sendUrl =
  'https://exp.host/--/api/v2/push/send';

const receiptsUrl =
  'https://exp.host/--/api/v2/push/getReceipts';

type Job = {
  id: string;
  token: string;
  campaignId: string;
  title: string;
  body: string;
};

type Receipt = {
  id: string;
  ticket: string;
};

type ExpoResult = {
  status?: string;
  id?: string;
  details?: {
    error?: string;
  };
};

Deno.serve(async request => {
  if (request.method !== 'POST') {
    return Response.json(
      { ok: false },
      { status: 405 },
    );
  }

  const offered =
    request.headers.get(
      'x-engagement-worker-secret',
    ) ?? '';

  if (
    offered.length < 32 ||
    offered.length > 1024
  ) {
    return Response.json(
      { ok: false },
      { status: 401 },
    );
  }

  const accessToken =
    Deno.env.get('EXPO_ACCESS_TOKEN');

  const url =
    Deno.env.get('SUPABASE_URL');

  const key =
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!url || !key) {
    return Response.json(
      { ok: false },
      { status: 503 },
    );
  }

  const db = createClient(
    url,
    key,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    },
  );

  // Vault is the single source of truth for
  // the worker secret.
  //
  // Only the server role can call this
  // authorization RPC.

  try {
    const authorization =
      await db.rpc(
        'gr_engagement_worker_authorize',
        {
          p_secret: offered,
        },
      ).abortSignal(
        AbortSignal.timeout(5000),
      );

    if (authorization.error) {
      return Response.json(
        { ok: false },
        { status: 503 },
      );
    }

    if (authorization.data !== true) {
      return Response.json(
        { ok: false },
        { status: 401 },
      );
    }

  } catch {
    return Response.json(
      { ok: false },
      { status: 503 },
    );
  }

  const call = async (
    action: string,

    input: Record<string, unknown> = {},
  ) => {
    const { data, error } =
      await db.rpc(
        'gr_engagement_worker',
        {
          action,
          input,
        },
      );

    if (error) {
      throw new Error(
        'Engagement queue operation failed.',
      );
    }

    return data;
  };

  const result = (
    id: string,

    state: string,

    code?: string,

    ticket?: string,
  ) =>
    call(
      'result',
      {
        id,
        state,
        code,
        ticket,
      },
    );

  const post = (
    endpoint: string,

    value: unknown,
  ) =>
    fetch(
      endpoint,
      {
        method: 'POST',

        headers: {
          'Content-Type': 'application/json',

          Accept: 'application/json',

          ...(accessToken
            ? {
                Authorization:
                  'Bearer ' + accessToken,
              }
            : {}),
        },

        body: JSON.stringify(value),

        signal:
          AbortSignal.timeout(12000),
      },
    );

  try {
    // Scheduled inbox publishing remains available
    // while push transport is disabled.

    if (
      Deno.env.get(
        'ENGAGEMENT_PUSH_ENABLED',
      ) !== 'true'
    ) {
      await call('publish');

      return Response.json({
        ok: true,
        push: 'disabled',
      });
    }

    const jobs =
      await call('claim') as Job[];

    if (jobs.length) {
      const response =
        await post(
          sendUrl,

          jobs.map(job => ({
            to: job.token,

            title: job.title,

            body: job.body,

            channelId:
              'golden-rose-updates',

            data: {
              target: 'customer-inbox',

              campaignId:
                job.campaignId,
            },

            ttl: 3600,
          })),
        ).catch(() => null);

      const payload =
        response?.ok
          ? await response.json()
              .catch(() => null)
          : null;

      const tickets:
        ExpoResult[] | null =
          Array.isArray(payload?.data) &&
          payload.data.length === jobs.length

            ? payload.data

            : null;

      // Once transmission may have begun,
      // do not resend an ambiguous result.

      for (
        const [index, job]
        of jobs.entries()
      ) {
        const ticket =
          tickets?.[index];

        const providerError =
          ticket?.details?.error;

        if (
          response?.status === 429 ||
          providerError ===
            'MessageRateExceeded'
        ) {
          await result(
            job.id,
            'queued',
            'rate_limited',
          );

        } else if (
          ticket?.status === 'ok' &&
          typeof ticket.id === 'string'
        ) {
          await result(
            job.id,
            'accepted',
            undefined,
            ticket.id,
          );

        } else if (
          ticket?.status === 'error' ||
          (
            response &&
            response.status >= 400 &&
            response.status < 500
          )
        ) {
          await result(
            job.id,

            'rejected',

            providerError ??
              'provider_rejected',
          );

        } else {
          await result(
            job.id,

            'uncertain',

            'provider_result_unknown',
          );
        }
      }
    }

    const receipts =
      await call('receipts') as Receipt[];

    if (receipts.length) {
      const response =
        await post(
          receiptsUrl,
          {
            ids: receipts.map(
              row => row.ticket,
            ),
          },
        ).catch(() => null);

      const payload =
        response?.ok
          ? await response.json()
              .catch(() => null)
          : null;

      for (const row of receipts) {
        const receipt:
          ExpoResult | undefined =
            payload?.data?.[row.ticket];

        if (receipt?.status === 'ok') {
          await result(
            row.id,
            'provider_confirmed',
          );

        } else if (
          receipt?.status === 'error'
        ) {
          await result(
            row.id,

            'rejected',

            receipt.details?.error ??
              'receipt_error',
          );

        } else {
          await result(
            row.id,
            'accepted',
          );
        }
      }
    }

    return Response.json({
      ok: true,

      ticketsRequested:
        jobs.length,

      receiptsChecked:
        receipts.length,
    });

  } catch {
    return Response.json(
      {
        ok: false,

        error:
          'Engagement worker could not complete this run.',
      },
      { status: 503 },
    );
  }
});