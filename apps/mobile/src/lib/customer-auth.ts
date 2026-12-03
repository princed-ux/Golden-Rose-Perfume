
import 'react-native-url-polyfill/auto';

import {
  useEffect,
  useState,
} from 'react';

import {
  AppState,
  Platform,
} from 'react-native';

import {
  createClient,
  type Session,
  type SupabaseClient,
  type User,
} from '@supabase/supabase-js';

import * as SecureStore from
  'expo-secure-store';

import AsyncStorage from
  '@react-native-async-storage/async-storage';

/* =====================================================
   EXISTING SECURE SESSION STORAGE
===================================================== */

type StorageIndex = {
  generation: string;
  count: number;
};

async function readIndex(
  key: string,
): Promise<StorageIndex | null> {
  const raw =
    await SecureStore.getItemAsync(key);

  if (!raw) return null;

  try {
    const item = JSON.parse(raw);

    if (
      typeof item.generation !== 'string' ||
      !/^[a-z0-9]+$/.test(item.generation) ||
      !Number.isInteger(item.count) ||
      item.count < 1 ||
      item.count > 128
    ) {
      return null;
    }

    return item;
  } catch {
    return null;
  }
}

function chunkKey(
  key: string,
  generation: string,
  index: number,
) {
  return `${key}.${generation}.${index}`;
}

async function removeChunks(
  key: string,
  record: StorageIndex | null,
) {
  if (!record) return;

  await Promise.allSettled(
    Array.from(
      { length: record.count },
      (_, index) =>
        SecureStore.deleteItemAsync(
          chunkKey(
            key,
            record.generation,
            index,
          ),
        ),
    ),
  );
}

const nativeStorage = {
  async getItem(key: string) {
    const record = await readIndex(key);

    if (!record) return null;

    const chunks = await Promise.all(
      Array.from(
        { length: record.count },
        (_, index) =>
          SecureStore.getItemAsync(
            chunkKey(
              key,
              record.generation,
              index,
            ),
          ),
      ),
    );

    if (chunks.some(item => item === null)) {
      return null;
    }

    return chunks.join('');
  },

  async setItem(
    key: string,
    value: string,
  ) {
    const previous = await readIndex(key);
    const characters = Array.from(value);
    const chunks: string[] = [];

    for (
      let index = 0;
      index < characters.length;
      index += 400
    ) {
      chunks.push(
        characters
          .slice(index, index + 400)
          .join(''),
      );
    }

    if (!chunks.length) chunks.push('');

    if (chunks.length > 128) {
      throw new Error(
        'Session storage limit exceeded.',
      );
    }

    const generation =
      Date.now().toString(36) +
      Math.random().toString(36).slice(2);

    const next = {
      generation,
      count: chunks.length,
    };

    try {
      for (
        let index = 0;
        index < chunks.length;
        index += 1
      ) {
        await SecureStore.setItemAsync(
          chunkKey(key, generation, index),
          chunks[index],
        );
      }

      await SecureStore.setItemAsync(
        key,
        JSON.stringify(next),
      );
    } catch (error) {
      await removeChunks(key, next);
      throw error;
    }

    await removeChunks(key, previous);
  },

  async removeItem(key: string) {
    const previous = await readIndex(key);

    await SecureStore.deleteItemAsync(key);
    await removeChunks(key, previous);
  },
};

/* =====================================================
   SINGLE SHARED SUPABASE CLIENT
===================================================== */

let customerClient:
  SupabaseClient | undefined;

export function getCustomerClient() {
  if (customerClient) return customerClient;

  const url =
    process.env.EXPO_PUBLIC_SUPABASE_URL;

  const key =
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (
    url !==
      'https://eixbmsethgrtezhdmgsh.supabase.co' ||
    !key?.startsWith('sb_publishable_')
  ) {
    throw new Error(
      'Golden Rose authentication is not configured.',
    );
  }

  customerClient = createClient(url, key, {
    auth: {
      storage:
        Platform.OS === 'web'
          ? AsyncStorage
          : nativeStorage,

      storageKey:
        'golden-rose-customer-auth',

      persistSession: true,
      autoRefreshToken: true,
      flowType: 'pkce',
      detectSessionInUrl: false,
    },
  });

  return customerClient;
}

/* =====================================================
   SHARED NATIVE AUTHENTICATION LIFECYCLE
===================================================== */

let lifecycleUsers = 0;

let lifecycleSubscription:
  ReturnType<typeof AppState.addEventListener>
  | null = null;

function retainNativeLifecycle(
  client: SupabaseClient,
) {
  if (Platform.OS === 'web') {
    return () => {};
  }

  lifecycleUsers += 1;

  if (lifecycleUsers === 1) {
    if (AppState.currentState === 'active') {
      client.auth.startAutoRefresh();
    } else {
      client.auth.stopAutoRefresh();
    }

    lifecycleSubscription =
      AppState.addEventListener(
        'change',
        state => {
          if (state === 'active') {
            client.auth.startAutoRefresh();
          } else {
            client.auth.stopAutoRefresh();
          }
        },
      );
  }

  return () => {
    lifecycleUsers = Math.max(
      0,
      lifecycleUsers - 1,
    );

    if (lifecycleUsers === 0) {
      lifecycleSubscription?.remove();
      lifecycleSubscription = null;
      client.auth.stopAutoRefresh();
    }
  };
}

/* =====================================================
   CUSTOMER DISPLAY NAME

   Metadata is used for presentation only.
   It is never used to grant staff permissions.
===================================================== */

export function normalizeDisplayName(
  value: unknown,
): string {
  if (typeof value !== 'string') return '';

  return value
    .replace(
      /[\u0000-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

export function customerDisplayName(
  user: User | null | undefined,
): string {
  if (!user || user.is_anonymous) return '';

  const metadata = user.user_metadata ?? {};

  for (const value of [
    metadata.full_name,
    metadata.display_name,
    metadata.name,
    metadata.given_name,
    metadata.first_name,
    metadata.username,
    metadata.preferred_username,
  ]) {
    const name = normalizeDisplayName(value);

    if (name) return name;
  }

  return '';
}

export function customerFirstName(
  user: User | null | undefined,
): string {
  const name = customerDisplayName(user);

  return name
    ? name.split(/\s+/)[0].slice(0, 32)
    : '';
}

/* =====================================================
   REACTIVE CUSTOMER SESSION
===================================================== */

export function useCustomerSession() {
  const [client, setClient] =
    useState<SupabaseClient | null>(null);

  const [session, setSession] =
    useState<Session | null>(null);

  const [ready, setReady] =
    useState(false);

  const [error, setError] =
    useState('');

  useEffect(() => {
    let active = true;
    let release: (() => void) | undefined;
    let eventsReceived = 0;

    void Promise.resolve().then(async () => {
      if (!active) return;
      const supabase = getCustomerClient();
      setClient(supabase);

      const releaseLifecycle = retainNativeLifecycle(supabase);
      const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
        if (!active) return;
        eventsReceived += 1;
        setSession(nextSession);
        setError('');
        setReady(true);
      });

      release = () => {
        subscription.unsubscribe();
        releaseLifecycle();
      };

      const result = await supabase.auth.getSession();
      if (!active || eventsReceived > 0) return;

      setSession(result.data.session);
      setError(result.error?.message ?? '');
      setReady(true);
    }).catch(issue => {
      if (!active || eventsReceived > 0) return;
      setError(issue instanceof Error ? issue.message : 'Unable to restore your session.');
      setReady(true);
    });

    return () => {
      active = false;
      release?.();
    };
  }, []);


  const user =
    session?.user &&
    !session.user.is_anonymous
      ? session.user
      : null;

  return {
    client,
    session,
    user,
    ready,
    error,

    displayName:
      customerDisplayName(user),

    firstName:
      customerFirstName(user),
  };
}

export function utf8Length(value: string) {
  let count = 0;

  for (const character of value) {
    const code =
      character.codePointAt(0) ?? 0;

    count +=
      code <= 0x7f
        ? 1
        : code <= 0x7ff
          ? 2
          : code <= 0xffff
            ? 3
            : 4;
  }

  return count;
}
