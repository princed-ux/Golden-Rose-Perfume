import {
  useEffect,
  useEffectEvent,
  useRef,
} from 'react';

import {
  Platform,
} from 'react-native';

import AsyncStorage
  from '@react-native-async-storage/async-storage';

import Constants from 'expo-constants';

import {
  randomUUID,
} from 'expo-crypto';

import {
  router,
} from 'expo-router';

import * as Notifications
  from 'expo-notifications';

import {
  useQueryClient,
} from '@tanstack/react-query';

import {
  customerEngagement,
  engagementQueryKey,
  engagementUuid,
} from './engagement';

import {
  getCustomerClient,
} from './customer-auth';

const localInstallation =
  'golden-rose-push-installation-v1';

const localOwner =
  'golden-rose-push-owner-v1';

const channel =
  'golden-rose-updates';

const ORDER_REFERENCE =
  /^GR-WA-\d{7,18}$/;

export const supportsCustomerPush =
  Constants.executionEnvironment !== 'storeClient';

let installation:
  Promise<string> | undefined;

function installationId() {
  installation ??=
    AsyncStorage.getItem(localInstallation)
      .then(async saved => {
        if (saved) return saved;

        const created =
          randomUUID();

        await AsyncStorage.setItem(
          localInstallation,
          created,
        );

        return created;
      })
      .catch(error => {
        installation = undefined;

        throw error;
      });

  return installation;
}

if (supportsCustomerPush) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

async function assertViewer(
  viewer: string,
) {
  const { data, error } =
    await getCustomerClient()
      .auth.getSession();

  if (
    error ||
    !data.session ||
    data.session.user.id !== viewer ||
    data.session.user.is_anonymous
  ) {
    throw new Error(
      'Your customer account changed.',
    );
  }
}

/* =====================================================
   DEVICE REGISTRATION
===================================================== */

async function register(
  viewer: string,

  devicePushToken?:
    Notifications.DevicePushToken,
) {
  await assertViewer(viewer);

  const projectId =
    Constants.easConfig?.projectId ??
    Constants.expoConfig?.extra?.eas?.projectId;

  if (
    typeof projectId !== 'string' ||
    !projectId
  ) {
    throw new Error(
      'This build has no EAS project linked.',
    );
  }

  const id =
    await installationId();

  const token =
    await Notifications.getExpoPushTokenAsync({
      projectId,
      devicePushToken,
    });

  await assertViewer(viewer);

  await customerEngagement(
    viewer,
    'device.register',
    {
      id,
      token: token.data,
      platform: Platform.OS,
    },
  );

  await assertViewer(viewer);

  await AsyncStorage.setItem(
    localOwner,
    viewer,
  );
}

function allowed(
  status:
    Notifications.NotificationPermissionsStatus,
) {
  return (
    status.granted ||
    status.ios?.status ===
      Notifications.IosAuthorizationStatus.PROVISIONAL
  );
}

/* =====================================================
   DEVICE NOTIFICATION CONSENT
===================================================== */

export async function enableCustomerPush(
  viewer: string,
) {
  if (!supportsCustomerPush) {
    throw new Error(
      'Use a signed Golden Rose build to enable device notifications.',
    );
  }

  await assertViewer(viewer);

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(
      channel,
      {
        name: 'Golden Rose updates',
        importance:
          Notifications.AndroidImportance.DEFAULT,
      },
    );
  }

  let status =
    await Notifications.getPermissionsAsync();

  if (
    !allowed(status) &&
    status.canAskAgain
  ) {
    status =
      await Notifications.requestPermissionsAsync();
  }

  if (!allowed(status)) {
    throw new Error(
      'Device permission is off. You can enable it in system settings.',
    );
  }

  await register(viewer);
}

export async function detachCustomerPush(
  viewer: string,
) {
  if (!supportsCustomerPush) {
    return;
  }

  const [id, owner] =
    await AsyncStorage
      .multiGet([
        localInstallation,
        localOwner,
      ])
      .then(entries =>
        entries.map(([, value]) => value),
      );

  if (
    !id ||
    owner !== viewer
  ) {
    return;
  }

  await customerEngagement(
    viewer,
    'device.detach',
    { id },
  );

  if (
    await AsyncStorage.getItem(localOwner) ===
      viewer
  ) {
    await AsyncStorage.removeItem(
      localOwner,
    );
  }
}

/* =====================================================
   VERIFIED NOTIFICATION DESTINATIONS

   Never trust an order reference embedded in an
   operating-system notification payload.

   Only the currently authenticated customer can
   retrieve the associated private destination.
===================================================== */

async function resolveOrder(
  viewer: string,
  campaignId: string,
): Promise<string | null> {
  if (!engagementUuid.test(campaignId)) {
    return null;
  }

  await assertViewer(viewer);

  const controller =
    new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    10000,
  );

  try {
    const { data, error } =
      await getCustomerClient()
        .rpc(
          'gr_engagement_destination',
          { p_id: campaignId },
        )
        .abortSignal(controller.signal);

    if (
      error ||
      data?.ok !== true ||
      data.target?.kind !== 'order' ||
      typeof data.target.reference !== 'string' ||
      !ORDER_REFERENCE.test(
        data.target.reference,
      )
    ) {
      return null;
    }

    await assertViewer(viewer);

    return data.target.reference;

  } finally {
    clearTimeout(timeout);
  }
}

/* =====================================================
   NOTIFICATION LISTENERS

   Handles:
   - Foreground inbox synchronization
   - Background notification taps
   - Cold-start notification taps
   - Direct order and message navigation
   - Generic announcement fallback
   - Account changes
   - Device token rotation
===================================================== */

export function useCustomerPush(
  viewer: string | null,

  ready: boolean,
) {
  const queryClient =
    useQueryClient();

  const lastResponse =
    useRef<string | null>(null);

  const received = useEffectEvent(() => {
    void queryClient.invalidateQueries({
      queryKey:
        engagementQueryKey(viewer, 'inbox'),
    });
  });

  useEffect(() => {
    if (
      !supportsCustomerPush ||
      !ready
    ) {
      return;
    }

    let active = true;

    async function open(
      response:
        Notifications.NotificationResponse | null,
    ) {
      if (!response || !active) {
        return;
      }

      const request =
        response.notification.request;

      const payload =
        request.content.data;

      if (
        payload?.target !== 'customer-inbox'
      ) {
        return;
      }

      const identifier =
        `${request.identifier}:${response.actionIdentifier}`;

      if (
        lastResponse.current === identifier
      ) {
        return;
      }

      lastResponse.current = identifier;

      Notifications.clearLastNotificationResponse();

      received();

      const campaignId =
        payload.campaignId;

      if (
        viewer &&
        typeof campaignId === 'string' &&
        engagementUuid.test(campaignId)
      ) {
        try {
          const reference =
            await resolveOrder(
              viewer,
              campaignId,
            );

          if (
            reference &&
            active
          ) {
            await assertViewer(viewer);

            if (!active) return;

            await customerEngagement(
              viewer,
              'read',
              { id: campaignId },
            ).catch(() => {
              /*
               * A read-marker failure must not
               * prevent the customer from opening
               * their authorized order.
               */
            });

            await assertViewer(viewer);

            if (!active) return;

            received();

            router.push({
              pathname: '/order-history',
              params: { reference },
            });

            return;
          }
        } catch {
          /*
           * A stale or inaccessible notification
           * falls back to the current account inbox.
           */
        }
      }

      if (active) {
        router.push('/notifications');
      }
    }

    const responses =
      Notifications.addNotificationResponseReceivedListener(
        response => {
          void open(response);
        },
      );

    const messages =
      Notifications.addNotificationReceivedListener(
        () => received(),
      );

    void open(
      Notifications.getLastNotificationResponse(),
    );

    return () => {
      active = false;
      responses.remove();
      messages.remove();
    };
  }, [ready, viewer]);

  /* Refresh the installation if the phone token changes. */

  useEffect(() => {
    if (
      !supportsCustomerPush ||
      !viewer
    ) {
      return;
    }

    let active = true;

    async function refresh(
      devicePushToken?:
        Notifications.DevicePushToken,
    ) {
      if (
        !viewer ||
        await AsyncStorage.getItem(localOwner) !== viewer
      ) {
        return;
      }

      const status =
        await Notifications.getPermissionsAsync();

      if (!active) return;

      if (!allowed(status)) {
        await detachCustomerPush(viewer);
      } else {
        await register(
          viewer,
          devicePushToken,
        );
      }
    }

    void refresh().catch(() => {});

    const listener =
      Notifications.addPushTokenListener(
        token => {
          void refresh(token).catch(() => {});
        },
      );

    return () => {
      active = false;
      listener.remove();
    };
  }, [viewer]);
}