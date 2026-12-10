
'use client';

import {
  useEffect,
  useSyncExternalStore,
} from 'react';

import {
  BAG_KEY,
  MAX_BAG_LINES,
  mergeBagLines,
  parseBag,
  type BagLine,
} from '@/src/lib/customer/bag';

import {
  loadCustomerBag,
  mergeCustomerBag,
  saveBagQuantity,
} from '@/app/account/shopping-actions';

import {
  createClient,
} from '@/src/lib/supabase/client';

/* =====================================================
   GOLDEN ROSE — SHARED SHOPPING BAG
===================================================== */

const BAG_EVENT =
  'golden-rose-bag-updated';

const ACCOUNT_EVENT_KEY =
  BAG_KEY + ':sync';

type BagState =
  Awaited<ReturnType<typeof loadCustomerBag>>;

type Snapshot = {
  state: BagState | null;
  lines: BagLine[];
  pending: boolean;
  error: string;
};

const initial: Snapshot = {
  state: null,
  lines: [],
  pending: false,
  error: '',
};

let snapshot = initial;

let fallback = '';
let storageUnavailable = false;

let epoch = 0;
let loading: Promise<void> | null = null;

let saving = false;
let refreshRequested = false;
let lastRoute: string | null = null;

const listeners =
  new Set<() => void>();

let stopListening:
  (() => void) | undefined;


/* =====================================================
   SHARED SNAPSHOT AND LOCAL STORAGE
===================================================== */

function publish(next: Snapshot) {
  snapshot = next;

  listeners.forEach(
    notify => notify(),
  );
}

function readGuest(): string {
  if (storageUnavailable) {
    return fallback;
  }

  try {
    return localStorage.getItem(BAG_KEY) ?? '';
  } catch {
    return fallback;
  }
}

function writeGuest(lines: BagLine[]) {
  fallback = JSON.stringify(lines);

  try {
    localStorage.setItem(
      BAG_KEY,
      fallback,
    );

    storageUnavailable = false;

  } catch {
    storageUnavailable = true;
  }

  window.dispatchEvent(
    new Event(BAG_EVENT),
  );
}

function accountId(
  state: BagState | null,
): string | null {
  return (
    state?.status === 'account' ||
    state?.status === 'device'
  )
    ? state.account
    : null;
}

function deviceLines(
  account: string,
): BagLine[] {
  try {
    return parseBag(
      localStorage.getItem(
        BAG_KEY + ':' + account,
      ),
      1000,
    );
  } catch {
    return [];
  }
}

function linesFor(
  state: BagState,
): BagLine[] {
  if (state.status === 'account') {
    return state.lines;
  }

  if (state.status === 'device') {
    return deviceLines(state.account);
  }

  return state.status === 'guest'
    ? parseBag(readGuest())
    : [];
}

function invalidate() {
  epoch++;

  publish(initial);
}

/* =====================================================
   DELETED ACCOUNT CLEANUP
===================================================== */

export function clearDeletedAccountBag(
  id: string,
) {
  try {
    localStorage.removeItem(
      BAG_KEY + ':' + id,
    );
  } catch {
    // Browser storage may be disabled.
  }

  if (accountId(snapshot.state) === id) {
    invalidate();
  }

  window.dispatchEvent(
    new Event(BAG_EVENT),
  );
}

/* =====================================================
   ACCOUNT AND GUEST BAG SYNCHRONIZATION

   One merge at a time.

   Never consume the guest bag until its
   account merge has succeeded.
===================================================== */

async function syncBag(
  expectedEpoch: number,
): Promise<BagState> {
  let result = await loadCustomerBag();

  if (
    expectedEpoch !== epoch ||
    (
      result.status !== 'account' &&
      result.status !== 'device'
    )
  ) {
    return result;
  }

  const guestRaw = readGuest();
  const guest = parseBag(guestRaw);

  const account = result.account;
  const key = BAG_KEY + ':' + account;

  let deviceRaw: string | null = null;

  try {
    deviceRaw = localStorage.getItem(key);
  } catch {
    // Account storage can still be used.
  }

  const combined = mergeBagLines(
    parseBag(deviceRaw, 1000),
    guest,
  );

  if (result.status === 'device') {
    if (guest.length) {
      localStorage.setItem(
        key,
        JSON.stringify(combined),
      );

      if (
        expectedEpoch === epoch &&
        readGuest() === guestRaw
      ) {
        writeGuest([]);
      }
    }

    return result;
  }

  for (
    let offset = 0;
    offset < combined.length;
    offset += MAX_BAG_LINES
  ) {
    if (expectedEpoch !== epoch) {
      return { status: 'error' };
    }

    result = await mergeCustomerBag(
      JSON.stringify(
        combined.slice(
          offset,
          offset + MAX_BAG_LINES,
        ),
      ),
      account,
    );

    if (
      result.status !== 'account' ||
      result.account !== account
    ) {
      return { status: 'error' };
    }
  }

  if (expectedEpoch !== epoch) {
    return result;
  }

  try {
    if (
      deviceRaw &&
      localStorage.getItem(key) === deviceRaw
    ) {
      localStorage.removeItem(key);
    }
  } catch {
    // Retain unsynced storage.
  }

  if (
    guest.length &&
    readGuest() === guestRaw
  ) {
    writeGuest([]);
  }

  return result;
}

/* =====================================================
   SINGLE-FLIGHT BAG REFRESH

   Header, product and cart components share
   the same server request.
===================================================== */

export function refreshShoppingBag():
  Promise<void> {
  if (saving) {
    refreshRequested = true;

    return Promise.resolve();
  }

  if (loading) {
    return loading;
  }

  const expectedEpoch = epoch;

  loading = syncBag(expectedEpoch)
    .then(
      result => {
        if (expectedEpoch !== epoch) {
          return;
        }

        publish({
          state: result,
          lines: linesFor(result),
          pending: false,
          error: '',
        });
      },

      () => {
        if (expectedEpoch === epoch) {
          publish({
            state: {
              status: 'error',
            },
            lines: [],
            pending: false,
            error:
              'Your shopping bag could not be synced.',
          });
        }
      },
    )
    .finally(() => {
      loading = null;

      if (refreshRequested) {
        refreshRequested = false;

        void refreshShoppingBag();
      }
    });

  return loading;
}

/* =====================================================
   ROUTE AND SESSION TRANSITIONS

   Revalidate the authenticated identity after
   navigation, especially after sign-in/out.
===================================================== */

export function recheckShoppingBag(
  pathname: string,
) {
  if (pathname === lastRoute) {
    return;
  }

  const previous = lastRoute;

  lastRoute = pathname;

  const authRoute =
    /^\/account\/(login|register|forgot-password|verify-recovery|reset-password)$/
      .test(pathname);

  const previousAuth =
    previous !== null &&
    /^\/account\/(login|register|forgot-password|verify-recovery|reset-password)$/
      .test(previous);

  if (
    (authRoute || previousAuth) &&
    previous !== null
  ) {
    invalidate();

    if (loading || saving) {
      refreshRequested = true;
    }
  }

  if (loading) {
    return;
  }

  void refreshShoppingBag();
}

/* =====================================================
   SHARED SUBSCRIPTION

   Observe browser storage, account changes
   and cross-tab shopping bag updates.
===================================================== */

function subscribe(
  notify: () => void,
) {
  listeners.add(notify);

  if (listeners.size === 1) {

    const onStorage = (
      event: StorageEvent,
    ) => {
      const state = snapshot.state;

      if (
        state?.status === 'guest' &&
        (
          event.key === BAG_KEY ||
          event.key === null
        )
      ) {
        storageUnavailable = false;

        publish({
          ...snapshot,
          lines: parseBag(readGuest()),
        });

      } else if (
        state?.status === 'device' &&
        (
          event.key ===
            BAG_KEY + ':' + state.account ||
          event.key === null
        )
      ) {
        publish({
          ...snapshot,
          lines: deviceLines(state.account),
        });

      } else if (
        event.key === ACCOUNT_EVENT_KEY ||
        event.key === BAG_KEY ||
        event.key === null
      ) {
        if (loading || saving) {
          refreshRequested = true;
        } else {
          void refreshShoppingBag();
        }
      }
    };

    const onFocus = () => {
      void refreshShoppingBag();
    };

    window.addEventListener(
      'storage',
      onStorage,
    );

    window.addEventListener(
      'focus',
      onFocus,
    );

    let unsubscribeAuth:
      (() => void) | undefined;

    try {
      const {
        data: {
          subscription,
        },
      } = createClient()
        .auth
        .onAuthStateChange(
          (event, session) => {

            if (
              event !== 'SIGNED_IN' &&
              event !== 'SIGNED_OUT' &&
              event !== 'INITIAL_SESSION'
            ) {
              return;
            }

            const nextId =
              session?.user.id ?? null;

            const state =
              snapshot.state;

            if (
              state &&
              accountId(state) === nextId &&
              state.status !== 'error'
            ) {
              return;
            }

            invalidate();

            if (loading || saving) {
              refreshRequested = true;
            }

            /*
             * Do not make a Supabase request
             * inside its auth callback.
             */

            window.setTimeout(() => {
              if (listeners.size) {
                void refreshShoppingBag();
              }
            }, 0);
          },
        );

      unsubscribeAuth = () =>
        subscription.unsubscribe();

    } catch {
      // Server actions remain authoritative.
    }

    stopListening = () => {
      window.removeEventListener(
        'storage',
        onStorage,
      );

      window.removeEventListener(
        'focus',
        onFocus,
      );

      unsubscribeAuth?.();
    };
  }

  return () => {
    listeners.delete(notify);

    if (!listeners.size) {
      stopListening?.();

      stopListening = undefined;
    }
  };
}

/* =====================================================
   UPDATE SHOPPING BAG

   Optimistic account updates change the
   header count and bag total immediately.

   Failed saves restore the previous state.
===================================================== */

async function update(
  change: (
    current: BagLine[],
  ) => BagLine[],

  variantId: string,
): Promise<boolean> {
  if (saving) {
    return false;
  }

  const expectedEpoch = epoch;

  if (loading) {
    await loading;
  }

  if (
    expectedEpoch !== epoch ||
    saving
  ) {
    return false;
  }

  const state = snapshot.state;

  if (
    !state ||
    state.status === 'error'
  ) {
    return false;
  }

  const current =
    state.status === 'guest'

      ? parseBag(readGuest())

      : state.status === 'device'

        ? deviceLines(state.account)

        : snapshot.lines;

  const next = change(current);

  if (
    next === current ||
    JSON.stringify(next) ===
      JSON.stringify(current)
  ) {
    return false;
  }

  /* GUEST SHOPPING BAG */

  if (state.status === 'guest') {
    writeGuest(next);

    publish({
      state,
      lines: next,
      pending: false,
      error: '',
    });

    return true;
  }

  /* ACCOUNT-SCOPED DEVICE FALLBACK */

  if (state.status === 'device') {
    try {
      localStorage.setItem(
        BAG_KEY + ':' + state.account,
        JSON.stringify(next),
      );

      publish({
        state,
        lines: next,
        pending: false,
        error: '',
      });

      window.dispatchEvent(
        new Event(BAG_EVENT),
      );

      return true;

    } catch {
      publish({
        ...snapshot,
        error:
          'This device could not save your bag. Try again.',
      });

      return false;
    }
  }

  /* AUTHENTICATED ACCOUNT BAG */

  saving = true;

  publish({
    state,
    lines: next,
    pending: true,
    error: '',
  });

  try {
    const result =
      await saveBagQuantity(
        variantId,

        next.find(
          line =>
            line.variantId === variantId,
        )?.quantity ?? 0,

        state.account,
      );

    if (expectedEpoch !== epoch) {
      return false;
    }

    if (
      result.status !== 'account' ||
      result.account !== state.account
    ) {
      if (
        result.status === 'guest' ||
        (
          result.status === 'account' &&
          result.account !== state.account
        )
      ) {
        invalidate();

        refreshRequested = true;

        return false;
      }

      throw new Error(
        'Bag update failed',
      );
    }

    publish({
      state: result,
      lines: result.lines,
      pending: false,
      error: '',
    });

    try {
      localStorage.setItem(
        ACCOUNT_EVENT_KEY,
        String(Date.now()) +
          ':' +
          Math.random(),
      );
    } catch {
      // Cross-tab notification is optional.
    }

    window.dispatchEvent(
      new Event(BAG_EVENT),
    );

    return true;

  } catch {

    if (expectedEpoch === epoch) {
      publish({
        state,
        lines: current,
        pending: false,
        error:
          'Your bag could not be updated. Try again.',
      });
    }

    return false;

  } finally {

    saving = false;

    if (refreshRequested) {
      refreshRequested = false;

      void refreshShoppingBag();
    }
  }
}

/* =====================================================
   RETRY AND PUBLIC HOOK
===================================================== */

function retry() {
  invalidate();

  if (loading || saving) {
    refreshRequested = true;
  } else {
    void refreshShoppingBag();
  }
}

const getSnapshot =
  () => snapshot;

const getServerSnapshot =
  () => initial;

export function useShoppingBag() {
  const current =
    useSyncExternalStore(
      subscribe,
      getSnapshot,
      getServerSnapshot,
    );

  useEffect(() => {
    if (!snapshot.state) {
      void refreshShoppingBag();
    }
  }, []);

  return {
    ready:
      current.state !== null,

    unavailable:
      current.state?.status === 'error',

    deviceOnly:
      current.state?.status === 'device',

    signedIn:
      accountId(current.state) !== null,

    lines:
      current.lines,

    pending:
      current.pending,

    error:
      current.error,

    update,
    retry,
  };
}
