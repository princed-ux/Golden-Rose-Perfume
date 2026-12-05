
import {
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';

import AsyncStorage from
  '@react-native-async-storage/async-storage';

import type {
  PersistStorage,
  StorageValue,
} from 'zustand/middleware';

import {
  MAX_BAG_LINES,
  MAX_QUANTITY,
  useShop,
} from '../components/commerce';

import {
  mergeGuestShopping,
  type ShoppingSnapshot,
} from './shopping-merge';

/* =====================================================
   GOLDEN ROSE — CUSTOMER SHOPPING ISOLATION
===================================================== */

const PREFIX =
  'golden-rose-customer-shop-v2:';

const GUEST_KEY =
  `${PREFIX}guest`;

const STORAGE_VERSION = 0;

type StoredShopping =
  StorageValue<ShoppingSnapshot>;

type GuestOffer = {
  target: string;
  snapshot: ShoppingSnapshot;
};

type ScopeResult = {
  offer: ShoppingSnapshot | null;
};

type ScopeView = {
  key: string | null;

  phase:
    | 'loading'
    | 'ready'
    | 'error';

  offer: ShoppingSnapshot | null;
  choosing: boolean;
  error: string;
  notice: string;
};

/* =====================================================
   SHARED SCOPE CONTROLLER
===================================================== */

let activeKey: string | null = null;

let requestedKey: string | null = null;

let revision = 0;

let writesEnabled = false;

let pendingOffer: GuestOffer | null = null;

let ioTail: Promise<void> =
  Promise.resolve();

let transitionTail: Promise<void> =
  Promise.resolve();

/*
 * Keep unsuccessful storage writes in memory so
 * temporary storage failures do not immediately
 * discard a customer's current selections.
 */
const unsaved =
  new Map<string, StoredShopping>();

let storageWarning = '';

const warningListeners =
  new Set<() => void>();

function setWarning(value: string) {
  if (storageWarning === value) return;

  storageWarning = value;

  for (const listener of warningListeners) {
    listener();
  }
}

function subscribeWarning(
  listener: () => void,
) {
  warningListeners.add(listener);

  return () => {
    warningListeners.delete(listener);
  };
}

function getWarning() {
  return storageWarning;
}

/* =====================================================
   SERIALIZED STORAGE OPERATIONS
===================================================== */

function queueIO<T>(
  operation: () => Promise<T>,
): Promise<T> {
  const result =
    ioTail.then(operation);

  ioTail = result.then(
    () => undefined,
    () => undefined,
  );

  return result;
}

function queueTransition<T>(
  operation: () => Promise<T>,
): Promise<T> {
  const result =
    transitionTail.then(operation);

  transitionTail = result.then(
    () => undefined,
    () => undefined,
  );

  return result;
}

/* =====================================================
   SHOPPING SNAPSHOTS
===================================================== */

function emptyShopping(): ShoppingSnapshot {
  return {
    wishlist: [],
    bag: [],
  };
}

function captureShopping(): ShoppingSnapshot {
  const state = useShop.getState();

  return {
    wishlist:
      state.wishlist.map(item => ({
        ...item,
      })),

    bag:
      state.bag.map(item => ({
        ...item,
      })),
  };
}

function hasItems(
  snapshot: ShoppingSnapshot,
) {
  return (
    snapshot.bag.length > 0 ||
    snapshot.wishlist.length > 0
  );
}

/* =====================================================
   STORAGE VALIDATION

   Zustand's existing persist configuration exposes
   its persisted state as unknown.

   Validate that state before converting it to
   the account-specific shopping snapshot.
===================================================== */

function validateStoredShopping(
  value: unknown,
): StoredShopping {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    throw new Error(
      'Invalid shopping storage.',
    );
  }

  const stored =
    value as Partial<StoredShopping>;

  if (
    !stored.state ||
    typeof stored.state !== 'object' ||
    Array.isArray(stored.state) ||
    !Array.isArray(stored.state.wishlist) ||
    !Array.isArray(stored.state.bag) ||
    (
      stored.version !== undefined &&
      stored.version !== STORAGE_VERSION
    )
  ) {
    throw new Error(
      'Unsupported shopping storage.',
    );
  }

  /*
   * The existing commerce store performs its own
   * UUID, quantity, name and duplicate validation
   * when it rehydrates this data.
   */
  return stored as StoredShopping;
}

function parseStoredShopping(
  raw: string,
): StoredShopping {
  const value: unknown =
    JSON.parse(raw);

  return validateStoredShopping(
    value,
  );
}

/* =====================================================
   PERSIST SHOPPING SNAPSHOTS
===================================================== */

async function saveStoredShopping(
  key: string,
  value: StoredShopping,
) {
  const serialized =
    JSON.stringify(value);

  return queueIO(async () => {
    try {
      await AsyncStorage.setItem(
        key,
        serialized,
      );

      unsaved.delete(key);

      if (activeKey === key) {
        setWarning('');
      }
    } catch (issue) {
      unsaved.set(key, value);

      if (activeKey === key) {
        setWarning(
          'Some shopping changes could not be saved on this device.',
        );
      }

      throw issue;
    }
  });
}

function saveSnapshot(
  key: string,
  snapshot: ShoppingSnapshot,
) {
  return saveStoredShopping(
    key,

    {
      state: snapshot,
      version: STORAGE_VERSION,
    },
  );
}

/* =====================================================
   ACCOUNT-SCOPED ZUSTAND STORAGE

   Existing commerce actions are preserved.

   Only their persistence destination changes.

   IMPORTANT:
   The existing useShop store expects a persistence
   adapter typed as PersistStorage<unknown>.

   Using PersistStorage<ShoppingSnapshot> directly
   causes the TypeScript errors at setOptions().

   Incoming unknown values are validated before
   being written to customer-specific storage.
===================================================== */

const scopedStorage:
  PersistStorage<unknown> = {

  /* ===================================================
     READ CUSTOMER SHOPPING DATA
  =================================================== */

  getItem: name =>
    queueIO(async () => {
      const pending =
        unsaved.get(name);

      if (pending) {
        return pending;
      }

      const raw =
        await AsyncStorage.getItem(name);

      return raw === null
        ? null
        : parseStoredShopping(raw);
    }),

  /* ===================================================
     SAVE CUSTOMER SHOPPING DATA
  =================================================== */

  setItem: async (name, value) => {
    /*
     * Do not persist intermediate empty states
     * or write data into a different account
     * while an identity transition is underway.
     */

    if (
      !writesEnabled ||
      name !== activeKey
    ) {
      return;
    }

    try {
      /*
       * Validate the unknown persisted value
       * received from the existing Zustand store.
       *
       * This preserves strict TypeScript checking
       * without using any or suppressing errors.
       */

      const validated =
        validateStoredShopping(
          value,
        );

      await saveStoredShopping(
        name,
        validated,
      );
    } catch {
      /*
       * Storage write failures are retained in
       * the unsaved snapshot map by the existing
       * saveStoredShopping() implementation.
       *
       * Invalid persisted values are rejected
       * rather than being written to storage.
       */

      if (activeKey === name) {
        setWarning(
          'Some shopping changes could not be saved on this device.',
        );
      }
    }
  },

  /* ===================================================
     REMOVE CUSTOMER SHOPPING DATA
  =================================================== */

  removeItem: name =>
    queueIO(async () => {
      if (
        !writesEnabled ||
        name !== activeKey
      ) {
        return;
      }

      await AsyncStorage.removeItem(
        name,
      );

      unsaved.delete(name);
    }),
};

/* =====================================================
   ACCOUNT IDENTITY
===================================================== */

function shoppingKey(
  customerId: string | null,
) {
  return customerId
    ? `${PREFIX}customer:${customerId}`
    : GUEST_KEY;
}

function getOffer(
  target: string,
): ShoppingSnapshot | null {
  return pendingOffer?.target === target
    ? pendingOffer.snapshot
    : null;
}

/* =====================================================
   SWITCH SHOPPING STORAGE

   Switches are serialized so rapid authentication
   changes cannot expose another customer's bag.
===================================================== */

function activateShoppingScope(
  target: string,
): Promise<ScopeResult | null> {
  requestedKey = target;

  const ticket = ++revision;

  return queueTransition(async () => {
    if (ticket !== revision) {
      return null;
    }

    if (
      activeKey === target &&
      useShop.persist.hasHydrated()
    ) {
      return {
        offer: getOffer(target),
      };
    }

    const previousKey =
      activeKey;

    const previousShopping =
      captureShopping();

    /*
     * Offer a transfer only when an active guest
     * session transitions into an account.
     *
     * Never automatically copy another signed-in
     * customer's shopping data.
     */
    if (
      previousKey === GUEST_KEY &&
      target !== GUEST_KEY &&
      hasItems(previousShopping)
    ) {
      pendingOffer = {
        target,

        snapshot:
          previousShopping,
      };
    } else if (
      pendingOffer?.target !== target
    ) {
      pendingOffer = null;
    }

    /*
     * Disable persistence before clearing the
     * currently displayed shopping state.
     */
    writesEnabled = false;
    activeKey = null;

    setWarning('');

    /*
     * The corrected adapter is compatible with
     * the existing PersistOptions<ShopState,
     * unknown, unknown> configuration.
     */
    useShop.persist.setOptions({
      storage: scopedStorage,
    });

    useShop.setState(
      emptyShopping(),
    );

    /*
     * Preserve the outgoing scope before
     * restoring the next customer's data.
     */
    if (previousKey) {
      await saveSnapshot(
        previousKey,
        previousShopping,
      ).catch(() => {
        // Retained in the unsaved snapshot map.
      });
    }

    if (ticket !== revision) {
      return null;
    }

    /*
     * Assign the new account-specific storage key.
     *
     * The same corrected storage adapter is used
     * for both guest and authenticated accounts.
     */
    useShop.persist.setOptions({
      name: target,
      storage: scopedStorage,
    });

    await useShop.persist.rehydrate();

    if (ticket !== revision) {
      useShop.setState(
        emptyShopping(),
      );

      return null;
    }

    if (
      !useShop.persist.hasHydrated()
    ) {
      useShop.setState(
        emptyShopping(),
      );

      throw new Error(
        'Unable to restore your shopping data. Please try again.',
      );
    }

    activeKey = target;

    writesEnabled = true;

    if (unsaved.has(target)) {
      setWarning(
        'Your shopping data was restored from memory. Some changes have not been saved to this device.',
      );
    }

    return {
      offer: getOffer(target),
    };
  });
}

/* =====================================================
   EXPLICIT GUEST TRANSFER

   Customers choose whether to retain the products
   selected before signing into their account.

   Existing customer shopping data is preserved.
===================================================== */

function resolveGuestOffer(
  target: string,
  transfer: boolean,
): Promise<string> {
  return queueTransition(async () => {
    if (
      activeKey !== target ||
      requestedKey !== target ||
      target === GUEST_KEY
    ) {
      return '';
    }

    const offer =
      pendingOffer;

    if (
      !offer ||
      offer.target !== target
    ) {
      return '';
    }

    /*
     * Customers can decline the transfer.
     * Guest data remains separate.
     */
    if (!transfer) {
      pendingOffer = null;

      return '';
    }

    const account =
      captureShopping();

    const { merged, remaining } =
      mergeGuestShopping(
        account,

        offer.snapshot,

        {
          wishlist: 100,
          bag: MAX_BAG_LINES,
          quantity: MAX_QUANTITY,
        },
      );

    /*
     * Persist the account before removing anything
     * from the guest storage.
     */
    await saveSnapshot(
      target,
      merged,
    );

    // The transition queue still owns this scope. Install the committed snapshot
    // before a queued identity switch can flush the outgoing store.

    /*
     * Update the active shopping store without
     * triggering a redundant intermediate write.
     */
    writesEnabled = false;

    try {
      useShop.setState(merged);
    } finally {
      writesEnabled = true;
    }

    let notice = '';

    /*
     * Retain any guest products that could not
     * be transferred due to the shopping limits.
     */
    try {
      await saveSnapshot(
        GUEST_KEY,
        remaining,
      );

      if (hasItems(remaining)) {
        notice =
          'Some items could not be transferred and remain saved in guest shopping.';
      }
    } catch {
      notice =
        'Your account selections were saved, but the guest storage could not be fully updated.';
    }

    pendingOffer = null;

    return notice;
  });
}

/* =====================================================
   REACTIVE SCOPE GATE

   The root application waits for the correct
   customer's shopping data before exposing
   the shopping interface.
===================================================== */

const INITIAL_VIEW: ScopeView = {
  key: null,
  phase: 'loading',
  offer: null,
  choosing: false,
  error: '',
  notice: '',
};

export function useScopedShopping(
  customerReady: boolean,
  customerId: string | null,
) {
  const target =
    customerReady
      ? shoppingKey(customerId)
      : null;

  const [view, setView] =
    useState<ScopeView>(
      INITIAL_VIEW,
    );

  const [retryCount, setRetryCount] =
    useState(0);

  const warning =
    useSyncExternalStore(
      subscribeWarning,
      getWarning,
      () => '',
    );

  /* ===================================================
     RESTORE THE ACTIVE CUSTOMER'S SHOPPING STATE
  =================================================== */

  useEffect(() => {
    if (!target) return;

    let mounted = true;

    void activateShoppingScope(target)
      .then(result => {
        if (!mounted || !result) {
          return;
        }

        setView({
          key: target,
          phase: 'ready',

          offer:
            result.offer,

          choosing: false,
          error: '',
          notice: '',
        });
      })
      .catch(() => {
        if (!mounted) return;

        setView({
          ...INITIAL_VIEW,
          key: target,
          phase: 'error',

          error:
            'Your shopping data could not be restored.',
        });
      });

    return () => {
      mounted = false;
    };
  }, [
    target,
    retryCount,
  ]);

  /* ===================================================
     VERIFY THE CURRENT STORAGE IDENTITY
  =================================================== */

  const matches =
    target !== null &&
    view.key === target;

  const loaded =
    matches &&
    view.phase === 'ready';

  const offer =
    loaded
      ? view.offer
      : null;

  /* ===================================================
     RETRY FAILED STORAGE RESTORATION
  =================================================== */

  function retry() {
    setView({ ...INITIAL_VIEW, key: target });
    setRetryCount(
      value => value + 1,
    );
  }

  /* ===================================================
     ACCEPT OR DECLINE GUEST SHOPPING TRANSFER
  =================================================== */

  function chooseGuestTransfer(
    transfer: boolean,
  ) {
    if (
      !target ||
      !loaded ||
      !view.offer ||
      view.choosing
    ) {
      return;
    }

    setView(current => ({
      ...current,

      choosing: true,
      error: '',
    }));

    void resolveGuestOffer(
      target,
      transfer,
    )
      .then(notice => {
        setView(current => {
          if (
            current.key !== target
          ) {
            return current;
          }

          return {
            ...current,

            offer: null,
            choosing: false,
            error: '',
            notice,
          };
        });
      })
      .catch(() => {
        setView(current => {
          if (
            current.key !== target
          ) {
            return current;
          }

          return {
            ...current,

            choosing: false,

            error:
              'Unable to transfer your selections. Your guest data has been preserved.',
          };
        });
      });
  }

  /* ===================================================
     PUBLIC SHOPPING SCOPE INTERFACE

     Preserve the existing interface consumed by
     the Golden Rose root application layout.
  =================================================== */

  function browseWithoutSavedSelections() {
    if (!target || requestedKey !== target || !matches || view.phase !== 'error') return;

    // A read failed. Keep the original storage untouched and avoid saving the temporary bag.
    setView({
      ...INITIAL_VIEW,
      key: target,
      phase: 'ready',
      notice: 'Shopping selections are temporary until your saved data can be restored.',
    });
  }

  return {
    loaded,

    ready:
      loaded &&
      offer === null,

    offer,

    choosing:
      matches &&
      view.choosing,

    loadError:
      matches &&
      view.phase === 'error'
        ? view.error
        : '',

    choiceError:
      loaded
        ? view.error
        : '',

    warning:
      loaded
        ? view.notice || warning
        : '',

    retry,
    browseWithoutSavedSelections,
    chooseGuestTransfer,
  };
}
