import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import {
  ArrowRight,
  Eye,
  EyeOff,
  ShieldCheck,
} from "lucide-react";

import {
  createDesktopApi,
  type Access,
  type DesktopApi,
} from "./api";

import { readConfig } from "./config";

import {
  newPasswordError,
  NEW_PASSWORD_HINT,
} from "../../../src/lib/customer/auth-policy";

import {
  DesktopWorkspace,
} from "./DesktopWorkspaceCore";

/* =========================================================
   GOLDEN ROSE PERFUME — DESKTOP APPLICATION

   Staff and owners only.
   All authentication remains independently verified
   against the existing Golden Rose backend.
   ========================================================= */

function setup():
  | {
      api: DesktopApi;
      error?: never;
    }
  | {
      api?: never;
      error: string;
    } {
  try {
    return {
      api: createDesktopApi(
        readConfig(import.meta.env),
      ),
    };

  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "Desktop configuration is missing.",
    };
  }
}

const configured = setup();

/* =========================================================
   APPLICATION SESSION CONTROLLER
   ========================================================= */

export function App() {
  const [access, setAccess] =
    useState<Access | null>(null);

  const [checking, setChecking] =
    useState(true);

  const [error, setError] =
    useState(configured.error ?? "");

  const sequence = useRef(0);

  const invalidateVerification = useCallback(() => {
    sequence.current += 1;
  }, []);

  /*
   * Access is never inferred from local user metadata.
   * The existing verified staff-session API determines
   * the employee's active business membership and role.
   */

  const verify = useCallback(async () => {
    if (!configured.api) {
      setChecking(false);
      return;
    }

    const run = ++sequence.current;

    try {
      const {
        data: { session },
      } = await configured.api.auth.auth.getSession();

      const next = session
        ? await configured.api.verify()
        : null;

      if (run === sequence.current) {
        setAccess(next);
        setError("");
      }

    } catch (issue) {
      if (run === sequence.current) {
        setAccess(null);

        setError(
          issue instanceof Error
            ? issue.message
            : "Staff access could not be checked.",
        );
      }

    } finally {
      if (run === sequence.current) {
        setChecking(false);
      }
    }
  }, []);

  /* =======================================================
     SESSION RESTORATION AND ACCESS REFRESH
     ======================================================= */

  useEffect(() => {
    const initialCheck = window.setTimeout(
      () => void verify(),
      0,
    );

    if (!configured.api) {
      return () => clearTimeout(initialCheck);
    }

    /*
     * Schedule verification outside the Supabase Auth
     * callback to avoid locking session refresh.
     */

    const {
      data: { subscription },
    } =
      configured.api.auth.auth.onAuthStateChange(() => {
        window.setTimeout(
          () => void verify(),
          0,
        );
      });

    const interval = window.setInterval(
      () => void verify(),
      60_000,
    );

    const focused = () => void verify();

    window.addEventListener("focus", focused);

    return () => {
      clearTimeout(initialCheck);
      subscription.unsubscribe();
      clearInterval(interval);
      window.removeEventListener("focus", focused);

      /*
       * Ignore responses belonging to a previous
       * application lifecycle.
       */

      invalidateVerification();
    };
  }, [verify, invalidateVerification]);

  /* =======================================================
     SIGN OUT
     ======================================================= */

  async function logout() {
    if (!configured.api) {
      return;
    }

    const { error: issue } =
      await configured.api.auth.auth.signOut({
        scope: "local",
      });

    if (issue) {
      setError(
        "Sign-out could not be confirmed. Retry before leaving this device.",
      );

      return;
    }

    ++sequence.current;

    setAccess(null);
    setError("");
  }

  /* =======================================================
     INITIAL LOADING
     ======================================================= */

  if (checking) {
    return (
      <main className="loading-screen">
        <img
          src="/golden-rose-logo.png"
          alt="Golden Rose Perfume"
        />

        <p role="status">
          Verifying your staff session…
        </p>
      </main>
    );
  }

  /* =======================================================
     UNAUTHENTICATED STAFF LOGIN

     No customer registration or customer storefront.
     ======================================================= */

  if (!access || !configured.api) {
    return (
      <Login
        api={configured.api}
        onSignedIn={verify}
        error={error}
      />
    );
  }

  /* =======================================================
     TEMPORARY PASSWORD ENROLLMENT
     ======================================================= */

  if (access.kind === "enrollment") {
    return (
      <PasswordEnrollment
        api={configured.api}
        email={access.email}
        logout={logout}
        onChanged={() => {
          setAccess(null);

          setError(
            "Password changed. Sign in again with your new password.",
          );
        }}
      />
    );
  }

  /* =======================================================
     AUTHORIZED DESKTOP WORKSPACE

     Reinitialize the workspace if an employee's identity
     or assigned role changes.
     ======================================================= */

  return (
    <DesktopWorkspace
      key={`${access.staff.id}:${access.staff.role}`}
      api={configured.api}
      staff={access.staff}
      logout={logout}
      error={error}
    />
  );
}

/* =========================================================
   STAFF LOGIN INTERFACE
   ========================================================= */

function Login({
  api,
  onSignedIn,
  error,
}: {
  api?: DesktopApi;
  onSignedIn: () => Promise<void>;
  error: string;
}) {
  const [show, setShow] =
    useState(false);

  const [pending, setPending] =
    useState(false);

  const [message, setMessage] =
    useState("");

  async function login(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (!api || pending) {
      return;
    }

    const form = new FormData(
      event.currentTarget,
    );

    setPending(true);
    setMessage("");

    try {
      const { error: issue } =
        await api.auth.auth.signInWithPassword({
          email: String(form.get("email")).trim(),
          password: String(form.get("password")),
        });

      if (issue) {
        throw new Error(
          issue.status === 429
            ? "Too many attempts. Please wait before trying again."

            : issue.code === "email_not_confirmed"
              ? "Confirm your work email before signing in."

              : "Your work email or password was not accepted.",
        );
      }

      /*
       * A valid customer account must not receive
       * desktop access merely because authentication
       * succeeded. The staff verification follows.
       */

      await onSignedIn();

    } catch (issue) {
      setMessage(
        issue instanceof Error
          ? issue.message
          : "Sign-in could not reach Golden Rose.",
      );

    } finally {
      setPending(false);
    }
  }

  return (
    <main className="login-layout">

      {/* BRAND EXPERIENCE */}

      <section className="login-brand">
        <img
          src="/golden-rose-logo.png"
          alt="Golden Rose Perfume — Beauty of Fragrance"
        />

        <div>
          <span className="eyebrow">
            Golden Rose retail
          </span>

          <h1>
            A beautiful day
            <br />
            for business.
          </h1>

          <p>
            Your store, your team, one connected inventory.
          </p>
        </div>

        <span className="brand-caption">
          Golden Rose Perfume · Staff application
        </span>
      </section>

      {/* SECURE STAFF SIGN-IN */}

      <section className="login-form">
        <div className="login-card">
          <ShieldCheck
            size={30}
            className="gold"
          />

          <span className="eyebrow">
            Welcome to work
          </span>

          <h2>Staff sign in</h2>

          <p>
            Use your individual work account to open
            your authorized workspace.
          </p>

          <form
            onSubmit={login}
            aria-busy={pending}
          >
            <fieldset disabled={pending || !api}>

              <label>
                Work email

                <input
                  name="email"
                  type="email"
                  autoComplete="username"
                  maxLength={254}
                  required
                  autoFocus
                />
              </label>

              <label>
                Password

                <span className="password-input">
                  <input
                    name="password"
                    type={show ? "text" : "password"}
                    autoComplete="current-password"
                    maxLength={256}
                    required
                  />

                  <button
                    type="button"
                    aria-label={
                      show
                        ? "Hide password"
                        : "Show password"
                    }
                    aria-pressed={show}
                    onClick={() =>
                      setShow(value => !value)
                    }
                  >
                    {show
                      ? <EyeOff size={19} />
                      : <Eye size={19} />}
                  </button>
                </span>
              </label>

              {(message || error) && (
                <p
                  className="notice error"
                  role="alert"
                >
                  {message || error}
                </p>
              )}

              <button
                className="primary"
                type="submit"
              >
                {pending
                  ? "Verifying access…"
                  : "Sign in"}

                <ArrowRight size={18} />
              </button>
            </fieldset>
          </form>

          <p className="fine-print">
            This application is restricted to authorized
            Golden Rose staff and business owners.
            Accounts are managed by the business owner.
            Contact the owner if your access or temporary
            password needs attention.
          </p>
        </div>
      </section>
    </main>
  );
}

/* =========================================================
   EMPLOYEE PASSWORD ENROLLMENT

   Employees must complete the existing server-controlled
   password enrollment workflow before accessing the
   business workspace.
   ========================================================= */

function PasswordEnrollment({
  api,
  email,
  logout,
  onChanged,
}: {
  api: DesktopApi;
  email: string;
  logout: () => Promise<void>;
  onChanged: () => void;
}) {
  const [busy, setBusy] =
    useState(false);

  const [error, setError] =
    useState("");

  async function change(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (busy) {
      return;
    }

    const form = new FormData(
      event.currentTarget,
    );

    const next = String(
      form.get("password"),
    );

    const confirmation = String(
      form.get("confirmation"),
    );

    const invalid = newPasswordError(
      next,
      confirmation,
    );

    if (invalid) {
      setError(invalid);
      return;
    }

    setBusy(true);
    setError("");

    try {
      await api.replacePassword(
        String(form.get("currentPassword")),
        next,
        confirmation,
      );

      onChanged();

    } catch (issue) {
      setError(
        issue instanceof Error
          ? issue.message
          : "Password setup could not be completed.",
      );

    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="enrollment">
      <section className="panel">
        <img
          className="compact-logo"
          src="/golden-rose-logo.png"
          alt="Golden Rose Perfume"
        />

        <h1>Set your own password</h1>

        <p>{email}</p>

        <p>
          Replace the temporary password before
          opening the business workspace.
        </p>

        <form onSubmit={change}>
          <fieldset disabled={busy}>

            <label>
              Current temporary password

              <input
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>

            <label>
              New password

              <input
                name="password"
                type="password"
                minLength={8}
                autoComplete="new-password"
                required
              />
            </label>

            <label>
              Confirm new password

              <input
                name="confirmation"
                type="password"
                minLength={8}
                autoComplete="new-password"
                required
              />
            </label>

            <small>
              {NEW_PASSWORD_HINT}
            </small>

            {error && (
              <p
                className="notice error"
                role="alert"
              >
                {error}
              </p>
            )}

            <button
              className="primary"
              type="submit"
            >
              {busy
                ? "Updating…"
                : "Change password"}
            </button>
          </fieldset>
        </form>

        <button
          className="text-button"
          disabled={busy}
          onClick={() => void logout()}
        >
          Sign out
        </button>
      </section>
    </main>
  );
}