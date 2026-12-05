import { useInfiniteQuery } from '@tanstack/react-query';
import { getCustomerClient } from './customer-auth';

const endpoint = 'https://eixbmsethgrtezhdmgsh.supabase.co';
export const engagementUuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const notificationPreferences = [
  ['push', 'Device push notifications'],
  ['offers', 'Promotional offers'],
  ['arrivals', 'New product arrivals'],
  ['education', 'Fragrance education'],
  ['amara', 'Personalized Amara recommendations'],
  ['service', 'Order and service push updates'],
] as const;
export type PreferenceKey = typeof notificationPreferences[number][0];
export type Preferences = Record<PreferenceKey, boolean>;
export type EngagementItem = {
  id: string; title: string; body: string; kind?: string; topic?: string;
  published_at?: string; publish_at?: string; is_read?: boolean;
  image?: string | null; cover?: string | null; product_id?: string | null;
  destination?: string | null; destination_id?: string | null; destination_name?: string | null;
};

async function rpc(name: 'gr_engagement_feed' | 'gr_engagement_customer', viewer: string | null,
  input: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
  const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() !== endpoint || !key?.startsWith('sb_publishable_')) {
    throw new Error('Notifications are unavailable.');
  }
  const session = viewer ? (await getCustomerClient().auth.getSession()).data.session : null;
  // Pin the credential to the cache identity, including during fast account switches.
  if (viewer && (!session || session.user.id !== viewer)) throw new Error('Your account changed. Try again.');
  const request = new AbortController();
  const cancel = () => request.abort();
  if (signal?.aborted) cancel();
  else signal?.addEventListener('abort', cancel, { once: true });
  const timeout = setTimeout(cancel, 12000);
  try {
  const response = await fetch(endpoint + '/rest/v1/rpc/' + name, {
    method: 'POST', signal: request.signal,
    headers: { apikey: key, 'Content-Type': 'application/json',
      ...(session ? { Authorization: 'Bearer ' + session.access_token } : {}) },
    body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error(response.status === 401 || response.status === 403
    ? 'Sign in with a verified customer account.' : 'This service is unavailable. Please try again.');
  return await response.json();
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', cancel);
  }
}

export function customerEngagement(viewer: string, action: string, input: Record<string, unknown> = {}) {
  return rpc('gr_engagement_customer', viewer, { action, input });
}

function isItem(item: unknown): item is EngagementItem {
  return !!item && typeof item === 'object' && 'id' in item && typeof item.id === 'string' &&
    engagementUuid.test(item.id) && 'title' in item && typeof item.title === 'string' &&
    'body' in item && typeof item.body === 'string';
}

export const engagementQueryKey = (viewer: string | null, view: 'inbox' | 'journal') =>
  ['customer-engagement', viewer ?? 'guest', view] as const;

export function useEngagementFeed(viewer: string | null, view: 'inbox' | 'journal', enabled = true) {
  return useInfiniteQuery({
    queryKey: engagementQueryKey(viewer, view),
    enabled,
    initialPageParam: 0,
    refetchInterval: 45_000,
    queryFn: async ({ pageParam, signal }) => {
      const data = await rpc('gr_engagement_feed', viewer, { view_name: view, page_offset: pageParam }, signal);
      if (!data || typeof data !== 'object' || !('items' in data) || !Array.isArray(data.items) ||
        !data.items.every(isItem)) throw new Error('The notification feed returned an invalid response.');
      return {
        items: (data.items as EngagementItem[]).slice(0, 20),
        unread: 'unread' in data && typeof data.unread === 'number' ? data.unread : 0,
        next: data.items.length > 20 && pageParam < 20_000 ? pageParam + 20 : undefined,
      };
    },
    getNextPageParam: last => last.next,
  });
}

export function notificationDestination(item: EngagementItem) {
  const id = item.destination_id ?? item.product_id;
  if (typeof id !== 'string' || !engagementUuid.test(id)) return null;
  if (item.destination === 'article') return { kind: 'article' as const, id };
  if (item.destination === 'product' || item.product_id) return { kind: 'product' as const, id };
  if (item.destination === 'category' && typeof item.destination_name === 'string' &&
      item.destination_name.trim().length > 0 && item.destination_name.length <= 120) {
    return { kind: 'category' as const, name: item.destination_name };
  }
  return null;
}

export async function engagementImage(path: string, viewer: string | null) {
  if (!/^[a-f0-9-]{36}\.(jpg|png|webp)$/.test(path)) return null;
  const client = getCustomerClient();
  const { data: { session } } = await client.auth.getSession();
  if ((session?.user.id ?? null) !== viewer) return null;
  const { data } = await client.storage.from('golden-rose-engagement').createSignedUrl(path, 300);
  return data?.signedUrl ?? null;
}
