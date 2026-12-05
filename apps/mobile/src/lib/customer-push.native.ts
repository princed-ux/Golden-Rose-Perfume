import { useEffect, useEffectEvent } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { useQueryClient } from '@tanstack/react-query';
import { customerEngagement, engagementQueryKey } from './engagement';

const localInstallation = 'golden-rose-push-installation-v1';
const localOwner = 'golden-rose-push-owner-v1';
const channel = 'golden-rose-updates';
export const supportsCustomerPush = Constants.executionEnvironment !== 'storeClient';
let installation: Promise<string> | undefined;

function installationId() {
  installation ??= AsyncStorage.getItem(localInstallation).then(async saved => {
    if (saved) return saved;
    const created = randomUUID();
    await AsyncStorage.setItem(localInstallation, created);
    return created;
  }).catch(error => { installation = undefined; throw error; });
  return installation;
}

if (supportsCustomerPush) {
  Notifications.setNotificationHandler({ handleNotification: async () => ({
    shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false,
  }) });
}

async function register(viewer: string, devicePushToken?: Notifications.DevicePushToken) {
  const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
  if (typeof projectId !== 'string' || !projectId) throw new Error('This build has no EAS project linked.');
  const id = await installationId();
  const token = await Notifications.getExpoPushTokenAsync({ projectId, devicePushToken });
  await customerEngagement(viewer, 'device.register', { id, token: token.data, platform: Platform.OS });
  await AsyncStorage.setItem(localOwner, viewer);
}

function allowed(status: Notifications.NotificationPermissionsStatus) {
  return status.granted || status.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
}

export async function enableCustomerPush(viewer: string) {
  if (!supportsCustomerPush) throw new Error('Use a signed Golden Rose build to enable device notifications.');
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(channel, { name: 'Golden Rose updates', importance: Notifications.AndroidImportance.DEFAULT });
  }
  let status = await Notifications.getPermissionsAsync();
  if (!allowed(status) && status.canAskAgain) status = await Notifications.requestPermissionsAsync();
  if (!allowed(status)) throw new Error('Device permission is off. You can enable it in system settings.');
  await register(viewer);
}

export async function detachCustomerPush(viewer: string) {
  if (!supportsCustomerPush) return;
  const [id, owner] = await AsyncStorage.multiGet([localInstallation, localOwner]).then(entries => entries.map(([,value]) => value));
  if (!id || owner !== viewer) return;
  await customerEngagement(viewer, 'device.detach', { id });
  await AsyncStorage.removeItem(localOwner);
}

export function useCustomerPush(viewer: string | null, ready: boolean) {
  const queryClient = useQueryClient();
  const received = useEffectEvent(() => {
    void queryClient.invalidateQueries({ queryKey: engagementQueryKey(viewer, 'inbox') });
  });
  useEffect(() => {
    if (!supportsCustomerPush || !ready) return;
    const open = (response: Notifications.NotificationResponse | null) => {
      if (response?.notification.request.content.data?.target !== 'customer-inbox') return;
      Notifications.clearLastNotificationResponse();
      router.push('/notifications');
    };
    open(Notifications.getLastNotificationResponse());
    const responses = Notifications.addNotificationResponseReceivedListener(open);
    const messages = Notifications.addNotificationReceivedListener(() => received());
    return () => { responses.remove(); messages.remove(); };
  }, [ready]);

  useEffect(() => {
    if (!supportsCustomerPush || !viewer) return;
    let active = true;
    async function refresh(devicePushToken?: Notifications.DevicePushToken) {
      if (!viewer || await AsyncStorage.getItem(localOwner) !== viewer) return;
      const status = await Notifications.getPermissionsAsync();
      if (!active) return;
      if (!allowed(status)) await detachCustomerPush(viewer);
      else await register(viewer, devicePushToken);
    }
    void refresh().catch(() => {});
    const listener = Notifications.addPushTokenListener(token => { void refresh(token).catch(() => {}); });
    return () => { active = false; listener.remove(); };
  }, [viewer]);
}
