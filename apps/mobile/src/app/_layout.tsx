
import {
  SHOP_PATH,
} from '../lib/shopping-routes';

import {
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';

import {
  Stack,
  useRootNavigationState,
  useRouter,
  useSegments,
} from 'expo-router';

import * as SplashScreen from
  'expo-splash-screen';

import {
  StatusBar,
} from 'expo-status-bar';

import {
  useEffect,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  SafeAreaProvider,
  SafeAreaView,
} from 'react-native-safe-area-context';

import {
  ShoppingBag,
  Heart,
  ArrowRight,
} from 'lucide-react-native';

import { useCustomerPush } from '../lib/customer-push';
import {
  useCustomerSession,
} from '../lib/customer-auth';

import {
  FragranceDiscoveryProvider,
} from '../lib/fragrance-discovery';

import {
  hasSeenCustomerIntroduction,
  restoreCustomerIntroduction,
} from '../lib/customer-entry';

import {
  useAppearanceRealtime,
} from '../lib/appearance-realtime';

import {
  useScopedShopping,
} from '../lib/shopping-scope';

import {
  typography,
  useAppearance,
  useAppearanceSync,
  useDarkAppearance,
  usePalette,
} from '../theme/brand';

/* =====================================================
   GOLDEN ROSE — CUSTOMER APPLICATION ROOT
===================================================== */

export const unstable_settings = {
  initialRouteName: '(shopping)',
};

void SplashScreen
  .preventAutoHideAsync()
  .catch(() => {});

/* =====================================================
   OWNER APPEARANCE CONTROLLER

   Wait until the persisted appearance is restored,
   then start polling and Realtime synchronization.
===================================================== */

function AppearanceController() {
  useAppearanceSync();
  useAppearanceRealtime();

  return null;
}

/* =====================================================
   SHOPPING INITIALIZATION AND GUEST TRANSFER
===================================================== */

type ShoppingGateProps = {
  shopping: ReturnType<
    typeof useScopedShopping
  >;
};

function ShoppingGate({
  shopping,
}: ShoppingGateProps) {
  const palette = usePalette();

  const offer = shopping.offer;

  const totalQuantity =
    offer?.bag.reduce(
      (sum, item) =>
        sum + item.quantity,
      0,
    ) ?? 0;

  const wishlistCount =
    offer?.wishlist.length ?? 0;

  return (
    <SafeAreaView
      style={[
        styles.loading,

        {
          backgroundColor:
            palette.background,
        },
      ]}

      accessibilityViewIsModal
    >
      <ScrollView
        contentContainerStyle={
          styles.gateScroll
        }

        showsVerticalScrollIndicator={
          false
        }
      >
        <View style={styles.gateContent}>
          <Text
            style={[
              styles.brand,

              {
                color:
                  palette.goldDark,
              },
            ]}
          >
            Golden Rose
          </Text>

          <Text
            style={[
              styles.brandCaption,

              {
                color:
                  palette.secondary,
              },
            ]}
          >
            PERFUME
          </Text>

          {shopping.loadError ? (
            <>
              <Text
                accessibilityRole="header"

                style={[
                  styles.gateTitle,

                  {
                    color:
                      palette.text,
                  },
                ]}
              >
                Unable to restore shopping
              </Text>

              <Text
                style={[
                  styles.gateDescription,

                  {
                    color:
                      palette.secondary,
                  },
                ]}
              >
                Your saved selections could not
                be loaded. Please try again.
              </Text>

              <Pressable
                accessibilityRole="button"

                onPress={
                  shopping.retry
                }

                style={[
                  styles.primaryButton,

                  {
                    backgroundColor:
                      palette.espresso,
                  },
                ]}
              >
                <Text
                  style={styles.primaryText}
                >
                  Try again
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={shopping.browseWithoutSavedSelections}
                style={{ minHeight: 44, justifyContent: 'center', alignItems: 'center' }}
              >
                <Text style={{ color: palette.goldDark, fontWeight: '600' }}>Browse without saved selections</Text>
              </Pressable>
            </>
          ) : offer ? (
            <>
              <View
                style={[
                  styles.gateIcon,

                  {
                    backgroundColor:
                      palette.cream,

                    borderColor:
                      palette.border,
                  },
                ]}
              >
                <ShoppingBag
                  size={32}
                  strokeWidth={1.5}

                  color={
                    palette.goldDark
                  }
                />
              </View>

              <Text
                accessibilityRole="header"

                style={[
                  styles.gateTitle,

                  {
                    color:
                      palette.text,
                  },
                ]}
              >
                Keep your selections?
              </Text>

              <Text
                style={[
                  styles.gateDescription,

                  {
                    color:
                      palette.secondary,
                  },
                ]}
              >
                You selected some fragrances
                before signing in. Would you
                like to transfer them to
                your account?
              </Text>

              <View
                style={[
                  styles.summary,

                  {
                    backgroundColor:
                      palette.surface,

                    borderColor:
                      palette.border,
                  },
                ]}
              >
                <View style={styles.summaryRow}>
                  <ShoppingBag
                    size={22}

                    color={
                      palette.goldDark
                    }
                  />

                  <Text
                    style={[
                      styles.summaryLabel,

                      {
                        color:
                          palette.text,
                      },
                    ]}
                  >
                    Shopping bag
                  </Text>

                  <Text
                    style={[
                      styles.summaryCount,

                      {
                        color:
                          palette.goldDark,
                      },
                    ]}
                  >
                    {totalQuantity}
                  </Text>
                </View>

                <View style={styles.summaryRow}>
                  <Heart
                    size={22}

                    color={
                      palette.goldDark
                    }
                  />

                  <Text
                    style={[
                      styles.summaryLabel,

                      {
                        color:
                          palette.text,
                      },
                    ]}
                  >
                    Saved fragrances
                  </Text>

                  <Text
                    style={[
                      styles.summaryCount,

                      {
                        color:
                          palette.goldDark,
                      },
                    ]}
                  >
                    {wishlistCount}
                  </Text>
                </View>
              </View>

              {shopping.choiceError ? (
                <Text
                  accessibilityLiveRegion="polite"

                  style={[
                    styles.gateDescription,

                    {
                      color:
                        palette.danger,
                    },
                  ]}
                >
                  {shopping.choiceError}
                </Text>
              ) : null}

              <Pressable
                accessibilityRole="button"

                accessibilityState={{
                  disabled:
                    shopping.choosing,
                }}

                disabled={
                  shopping.choosing
                }

                onPress={() =>
                  shopping
                    .chooseGuestTransfer(true)
                }

                style={[
                  styles.primaryButton,

                  {
                    backgroundColor:
                      palette.espresso,

                    opacity:
                      shopping.choosing
                        ? 0.6
                        : 1,
                  },
                ]}
              >
                {shopping.choosing ? (
                  <ActivityIndicator
                    color="#FFFFFF"
                    size="small"
                  />
                ) : (
                  <ArrowRight
                    size={20}
                    color="#FFFFFF"
                  />
                )}

                <Text
                  style={styles.primaryText}
                >
                  {shopping.choosing
                    ? 'Saving selections...'
                    : 'Keep my selections'}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"

                disabled={
                  shopping.choosing
                }

                onPress={() =>
                  shopping
                    .chooseGuestTransfer(false)
                }

                style={[
                  styles.secondaryButton,

                  {
                    borderColor:
                      palette.border,

                    backgroundColor:
                      palette.surface,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.secondaryText,

                    {
                      color:
                        palette.goldDark,
                    },
                  ]}
                >
                  Use my account selections
                </Text>
              </Pressable>

              <Text
                style={[
                  styles.smallPrint,

                  {
                    color:
                      palette.secondary,
                  },
                ]}
              >
                Your existing account items
                will not be removed.
              </Text>
            </>
          ) : (
            <ActivityIndicator
              size="small"

              color={
                palette.goldDark
              }

              style={
                styles.loadingIndicator
              }
            />
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/* =====================================================
   APPLICATION STACK AND INITIALIZATION
===================================================== */

function ApplicationStack() {
  const palette = usePalette();
  const isDark = useDarkAppearance();

  const {
    ready: sessionReady,
    user,
  } = useCustomerSession();

  const router = useRouter();

  const segments = useSegments();

  const navigationKey =
    useRootNavigationState()?.key;

  const [restored, setRestored] =
    useState(false);

  const [ready, setReady] =
    useState(false);
  useCustomerPush(user?.id ?? null, ready);

  /*
   * Restore shopping only after the customer
   * identity is known.
   *
   * This replaces the previous global shopping
   * rehydration, which shared saved items between
   * all customers using the same device.
   */
  const shopping =
    useScopedShopping(
      restored && sessionReady,

      user?.id ?? null,
    );

  /* =====================================================
     RESTORE APPLICATION SETTINGS
  ===================================================== */

  useEffect(() => {
    let active = true;

    void Promise.allSettled([
      useAppearance.persist.rehydrate(),

      restoreCustomerIntroduction(),
    ]).then(() => {
      if (active) {
        setRestored(true);
      }
    });

    return () => {
      active = false;
    };
  }, []);

  /* =====================================================
     INITIAL CUSTOMER ROUTING

     Preserve the existing GitHub routing logic.
  ===================================================== */

  useEffect(() => {
    if (
      ready ||
      !restored ||
      !sessionReady ||
      !navigationKey
    ) {
      return;
    }

    if (
      segments[0] === '(shopping)' &&
      !user &&
      !hasSeenCustomerIntroduction()
    ) {
      router.replace('/onboarding');

      return;
    }

    if (
      segments[0] === 'onboarding' &&
      user
    ) {
      router.replace(SHOP_PATH);

      return;
    }

    const frame =
      requestAnimationFrame(
        () => setReady(true),
      );

    return () => {
      cancelAnimationFrame(frame);
    };
  }, [
    navigationKey,
    ready,
    restored,
    router,
    segments,
    sessionReady,
    user,
  ]);

  /*
   * Display the retry screen if shopping storage
   * cannot be restored. Do not leave the native
   * splash screen covering the error indefinitely.
   */
  useEffect(() => {
    if (
      ready ||
      shopping.loadError
    ) {
      void SplashScreen
        .hideAsync()
        .catch(() => {});
    }
  }, [
    ready,
    shopping.loadError,
  ]);

  const blocked =
    !ready || (segments[0] === '(shopping)' && !shopping.ready);

  /* =====================================================
     ROOT APPLICATION RENDER
  ===================================================== */

  return (
    <View
      style={[
        styles.root,

        {
          backgroundColor:
            palette.background,
        },
      ]}
    >
      <StatusBar
        style={
          segments[0] === 'onboarding' || isDark
            ? 'light'
            : 'dark'
        }
      />

      {restored ? (
        <AppearanceController />
      ) : null}

      {!blocked && shopping.warning ? (
        <Text
          accessibilityLiveRegion="polite"

          style={[
            styles.warning,

            {
              color:
                palette.danger,

              backgroundColor:
                palette.errorBackground,
            },
          ]}
        >
          {shopping.warning}
        </Text>
      ) : null}

      {/*
        The root navigator remains mounted.

        This preserves Expo Router's navigation
        lifecycle and the existing destination
        when authentication changes.
      */}

      <View
        style={styles.root}

        pointerEvents={
          blocked ? 'none' : 'auto'
        }

        accessibilityElementsHidden={
          blocked
        }

        importantForAccessibility={
          blocked
            ? 'no-hide-descendants'
            : 'auto'
        }
      >
        <FragranceDiscoveryProvider
          customerId={
            user?.id ?? null
          }

          customerReady={
            restored &&
            sessionReady &&
            shopping.ready
          }
        >
          <Stack
            screenOptions={{
              headerShown: false,

              contentStyle: {
                backgroundColor:
                  palette.background,
              },
            }}
          />
        </FragranceDiscoveryProvider>
      </View>

      {blocked ? (
        <ShoppingGate
          shopping={shopping}
        />
      ) : null}
    </View>
  );
}

/* =====================================================
   ROOT PROVIDERS
===================================================== */

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            gcTime: 300_000,

            retry: 1,

            refetchOnReconnect: true,
          },
        },
      }),
  );

  return (
    <SafeAreaProvider>
      <QueryClientProvider
        client={queryClient}
      >
        <ApplicationStack />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

/* =====================================================
   RESPONSIVE INITIALIZATION STYLES
===================================================== */

const styles = StyleSheet.create({
  root: {
    flex: 1,
    minHeight: 0,
  },

  loading: {
    ...StyleSheet.absoluteFill,

    zIndex: 100,
    elevation: 100,
  },

  gateScroll: {
    flexGrow: 1,
    justifyContent: 'center',

    paddingHorizontal: 24,
    paddingVertical: 28,
  },

  gateContent: {
    width: '100%',

    maxWidth: 450,

    alignSelf: 'center',

    alignItems: 'center',

    gap: 18,
  },

  brand: {
    fontFamily:
      typography.editorial,

    fontSize: 31,
    fontWeight: '700',

    textAlign: 'center',
  },

  brandCaption: {
    fontSize: 10,
    letterSpacing: 5,

    textAlign: 'center',

    marginTop: -12,
    marginBottom: 12,
  },

  loadingIndicator: {
    marginTop: 8,
  },

  gateIcon: {
    width: 72,
    height: 72,

    borderRadius: 36,
    borderWidth: 1,

    alignItems: 'center',
    justifyContent: 'center',
  },

  gateTitle: {
    fontFamily:
      typography.editorial,

    fontSize: 27,
    fontWeight: '600',

    textAlign: 'center',
  },

  gateDescription: {
    fontSize: 14,

    lineHeight: 23,

    textAlign: 'center',
  },

  summary: {
    width: '100%',

    borderWidth: 1,
    borderRadius: 17,

    padding: 16,

    gap: 16,
  },

  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',

    gap: 12,
  },

  summaryLabel: {
    flex: 1,
    minWidth: 0,

    fontSize: 14,
  },

  summaryCount: {
    fontSize: 17,
    fontWeight: '700',
  },

  primaryButton: {
    width: '100%',
    minHeight: 55,

    flexDirection: 'row',

    alignItems: 'center',
    justifyContent: 'center',

    gap: 10,

    borderRadius: 14,

    paddingHorizontal: 16,
    paddingVertical: 13,
  },

  primaryText: {
    color: '#FFFFFF',

    fontSize: 15,
    fontWeight: '700',

    textAlign: 'center',

    flexShrink: 1,
  },

  secondaryButton: {
    width: '100%',
    minHeight: 50,

    borderWidth: 1,
    borderRadius: 14,

    alignItems: 'center',
    justifyContent: 'center',

    paddingHorizontal: 16,
    paddingVertical: 12,
  },

  secondaryText: {
    fontSize: 14,
    fontWeight: '600',

    textAlign: 'center',
  },

  smallPrint: {
    fontSize: 12,
    lineHeight: 19,

    textAlign: 'center',
  },

  warning: {
    paddingHorizontal: 14,
    paddingVertical: 8,

    fontSize: 12,

    textAlign: 'center',
  },
});
