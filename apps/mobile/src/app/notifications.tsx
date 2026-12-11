import { useRef, useState } from 'react';

import {
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import {
  useLocalSearchParams,
  useRouter,
} from 'expo-router';

import {
  Switch,
  Text,
  View,
} from 'react-native';

import {
  ContentCover,
} from '../components/engagement-cover';

import {
  Button,
  EmptyState,
  Loading,
  Screen,
  useUI,
} from '../components/commerce';

import {
  useCustomerSession,
} from '../lib/customer-auth';

import {
  detachCustomerPush,
  enableCustomerPush,
  supportsCustomerPush,
} from '../lib/customer-push';

import {
  HOME_PATH,
  SHOP_PATH,
} from '../lib/shopping-routes';

import {
  customerEngagement,
  engagementQueryKey,
  notificationDestination,
  notificationPreferences,
  useEngagementFeed,
  type EngagementItem,
  type PreferenceKey,
  type Preferences,
} from '../lib/engagement';

import {
  ORDER_REFERENCE,
} from '../lib/order-portal-contract';

import {
  usePalette,
} from '../theme/brand';

const filters = [
  ['all', 'All'],
  ['orders', 'Order updates'],
  ['offers', 'Offers'],
  ['arrivals', 'New arrivals'],
  ['education', 'Education'],
  ['general', 'Announcements'],
  ['amara', 'Amara'],
] as const;

const when = new Intl.DateTimeFormat('en-NG', {
  dateStyle: 'medium',
  timeZone: 'Africa/Lagos',
});

function getOrderReference(
  item: EngagementItem,
): string | null {
  if (item.kind !== 'orders') return null;

  const match = item.body.match(
    /\bGR-WA-\d{7,18}\b/,
  );

  return match &&
    ORDER_REFERENCE.test(match[0])
      ? match[0]
      : null;
}

export default function NotificationsScreen() {
  const params = useLocalSearchParams<{
    preferences?: string;
  }>();

  const router = useRouter();
  const customer = useCustomerSession();

  const viewer =
    customer.user?.id ?? null;

  return (
    <Inbox
      key={viewer ?? 'guest'}
      viewer={viewer}
      ready={customer.ready}
      initial={params.preferences === '1'}
      goBack={() =>
        router.canGoBack()
          ? router.back()
          : router.replace(HOME_PATH)
      }
    />
  );
}

function Inbox({
  viewer,
  ready,
  initial,
  goBack,
}: {
  viewer: string | null;
  ready: boolean;
  initial: boolean;
  goBack: () => void;
}) {
  const router = useRouter();
  const ui = useUI();
  const palette = usePalette();
  const client = useQueryClient();

  const feed = useEngagementFeed(
    viewer,
    'inbox',
    ready,
  );

  const [showPreferences, setShowPreferences] =
    useState(initial);

  const [filter, setFilter] =
    useState<string>('all');

  const [open, setOpen] =
    useState<string | null>(null);

  const [busy, setBusy] =
    useState(false);

  const [notice, setNotice] =
    useState('');

  const lock = useRef(false);

  const preferences = useQuery({
    queryKey: [
      'customer-notification-preferences',
      viewer,
    ],

    enabled:
      ready &&
      Boolean(viewer) &&
      showPreferences,

    queryFn: async () => {
      if (!viewer) return null;

      const data = await customerEngagement(
        viewer,
        'preferences',
      );

      if (
        !data ||
        typeof data !== 'object' ||
        !('preferences' in data)
      ) {
        throw new Error(
          'Preferences are unavailable.',
        );
      }

      return data.preferences as Preferences;
    },
  });

  async function run(
    mutate: () => Promise<unknown>,
  ) {
    if (lock.current || !viewer) return;

    lock.current = true;
    setBusy(true);
    setNotice('');

    try {
      await mutate();

    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : 'Unable to save. Please try again.',
      );
    } finally {
      lock.current = false;
      setBusy(false);

      void client.invalidateQueries({
        queryKey: engagementQueryKey(
          viewer,
          'inbox',
        ),
      });

      if (showPreferences) {
        void preferences.refetch();
      }
    }
  }

  function update(
    key: PreferenceKey,
    value: boolean,
  ) {
    if (!viewer) return;

    void run(async () => {

      /*
       * The registration RPC requires stored
       * customer consent before registration.
       */

      if (key === 'push' && value) {
        await customerEngagement(
          viewer,
          'preference.save',
          {
            key: 'push',
            value: true,
          },
        );

        try {
          await enableCustomerPush(viewer);

        } catch (error) {

          /*
           * Revoke the preference if native permission
           * or device registration was unsuccessful.
           */

          try {
            await customerEngagement(
              viewer,
              'preference.save',
              {
                key: 'push',
                value: false,
              },
            );

            await detachCustomerPush(viewer)
              .catch(() => {});

          } catch {
            throw new Error(
              'Device registration failed and your preference could not be reconciled. Refresh notification settings and try again.',
            );
          }

          throw error;
        }

      } else {
        await customerEngagement(
          viewer,
          'preference.save',
          {
            key,
            value,
          },
        );

        if (key === 'push' && !value) {
          await detachCustomerPush(viewer);
        }
      }

      setNotice('Preference saved.');
    });
  }

  function viewNotification(
    item: EngagementItem,
  ) {
    setOpen(item.id);

    if (viewer && !item.is_read) {
      void run(() =>
        customerEngagement(
          viewer,
          'read',
          {
            id: item.id,
          },
        ),
      );
    }
  }

  function openRelatedContent(
    item: EngagementItem,
  ) {
    if (item.kind === 'orders') {
      if (!viewer) return;

      const reference =
        getOrderReference(item);

      if (reference) {
        router.push({
          pathname: '/order-history',
          params: { reference },
        });
      } else {
        router.push('/order-history');
      }

      return;
    }

    if (item.kind === 'amara') {
      router.push('/amara');
      return;
    }

    const target =
      notificationDestination(item);

    if (!target) {
      if (item.kind === 'arrivals') {
        router.push(SHOP_PATH);
      }

      return;
    }

    if (target.kind === 'article') {
      router.push({
        pathname: '/fragrance-journal',
        params: {
          article: target.id,
        },
      });

    } else if (target.kind === 'product') {
      router.push({
        pathname: '/shop/[product]',
        params: {
          product: target.id,
        },
      });

    } else {
      router.push({
        pathname: SHOP_PATH,
        params: {
          category: target.name,
        },
      });
    }
  }

  const items =
    feed.data?.pages.flatMap(
      page => page.items,
    ) ?? [];

  const filtered = items.filter(
    item =>
      filter === 'all' ||
      filter === item.kind,
  );

  const unread =
    feed.data?.pages[0]?.unread ?? 0;

  const item = items.find(
    entry => entry.id === open,
  );

  const hasDestination =
    item &&
    (
      Boolean(notificationDestination(item)) ||
      item.kind === 'arrivals' ||
      item.kind === 'amara' ||
      (item.kind === 'orders' && Boolean(viewer))
    );

  return (
    <Screen
      title="Notifications"
      subtitle={
        viewer
          ? `${unread} unread`
          : 'Golden Rose announcements'
      }
      refreshing={feed.isRefetching}
      onRefresh={() => {
        void feed.refetch();
      }}
    >

      <Button secondary onPress={goBack}>
        Back to shopping
      </Button>

      {viewer && (
        <Button
          secondary
          onPress={() =>
            setShowPreferences(value => !value)
          }
        >
          {showPreferences
            ? 'Hide preferences'
            : 'Notification preferences'}
        </Button>
      )}

      {initial && ready && !viewer && (
        <Text style={ui.muted}>
          Sign in to manage your notification preferences.
        </Text>
      )}

      {!!notice && (
        <Text
          accessibilityLiveRegion="polite"
          style={ui.muted}
        >
          {notice}
        </Text>
      )}

      {showPreferences && viewer && (
        <View style={ui.panel}>

          <Text style={ui.sectionTitle}>
            Notification preferences
          </Text>

          <Text style={ui.muted}>
            Order and service notifications are separate
            from optional promotional messages.
            Your phone manages device notification permission.
          </Text>

          {preferences.isPending ? (
            <Loading />

          ) : preferences.isError ? (
            <Button
              secondary
              onPress={() => {
                void preferences.refetch();
              }}
            >
              Retry preferences
            </Button>

          ) : (
            notificationPreferences.map(
              ([key, label]) => (
                <View
                  key={key}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    paddingVertical: 6,
                  }}
                >
                  <Text style={{
                    flex: 1,
                    color: palette.text,
                  }}>
                    {label}
                  </Text>

                  <Switch
                    accessibilityLabel={label}
                    value={Boolean(
                      preferences.data?.[key],
                    )}
                    disabled={
                      busy ||
                      (
                        key === 'push' &&
                        !supportsCustomerPush &&
                        !preferences.data?.push
                      )
                    }
                    trackColor={{
                      true: palette.goldDark,
                      false: palette.border,
                    }}
                    onValueChange={value =>
                      update(key, value)
                    }
                  />
                </View>
              ),
            )
          )}

          {!supportsCustomerPush && (
            <Text style={ui.muted}>
              Device push is available in supported
              Android and iOS application builds.
            </Text>
          )}

        </View>
      )}

      {item ? (
        <View style={ui.panel}>

          <Button
            secondary
            onPress={() => setOpen(null)}
          >
            Back to inbox
          </Button>

          <ContentCover
            path={item.image}
            viewer={viewer}
          />

          <Text style={ui.sectionTitle}>
            {item.title}
          </Text>

          <Text style={ui.muted}>
            {item.body}
          </Text>

          {hasDestination && (
            <Button
              onPress={() =>
                openRelatedContent(item)
              }
            >
              {item.kind === 'orders'
                ? 'View your order'
                : item.kind === 'amara'
                  ? 'Talk to Amara'
                  : item.kind === 'arrivals'
                    ? 'Explore new fragrances'
                    : 'Open related content'}
            </Button>
          )}

          {viewer && !item.is_read && (
            <Button
              secondary
              disabled={busy}
              onPress={() => {
                void run(() =>
                  customerEngagement(
                    viewer,
                    'read',
                    {
                      id: item.id,
                    },
                  ),
                );
              }}
            >
              Mark as read
            </Button>
          )}

        </View>
      ) : (
        <>

          <View style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 6,
          }}>
            {filters.map(([id, label]) => (
              <Button
                key={id}
                secondary={id !== filter}
                onPress={() => setFilter(id)}
              >
                {label}
              </Button>
            ))}
          </View>

          {viewer && unread > 0 && (
            <Button
              secondary
              disabled={busy}
              onPress={() => {
                void run(() =>
                  customerEngagement(
                    viewer,
                    'read.all',
                  ),
                );
              }}
            >
              Mark all as read
            </Button>
          )}

          {feed.isPending ? (
            <Loading />

          ) : feed.isError ? (
            <EmptyState
              title="Notifications unavailable"
              description="Check your connection and try again."
              action="Retry"
              onPress={() => {
                void feed.refetch();
              }}
            />

          ) : !filtered.length ? (
            <Text style={ui.muted}>
              No updates in this category.
            </Text>

          ) : (
            filtered.map(entry => (
              <View
                key={entry.id}
                style={ui.panel}
              >

                <Text style={ui.sectionTitle}>
                  {entry.is_read
                    ? entry.title
                    : `Unread · ${entry.title}`}
                </Text>

                {entry.published_at &&
                  Number.isFinite(
                    Date.parse(entry.published_at),
                  ) && (
                    <Text style={ui.small}>
                      {when.format(
                        new Date(entry.published_at),
                      )}
                    </Text>
                  )}

                <Button
                  secondary
                  onPress={() =>
                    viewNotification(entry)
                  }
                >
                  View notification
                </Button>

                {entry.kind === 'orders' && viewer && (
                  <Button
                    onPress={() =>
                      openRelatedContent(entry)
                    }
                  >
                    View your order
                  </Button>
                )}

              </View>
            ))
          )}

          {feed.hasNextPage && (
            <Button
              secondary
              disabled={feed.isFetchingNextPage}
              onPress={() => {
                void feed.fetchNextPage();
              }}
            >
              Load more
            </Button>
          )}

        </>
      )}

    </Screen>
  );
}