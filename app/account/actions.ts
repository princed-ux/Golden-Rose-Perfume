
'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';

import {
  createClient as createSupabaseClient,
} from '@supabase/supabase-js';

import {
  createClient,
} from '@/src/lib/supabase/server';

import {
  getSupabaseConfig,
} from '@/src/lib/supabase/config';

import {
  issueRecoveryProof,
  RECOVERY_MAX_AGE_SECONDS,
  recoverySigningKey,
  validRecoveryProof,
} from '@/src/lib/customer/recovery-proof';

import {
  RECOVERY_CODE_PATTERN,
  RECOVERY_COOKIE,
  newPasswordError,
  resolveAuthOrigin,
  validEmail,
  type AuthResult,
  type CustomerAuthMode,
} from '@/src/lib/customer/auth-policy';

/* =====================================================
   GOLDEN ROSE — CUSTOMER AUTHENTICATION
===================================================== */

const RECOVERY_EMAIL_COOKIE =
  'gr-recovery-email';

const RECOVERY_EMAIL_MAX_AGE =
  15 * 60;

const failure = (
  message: string,
): AuthResult => ({
  message,
  error: true,
});

/*
 * Never log passwords, email addresses,
 * recovery codes or session credentials.
 */

function logAuthFailure(
  operation: string,
  error: {
    status?: number;
    code?: string;
    name?: string;
  } | null,
) {
  console.error(
    '[Golden Rose auth]',
    operation,
    {
      status: error?.status ?? null,
      code:
        error?.code ??
        'missing_session_or_transport',
      type: error?.name ?? 'unknown',
    },
  );
}

function field(
  form: FormData,
  key: string,
) {
  const value = form.get(key);

  return typeof value === 'string'
    ? value
    : '';
}

async function callbackUrl(
  mode?: 'confirm' | 'recovery',
) {
  const origin = resolveAuthOrigin(
    process.env.NEXT_PUBLIC_SITE_URL,
    (await headers()).get('host'),
  );

  if (!origin) return null;

  const url = new URL(
    '/auth/callback',
    origin,
  );

  if (mode) {
    url.searchParams.set(
      'mode',
      mode,
    );
  }

  return url.toString();
}

/* =====================================================
   CUSTOMER AUTHENTICATION ACTION
===================================================== */

export async function submitCustomerAuth(
  mode: CustomerAuthMode,
  _: AuthResult,
  form: FormData,
): Promise<AuthResult> {
  if (
    ![
      'login',
      'register',
      'forgot-password',
      'verify-recovery',
      'reset-password',
    ].includes(mode)
  ) {
    return failure(
      'This sign-in request is invalid.',
    );
  }

  const email =
    field(form, 'email')
      .trim()
      .toLowerCase();

  const password =
    field(form, 'password');

  if (
    mode !== 'reset-password' &&
    !validEmail(email)
  ) {
    return failure(
      'Enter a valid email address.',
    );
  }

  if (
    mode === 'login' &&
    (
      !password ||
      password.length > 256
    )
  ) {
    return failure(
      'Enter your password.',
    );
  }

  if (
    mode === 'register' ||
    mode === 'reset-password'
  ) {
    const passwordError =
      newPasswordError(
        password,
        field(form, 'confirmPassword'),
      );

    if (passwordError) {
      return failure(passwordError);
    }
  }

  let destination =
    '/account/dashboard';

  try {
    const supabase =
      await createClient();

    /* CUSTOMER LOGIN */

    if (mode === 'login') {
      const { data, error } =
        await supabase.auth.signInWithPassword({
          email,
          password,
        });

      if (error || !data.session) {
        logAuthFailure(
          'customer_password_sign_in',
          error,
        );

        if (
          error?.code ===
          'email_not_confirmed'
        ) {
          return failure(
            'Check your email to confirm your account before signing in.',
          );
        }

        if (error?.status === 429) {
          return failure(
            'Too many sign-in attempts. Wait and try again.',
          );
        }

        if (!error?.status) {
          return failure(
            'Could not connect to Golden Rose sign-in. Check your internet connection and try again.',
          );
        }

        if (error.status >= 500) {
          return failure(
            'Golden Rose sign-in is having a service issue. Please try again shortly.',
          );
        }

        return failure(
          'Your email or password was not accepted.',
        );
      }

      const store = await cookies();

      store.delete(RECOVERY_COOKIE);
      store.delete(RECOVERY_EMAIL_COOKIE);

      destination =
        '/account/dashboard?notice=signed-in';
    }

    /* CUSTOMER REGISTRATION */

    else if (mode === 'register') {
      const emailRedirectTo =
        await callbackUrl('confirm');

      if (!emailRedirectTo) {
        return failure(
          'Account registration is unavailable on this website address.',
        );
      }

      const name =
        field(form, 'name').trim();

      if (name.length > 120) {
        return failure(
          'Use at most 120 characters for your name.',
        );
      }

      const { data, error } =
        await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo,
            data: name
              ? { full_name: name }
              : undefined,
          },
        });

      if (error) {
        logAuthFailure(
          'customer_registration',
          error,
        );

        if (
          error.code === 'user_already_exists' ||
          error.code === 'email_exists'
        ) {
          return {
            message:
              'If a confirmation is needed, check your inbox. You can also sign in or request a password reset.',
          };
        }

        if (
          error.code === 'weak_password'
        ) {
          return failure(
            'Choose a stronger password.',
          );
        }

        return failure(
          'Registration could not be completed. Try again or request a password reset if you already have an account.',
        );
      }

      if (!data.session) {
        return {
          message:
            'Check your inbox for the confirmation link, then sign in.',
        };
      }

      const store = await cookies();

      store.delete(RECOVERY_COOKIE);
      store.delete(RECOVERY_EMAIL_COOKIE);
    }

    /* =================================================
       STEP 1 — REQUEST PASSWORD RECOVERY

       Automatically open the verification screen.
       Do not disclose whether an account exists.
    ================================================= */

    else if (mode === 'forgot-password') {
      const redirectTo =
        await callbackUrl('recovery');

      if (!redirectTo) {
        return failure(
          'Password recovery is unavailable on this website address.',
        );
      }

      /*
       * Do not initiate a recovery process if
       * the server cannot securely complete it.
       */

      if (!recoverySigningKey()) {
        logAuthFailure(
          'recovery_signing_key_unavailable',
          null,
        );

        return failure(
          'Password recovery is temporarily unavailable. Please contact Golden Rose support.',
        );
      }

      const { error } =
        await supabase.auth.resetPasswordForEmail(
          email,
          { redirectTo },
        );

      if (
        error &&
        error.code !== 'user_not_found'
      ) {
        logAuthFailure(
          'request_customer_recovery',
          error,
        );

        return failure(
          error.status === 429
            ? 'Wait before requesting another reset email.'
            : 'The reset email could not be requested. Try again later.',
        );
      }

      const store = await cookies();

      store.delete(RECOVERY_COOKIE);

      /*
       * Keep the email out of the URL and
       * browser history.
       *
       * This cookie is not authorization.
       * Supabase must still verify the OTP.
       */

      store.set(
        RECOVERY_EMAIL_COOKIE,
        email,
        {
          httpOnly: true,
          secure: redirectTo.startsWith('https:'),
          sameSite: 'lax',
          path: '/',
          maxAge: RECOVERY_EMAIL_MAX_AGE,
        },
      );

      destination =
        '/account/verify-recovery';
    }

    /* =================================================
       STEP 2 — VERIFY EXACTLY SIX DIGITS
    ================================================= */

    else if (mode === 'verify-recovery') {
      const token =
        field(form, 'code').trim();

      if (!RECOVERY_CODE_PATTERN.test(token)) {
        return failure(
          'Enter the six-digit code from your email.',
        );
      }

      const callback =
        await callbackUrl('recovery');

      const key =
        recoverySigningKey();

      if (!callback || !key) {
        return failure(
          'Password recovery is temporarily unavailable.',
        );
      }

      const { data, error } =
        await supabase.auth.verifyOtp({
          email,
          token,
          type: 'recovery',
        });

      if (error?.status === 429) {
        return failure(
          'Too many attempts. Wait and try again.',
        );
      }

      if (error || !data.session) {
        logAuthFailure(
          'verify_customer_recovery',
          error,
        );

        return failure(
          'The code is invalid or expired. Check the latest email or request a new code.',
        );
      }

      const claims =
        await supabase.auth.getClaims();

      const sessionId =
        claims.data?.claims.session_id;

      const proof =
        !claims.error &&
        typeof sessionId === 'string' &&
        data.user &&
        data.user.id === claims.data?.claims.sub

          ? issueRecoveryProof(
              data.user,
              sessionId,
              key,
            )

          : null;

      if (!proof) {
        return failure(
          'The reset session could not be verified. Request a new reset email.',
        );
      }

      const store =
        await cookies();

      store.set(
        RECOVERY_COOKIE,
        proof,
        {
          httpOnly: true,
          secure: callback.startsWith('https:'),
          sameSite: 'lax',
          path: '/',
          maxAge: RECOVERY_MAX_AGE_SECONDS,
        },
      );

      store.delete(
        RECOVERY_EMAIL_COOKIE,
      );

      destination =
        '/account/reset-password';
    }

    /* =================================================
       STEP 3 — SAVE NEW PASSWORD

       A regular signed-in session alone must
       never authorize this recovery action.
    ================================================= */

    else {
      const store =
        await cookies();

      const key =
        recoverySigningKey();

      const marker =
        store.get(RECOVERY_COOKIE)?.value;

      if (!key || !marker) {
        return failure(
          'This reset session expired. Request a new password reset email.',
        );
      }

      const [claims, identity] =
        await Promise.all([
          supabase.auth.getClaims(),
          supabase.auth.getUser(),
        ]);

      const sessionId =
        claims.data?.claims.session_id;

      const user =
        identity.data.user;

      if (
        claims.error ||
        identity.error ||
        typeof sessionId !== 'string' ||
        !user ||
        user.id !== claims.data?.claims.sub ||
        !validRecoveryProof(
          marker,
          user,
          sessionId,
          key,
        )
      ) {
        return failure(
          'This reset session expired. Request a new password reset email.',
        );
      }

      const { error } =
        await supabase.auth.updateUser({
          password,
        });

      if (error) {
        logAuthFailure(
          'update_recovered_password',
          error,
        );

        return failure(
          error.code === 'weak_password'
            ? 'Choose a stronger password.'
            : 'Your password could not be updated. Request a new reset email and try again.',
        );
      }

      store.delete(RECOVERY_COOKIE);
      store.delete(RECOVERY_EMAIL_COOKIE);

      destination =
        '/account/dashboard?notice=password-updated';
    }

  } catch (error) {
    console.error(
      '[Golden Rose auth] customer action exception',
      {
        type:
          error instanceof Error
            ? error.name
            : 'unknown',
      },
    );

    return failure(
      'Account services are temporarily unavailable. Check your connection and try again.',
    );
  }

  /*
   * Next.js redirect throws a navigation signal.
   * Keep it outside the try/catch.
   */

  redirect(destination);
}

/* =====================================================
   CUSTOMER SIGN OUT
===================================================== */

export async function signOutCustomer():
  Promise<AuthResult> {
  try {
    const supabase =
      await createClient();

    const { error } =
      await supabase.auth.signOut({
        scope: 'local',
      });

    if (error) {
      return failure(
        'Sign-out could not be confirmed. Try again.',
      );
    }

    const store =
      await cookies();

    store.delete(RECOVERY_COOKIE);
    store.delete(RECOVERY_EMAIL_COOKIE);

  } catch {
    return failure(
      'Sign-out could not be confirmed. Try again.',
    );
  }

  redirect(
    '/account/login?notice=signed-out',
  );
}

/* =====================================================
   CUSTOMER SELF-SERVICE ACCOUNT DELETION

   Preserve existing password confirmation,
   identity checks and backend authorization.
===================================================== */

export async function deleteCustomerAccount(
  _: AuthResult,
  form: FormData,
): Promise<
  AuthResult & {
    deletedId?: string;
  }
> {
  const confirmation =
    field(form, 'confirmation');

  if (
    confirmation !== 'DELETE MY ACCOUNT'
  ) {
    return failure(
      'Type DELETE MY ACCOUNT to confirm.',
    );
  }

  const password =
    field(form, 'password');

  if (
    !password ||
    password.length > 256
  ) {
    return failure(
      'Enter your current password.',
    );
  }

  try {
    const session =
      await createClient();

    const identity =
      await session.auth.getUser();

    const user =
      identity.data.user;

    if (
      identity.error ||
      !user?.email ||
      !user.email_confirmed_at ||
      user.is_anonymous
    ) {
      return failure(
        'Sign in with your verified customer email before deleting your account.',
      );
    }

    const { url, publishableKey } =
      getSupabaseConfig();

    const verification =
      createSupabaseClient(
        url,
        publishableKey,
        {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        },
      );

    const { data, error } =
      await verification.auth.signInWithPassword({
        email: user.email,
        password,
      });

    if (error?.status === 429) {
      return failure(
        'Too many attempts. Wait before trying again.',
      );
    }

    if (
      error ||
      !data.session ||
      data.user?.id !== user.id
    ) {
      return failure(
        'Your password could not be verified. Reset it by email if you need to establish a password.',
      );
    }

    const result =
      await verification.rpc(
        'gr_customer_delete_account',
        {
          p_confirmation:
            confirmation,
        },
      );

    if (
      result.error ||
      result.data?.deleted !== true
    ) {
      await verification.auth
        .signOut({ scope: 'local' })
        .catch(() => null);

      if (result.error?.code === '42501') {
        return failure(
          'This account cannot be deleted through customer settings. Contact Golden Rose for help.',
        );
      }

      if (result.error?.code === '55000') {
        return failure(
          'Golden Rose must review records attached to this account. Contact the store for help.',
        );
      }

      return failure(
        'Account deletion could not be confirmed. Contact Golden Rose if the problem continues.',
      );
    }

    await session.auth
      .signOut({ scope: 'local' })
      .catch(() => null);

    const store =
      await cookies();

    store.delete(RECOVERY_COOKIE);
    store.delete(RECOVERY_EMAIL_COOKIE);

    return {
      message:
        'Your customer account was deleted.',
      deletedId:
        user.id,
    };

  } catch {
    return failure(
      'Account services are temporarily unavailable. Try again shortly.',
    );
  }
}