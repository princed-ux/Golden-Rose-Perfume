import { SHOP_PATH } from '../lib/shopping-routes';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack, useRootNavigationState, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useShop } from '../components/commerce';
import { useCustomerSession } from '../lib/customer-auth';
import { FragranceDiscoveryProvider } from '../lib/fragrance-discovery';
import { hasSeenCustomerIntroduction, restoreCustomerIntroduction } from '../lib/customer-entry';
import { typography, useAppearance, useAppearanceSync, usePalette } from '../theme/brand';

export const unstable_settings = { initialRouteName: '(shopping)' };

void SplashScreen.preventAutoHideAsync().catch(() => {});

function ApplicationStack() {
  const palette = usePalette();
  const { ready: sessionReady, user } = useCustomerSession();
  const router = useRouter();
  const segments = useSegments();
  const navigationKey = useRootNavigationState()?.key;
  const [restored, setRestored] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [ready, setReady] = useState(false);

  useAppearanceSync();

  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      useShop.persist.rehydrate(),
      useAppearance.persist.rehydrate(),
      restoreCustomerIntroduction(),
    ]).then(() => {
      if (active) {
        setStorageError(!useShop.persist.hasHydrated());
        setRestored(true);
      }
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (ready || !restored || !sessionReady || !navigationKey) return;

    if (segments[0] === '(shopping)' && !user && !hasSeenCustomerIntroduction()) {
      router.replace('/onboarding');
      return;
    }

    if (segments[0] === 'onboarding' && user) {
      router.replace(SHOP_PATH);
      return;
    }

    const frame = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(frame);
  }, [navigationKey, ready, restored, router, segments, sessionReady, user]);

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  return (
    <View style={styles.root}>
      {ready && storageError ? (
        <Text accessibilityLiveRegion="polite" style={[styles.warning, { color: palette.danger }]}>
          Saved shopping data could not be restored.
        </Text>
      ) : null}
      <FragranceDiscoveryProvider customerId={user?.id ?? null} customerReady={restored && sessionReady}>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: palette.background },
          }}
        />
      </FragranceDiscoveryProvider>
      {!ready ? (
        <View style={[styles.loading, { backgroundColor: palette.background }]}>
          <Text style={[styles.brand, { color: palette.goldDark }]}>Golden Rose Perfume</Text>
          <ActivityIndicator color={palette.goldDark} />
        </View>
      ) : null}
    </View>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(() => new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, gcTime: 300_000, retry: 1, refetchOnReconnect: true },
    },
  }));

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style="dark" />
        <ApplicationStack />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  loading: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 18 },
  brand: { fontFamily: typography.editorial, fontSize: 26 },
  warning: { padding: 8, textAlign: 'center' },
});
