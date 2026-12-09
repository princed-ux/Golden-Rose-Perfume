
'use client';

import {
  useEffect,
  useState,
  useSyncExternalStore,
  useTransition,
  type ReactNode,
} from 'react';

import {
  Moon,
  Monitor,
  Sun,
} from 'lucide-react';

import {
  normalizeTheme,
  type Theme,
} from '../lib/customer/preferences';

import {
  saveCustomerAppearance,
} from '@/app/account/appearance-action';

export const THEME_STORAGE_KEY =
  'golden-rose-theme';

export { normalizeTheme };
export type { Theme };

const THEME_CHANGE_EVENT =
  'golden-rose-theme-updated';

/*
 * Retain an in-memory preference if browser storage
 * is temporarily unavailable.
 */
let memoryPreference: Theme | null = null;

/* =====================================================
   VALIDATED BROWSER THEME PREFERENCE

   Distinguish a missing preference from an explicitly
   selected system appearance.

   This distinction prevents authentication from
   replacing the user's current appearance.
===================================================== */

function isTheme(value: unknown): value is Theme {
  return (
    value === 'light' ||
    value === 'dark' ||
    value === 'system'
  );
}

function readLocalPreference(): Theme | null {
  try {
    const stored = window.localStorage.getItem(
      THEME_STORAGE_KEY,
    );

    if (isTheme(stored)) {
      return stored;
    }

    return memoryPreference;

  } catch {
    return memoryPreference;
  }
}

function getThemeSnapshot(): Theme {
  return readLocalPreference() ?? 'system';
}

function getServerSnapshot(): Theme {
  return 'system';
}

/* =====================================================
   SHARED THEME SUBSCRIPTION

   All customer website pages observe the same
   preference.

   Support changes in the current browser tab and
   changes made from another browser tab.
===================================================== */

function subscribeToTheme(onChange: () => void) {
  function onStorage(event: StorageEvent) {
    if (
      event.key === THEME_STORAGE_KEY ||
      event.key === null
    ) {
      onChange();
    }
  }

  window.addEventListener(
    'storage',
    onStorage,
  );

  window.addEventListener(
    THEME_CHANGE_EVENT,
    onChange,
  );

  return () => {
    window.removeEventListener(
      'storage',
      onStorage,
    );

    window.removeEventListener(
      THEME_CHANGE_EVENT,
      onChange,
    );
  };
}

export function useThemePreference(): Theme {
  return useSyncExternalStore(
    subscribeToTheme,
    getThemeSnapshot,
    getServerSnapshot,
  );
}

/* =====================================================
   SET APPEARANCE PREFERENCE

   Theme changes take effect immediately.

   Keep the in-memory value when localStorage cannot
   be accessed.
===================================================== */

export function setThemePreference(value: Theme) {
  const next = normalizeTheme(value);

  try {
    window.localStorage.setItem(
      THEME_STORAGE_KEY,
      next,
    );

    memoryPreference = null;

  } catch {
    memoryPreference = next;
  }

  window.dispatchEvent(
    new Event(THEME_CHANGE_EVENT),
  );
}

/* =====================================================
   ACCOUNT APPEARANCE SYNCHRONIZATION

   IMPORTANT:

   Do not overwrite a preference already selected
   on this browser.

   Example:
     Browser preference: light
     Saved account preference: dark

   Completing password recovery must not suddenly
   change the current browser to dark mode.

   A new browser with no local preference can adopt
   the account's saved appearance.
===================================================== */

export function SyncAccountAppearance({
  appearance,
}: {
  appearance: Theme;
}) {
  useEffect(() => {
    const existing = readLocalPreference();

    if (existing !== null) {
      return;
    }

    setThemePreference(
      normalizeTheme(appearance),
    );
  }, [appearance]);

  return null;
}

/* =====================================================
   ROOT WEBSITE THEME PROVIDER

   Preserve the existing CSS variable architecture.

   Website screens, forms, toasts, account pages
   and storefront components inherit one theme.
===================================================== */

export default function ThemeProvider({
  children,
}: {
  children: ReactNode;
}) {
  const theme = useThemePreference();

  return (
    <div
      className="gr-theme-root"
      data-theme={theme}
    >
      {children}
    </div>
  );
}

/* =====================================================
   AVAILABLE APPEARANCE OPTIONS
===================================================== */

const preferences = [
  {
    value: 'light',
    label: 'Light',
    description:
      'Warm ivory and champagne.',
    Icon: Sun,
  },

  {
    value: 'dark',
    label: 'Dark',
    description:
      'Deep espresso and soft gold.',
    Icon: Moon,
  },

  {
    value: 'system',
    label: 'System',
    description:
      'Match your device appearance.',
    Icon: Monitor,
  },
] as const;

/* =====================================================
   CUSTOMER APPEARANCE SETTINGS

   Preserve account-level preference saving.

   The selected appearance is also applied to the
   current browser after successful persistence.

   An unsuccessful save must not falsely report
   that the account preference was updated.
===================================================== */

export function CustomerThemePreference({
  appearance,
}: {
  appearance: Theme;
}) {
  const currentTheme = useThemePreference();

  const [savedTheme, setSavedTheme] =
    useState(appearance);

  const [error, setError] =
    useState(false);

  const [saved, setSaved] =
    useState(false);

  const [pending, startTransition] =
    useTransition();

  function chooseTheme(value: Theme) {
    if (pending) return;

    setError(false);
    setSaved(false);

    startTransition(async () => {
      const success =
        await saveCustomerAppearance(value)
          .catch(() => false);

      if (!success) {
        setError(true);
        return;
      }

      setSavedTheme(value);
      setThemePreference(value);
      setSaved(true);
    });
  }

  return (
    <fieldset
      className="grc-theme-picker"
      disabled={pending}
      aria-busy={pending}
    >
      <legend className="grc-theme-picker__title">
        Website appearance
      </legend>

      <p className="grc-theme-picker__description">
        Choose how Golden Rose looks on this
        device. Your selection is also saved to
        your account.
      </p>

      <div className="grc-theme-picker__grid">
        {preferences.map(({
          value,
          label,
          description,
          Icon,
        }) => (
          <label
            key={value}
            className="grc-theme-option"
            data-selected={currentTheme === value}
          >
            <input
              type="radio"
              name="golden-rose-appearance"
              value={value}
              checked={currentTheme === value}
              onChange={() => chooseTheme(value)}
            />

            <span className="grc-theme-option__icon">
              <Icon
                size={22}
                strokeWidth={1.5}
              />
            </span>

            <strong>{label}</strong>

            <small>{description}</small>

            <span
              aria-hidden="true"
              className="grc-theme-option__check"
            />
          </label>
        ))}
      </div>

      {currentTheme !== savedTheme &&
        !pending &&
        !error && (
          <p className="mt-3 text-xs">
            This browser is using its own
            appearance preference.
          </p>
        )}

      {pending && (
        <p role="status">
          Saving appearance…
        </p>
      )}

      {saved && !pending && (
        <p
          role="status"
          style={{
            color: 'var(--gr-theme-success)',
          }}
        >
          Your appearance has been saved.
        </p>
      )}

      {error && (
        <p
          role="alert"
          style={{
            color: 'var(--gr-theme-danger)',
          }}
        >
          Your appearance could not be saved.
          Please try again.
        </p>
      )}
    </fieldset>
  );
}
