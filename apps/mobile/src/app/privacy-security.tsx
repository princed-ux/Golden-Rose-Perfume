import {
  useRef,
  useState,
} from 'react';

import {
  Linking,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useRouter } from 'expo-router';

import {
  createClient,
} from '@supabase/supabase-js';

import AsyncStorage from
  '@react-native-async-storage/async-storage';

import {
  useQueryClient,
} from '@tanstack/react-query';

import {
  ArrowLeft,
  ShieldCheck,
  Bell,
  MapPin,
  FileText,
  Sparkles,
  Trash2,
  Eye,
  EyeOff,
  CheckCircle2,
  ChevronRight,
  LockKeyhole,
} from 'lucide-react-native';

import {
  Screen,
  Button,
  Loading,
  useShop,
  useUI,
} from '../components/commerce';

import {
  getCustomerClient,
  useCustomerSession,
} from '../lib/customer-auth';

import {
  useFragranceDiscovery,
} from '../lib/fragrance-discovery';

import {
  colors,
  usePalette,
  useThemedStyles,
} from '../theme/brand';

/* =====================================================
   GOLDEN ROSE — PRIVACY AND ACCOUNT SECURITY
===================================================== */

const SUPABASE_URL =
  'https://eixbmsethgrtezhdmgsh.supabase.co';

const WEBSITE_URL =
  'https://golden-rose-perfume.vercel.app';

const CONFIRMATION =
  'DELETE MY ACCOUNT';

const PUSH_OWNER_KEY =
  'golden-rose-push-owner-v1';

type CustomerSession =
  ReturnType<typeof useCustomerSession>;

type PrivacyLinkProps = {
  title: string;

  description: string;

  icon: React.ReactNode;

  onPress: () => void;

  disabled?: boolean;
};

/* =====================================================
   ACCOUNT-SCOPED STORAGE KEYS
===================================================== */

function shoppingStorageKey(viewer: string) {
  return `golden-rose-customer-shop-v2:customer:${viewer}`;
}

function discoveryStorageKey(viewer: string) {
  return `golden-rose-fragrance-discovery-v1:customer:${viewer}`;
}

/* =====================================================
   REUSABLE PRIVACY NAVIGATION
===================================================== */

function PrivacyLink({
  title,
  description,
  icon,
  onPress,
  disabled = false,
}: PrivacyLinkProps) {
  const palette = usePalette();

  const styles =
    useThemedStyles(baseStyles);

  return (
    <Pressable
      accessibilityRole="button"

      accessibilityLabel={title}

      disabled={disabled}

      onPress={onPress}

      style={[
        styles.menuItem,

        disabled && {
          opacity: 0.5,
        },
      ]}
    >
      <View style={styles.menuIcon}>
        {icon}
      </View>

      <View style={styles.identity}>
        <Text style={styles.menuTitle}>
          {title}
        </Text>

        <Text style={styles.description}>
          {description}
        </Text>
      </View>

      <ChevronRight
        size={18}
        color={palette.secondary}
      />
    </Pressable>
  );
}

/* =====================================================
   CUSTOMER PRIVACY CONTENT
===================================================== */

function PrivacyContent({
  customer,

  onDeleted,
}: {
  customer: CustomerSession;

  onDeleted: (warning: string) => void;
}) {
  const router = useRouter();

  const cache = useQueryClient();

  const palette = usePalette();

  const ui = useUI();

  const styles =
    useThemedStyles(baseStyles);

  const discovery =
    useFragranceDiscovery([]);

  const viewer =
    customer.user?.id ?? null;

  const [showDelete, setShowDelete] =
    useState(false);

  const [password, setPassword] =
    useState('');

  const [confirmation, setConfirmation] =
    useState('');

  const [passwordVisible, setPasswordVisible] =
    useState(false);

  const [busy, setBusy] =
    useState(false);

  const [error, setError] =
    useState('');

  const [notice, setNotice] =
    useState('');

  const deletionRunning =
    useRef(false);

  /* ===================================================
     OPEN VERIFIED GOLDEN ROSE WEBSITE DESTINATIONS
  =================================================== */

  async function openLegal(
    section: 'privacy' | 'terms',
  ) {
    setError('');

    try {
      await Linking.openURL(
        `${WEBSITE_URL}/legal#${section}`,
      );
    } catch {
      setError(
        'Unable to open this page. Please try again.',
      );
    }
  }

  /* ===================================================
     RESET LOCAL PERSONALIZATION
  =================================================== */

  function resetPersonalization() {
    if (busy) return;

    discovery.reset();

    setNotice(
      'Your saved fragrance recommendation history has been reset.',
    );

    setError('');
  }

  function changePersonalization(
    enabled: boolean,
  ) {
    if (busy) return;

    discovery.setPreferences({
      ...discovery.preferences,
      enabled,
    });

    setNotice(
      enabled
        ? 'Personalized recommendations are enabled.'
        : 'Personalized recommendations are disabled.',
    );

    setError('');
  }

  /* ===================================================
     CANCEL DELETION FORM
  =================================================== */

  function cancelDeletion() {
    if (busy) return;

    setShowDelete(false);

    setPassword('');

    setConfirmation('');

    setPasswordVisible(false);

    setError('');
  }

  /* ===================================================
     PERMANENT CUSTOMER ACCOUNT DELETION

     The password is submitted only to Supabase Auth.

     A separate temporary authentication client
     performs reauthentication without replacing the
     application's current authenticated session.

     The database function derives the customer
     identity from the verified session itself.
  =================================================== */

  async function deleteAccount() {
    if (
      deletionRunning.current ||
      !viewer ||
      !customer.user ||
      !customer.ready
    ) {
      return;
    }

    setError('');
    setNotice('');

    if (!password) {
      setError(
        'Enter your current password.',
      );

      return;
    }

    if (confirmation !== CONFIRMATION) {
      setError(
        `Enter ${CONFIRMATION} to confirm.`,
      );

      return;
    }

    const key =
      process.env
        .EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

    const url =
      process.env.EXPO_PUBLIC_SUPABASE_URL;

    if (
      url !== SUPABASE_URL ||
      !key?.startsWith('sb_publishable_')
    ) {
      setError(
        'Account security is temporarily unavailable.',
      );

      return;
    }

    const currentPassword = password;

    deletionRunning.current = true;

    setBusy(true);

    setPassword('');

    let deleted = false;

    let deletionSubmitted = false;

    const cleanupWarnings: string[] = [];

    const authClient =
      getCustomerClient();

    const verificationClient =
      createClient(url, key, {
        auth: {
          persistSession: false,

          autoRefreshToken: false,

          detectSessionInUrl: false,

          storageKey:
            'golden-rose-deletion-verification',
        },
      });

    try {
      /* ===============================================
         CHECK THE CURRENT CUSTOMER IDENTITY
      =============================================== */

      const originalSession =
        await authClient.auth.getSession();

      if (
        originalSession.error ||

        originalSession.data.session?.user.id !==
          viewer
      ) {
        throw new Error(
          'Your account changed. Please sign in again.',
        );
      }

      const verified =
        await authClient.auth.getUser(
          originalSession.data.session.access_token,
        );

      const user =
        verified.data.user;

      if (
        verified.error ||

        !user ||

        user.id !== viewer ||

        user.is_anonymous ||

        !user.email_confirmed_at ||

        !user.email
      ) {
        throw new Error(
          'A verified customer account is required.',
        );
      }

      /* ===============================================
         CONFIRM THE CUSTOMER'S PASSWORD
      =============================================== */

      const verification =
        await verificationClient.auth
          .signInWithPassword({
            email: user.email,

            password: currentPassword,
          });

      if (
        verification.error ||

        !verification.data.session ||

        verification.data.user?.id !== viewer
      ) {
        throw new Error(
          'Unable to verify your password. Check your password and try again.',
        );
      }

      // Do not delete an account after the application
      // has switched to another customer identity.

      const active =
        await authClient.auth.getSession();

      if (
        active.error ||

        active.data.session?.user.id !== viewer
      ) {
        throw new Error(
          'Your account changed. Deletion was not started.',
        );
      }

      /* ===============================================
         EXECUTE AUTHORIZED ACCOUNT DELETION
      =============================================== */

      deletionSubmitted = true;

      const result =
        await verificationClient.rpc(
          'gr_customer_delete_account',

          {
            p_confirmation:
              CONFIRMATION,
          },
        );

      if (result.error) {
        const code = result.error.code;

        if (code === '42501') {
          throw new Error(
            'This account is not eligible for customer self-service deletion. Confirm your password again or contact Golden Rose for assistance.',
          );
        }

        if (
          code === '55000' ||
          code === '23503'
        ) {
          throw new Error(
            'This account has protected records requiring review. Contact Golden Rose for assistance.',
          );
        }

        throw new Error(
          'Account deletion could not be confirmed. Check your account status before retrying.',
        );
      }

      if (
        !result.data ||

        typeof result.data !== 'object' ||

        !('deleted' in result.data) ||

        result.data.deleted !== true
      ) {
        throw new Error(
          'The store did not confirm account deletion.',
        );
      }

      deleted = true;

      /* ===============================================
         CLEAR PRIVATE CUSTOMER QUERY CACHES
      =============================================== */

      try {
        const privateQueries = [
          'customer-delivery-profile',

          'customer-order-history',

          'customer-engagement',

          'customer-notification-preferences',
        ];

        const matchesCustomer =
          (query: {
            queryKey: readonly unknown[];
          }) =>
            privateQueries.some(
              keyName =>
                keyName === query.queryKey[0],
            ) && query.queryKey[1] === viewer;

        await cache.cancelQueries({
          predicate: matchesCustomer,
        });

        cache.removeQueries({
          predicate: matchesCustomer,
        });
      } catch {
        cleanupWarnings.push(
          'Some cached information could not be cleared immediately.',
        );
      }

      /* ===============================================
         CLEAR ACTIVE SHOPPING AND DISCOVERY STATE
      =============================================== */

      try {
        const active =
          await authClient.auth.getSession();

        if (
          active.data.session?.user.id === viewer
        ) {
          discovery.reset();

          const currentShoppingKey =
            useShop.persist.getOptions().name;

          if (
            currentShoppingKey ===
              shoppingStorageKey(viewer)
          ) {
            useShop.setState({
              wishlist: [],
              bag: [],
            });
          }

          const signedOut =
            await authClient.auth.signOut({
              scope: 'local',
            });

          if (signedOut.error) {
            cleanupWarnings.push(
              'The deleted account may still appear on this device until the app is restarted.',
            );
          }
        }
      } catch {
        cleanupWarnings.push(
          'Restart Golden Rose to clear the old local session.',
        );
      }

      /* ===============================================
         REMOVE DELETED ACCOUNT'S LOCAL STORAGE

         Do not clear another customer's data or
         guest shopping information.
      =============================================== */

      try {
        await AsyncStorage.multiRemove([
          shoppingStorageKey(viewer),

          discoveryStorageKey(viewer),
        ]);

        const owner =
          await AsyncStorage.getItem(
            PUSH_OWNER_KEY,
          );

        if (owner === viewer) {
          await AsyncStorage.removeItem(
            PUSH_OWNER_KEY,
          );
        }
      } catch {
        cleanupWarnings.push(
          'Some local storage could not be cleared. Restart the application and review its device data.',
        );
      }

      setConfirmation('');

      onDeleted(
        cleanupWarnings.join(' '),
      );
    } catch (issue) {
      if (deleted) {
        onDeleted(
          'Your account was deleted, but some local cleanup could not be completed. Restart the application.',
        );

        return;
      }

      setError(
        issue instanceof Error

          ? issue.message

          : deletionSubmitted

            ? 'The deletion result is uncertain. Verify your account before retrying.'

            : 'Unable to start account deletion.',
      );
    } finally {
      if (!deleted) {
        await verificationClient.auth.signOut({
          scope: 'local',
        }).catch(() => {});
      }

      deletionRunning.current = false;

      setBusy(false);

      setPassword('');
    }
  }

  /* ===================================================
     PRIVACY INTERFACE
  =================================================== */

  return (
    <>
      <View style={ui.panel}>
        <View style={ui.row}>
          <ShieldCheck
            size={25}
            color={palette.goldDark}
          />

          <Text style={ui.sectionTitle}>
            Your privacy matters
          </Text>
        </View>

        <Text style={ui.muted}>
          Manage your personal information,
          decide how Golden Rose communicates
          with you and control how the
          application personalizes your
          fragrance discovery.
        </Text>
      </View>

      {/* PERSONAL INFORMATION */}

      <View style={ui.panel}>
        <Text style={ui.sectionTitle}>
          Personal information
        </Text>

        <PrivacyLink
          title="Profile information"

          description="Manage your name and account information"

          icon={
            <ShieldCheck
              size={22}
              color={palette.goldDark}
            />
          }

          disabled={busy}

          onPress={() =>
            router.push('/account')
          }
        />

        {viewer ? (
          <PrivacyLink
            title="Delivery details"

            description="Manage saved phone numbers and addresses"

            icon={
              <MapPin
                size={22}
                color={palette.goldDark}
              />
            }

            disabled={busy}

            onPress={() =>
              router.push('/delivery-details')
            }
          />
        ) : null}

        <PrivacyLink
          title="Notification preferences"

          description="Choose the updates and offers you receive"

          icon={
            <Bell
              size={22}
              color={palette.goldDark}
            />
          }

          disabled={busy}

          onPress={() =>
            router.push({
              pathname: '/notifications',

              params: {
                preferences: '1',
              },
            })
          }
        />
      </View>

      {/* AMARA PERSONALIZATION */}

      <View style={ui.panel}>
        <View style={ui.row}>
          <Sparkles
            size={23}
            color={palette.goldDark}
          />

          <Text style={ui.sectionTitle}>
            Amara personalization
          </Text>
        </View>

        <Text style={ui.muted}>
          Golden Rose uses your fragrance views,
          saved products and shopping preferences
          to improve the recommendations displayed
          in the application.
        </Text>

        <Text style={styles.preferenceStatus}>
          Personalization is currently
          {' '}
          {discovery.preferences.enabled
            ? 'enabled'
            : 'disabled'}.
        </Text>

        <Button
          secondary

          disabled={
            busy || !discovery.ready
          }

          onPress={() =>
            changePersonalization(
              !discovery.preferences.enabled,
            )
          }
        >
          {discovery.preferences.enabled
            ? 'Disable personalization'
            : 'Enable personalization'}
        </Button>

        <Button
          secondary

          disabled={
            busy || !discovery.ready
          }

          onPress={resetPersonalization}
        >
          Reset recommendation history
        </Button>

        <Text style={ui.small}>
          Disabling personalization does not
          prevent you from browsing the catalogue,
          saving products or placing order requests.
        </Text>
      </View>

      {/* LEGAL INFORMATION */}

      <View style={ui.panel}>
        <Text style={ui.sectionTitle}>
          Legal information
        </Text>

        <PrivacyLink
          title="Privacy policy"

          description="How Golden Rose handles customer information"

          icon={
            <FileText
              size={22}
              color={palette.goldDark}
            />
          }

          disabled={busy}

          onPress={() => {
            void openLegal('privacy');
          }}
        />

        <PrivacyLink
          title="Terms of use"

          description="Information about shopping and order requests"

          icon={
            <FileText
              size={22}
              color={palette.goldDark}
            />
          }

          disabled={busy}

          onPress={() => {
            void openLegal('terms');
          }}
        />
      </View>

      {/* ACCOUNT DELETION */}

      {viewer ? (
        <View style={styles.dangerPanel}>
          <View style={ui.row}>
            <Trash2
              size={23}
              color={palette.danger}
            />

            <Text style={styles.dangerTitle}>
              Delete account
            </Text>
          </View>

          <Text style={ui.muted}>
            Permanently remove your Golden Rose
            customer account, saved delivery details,
            shopping preferences and notification
            registrations.
          </Text>

          {!showDelete ? (
            <Pressable
              accessibilityRole="button"

              disabled={busy}

              onPress={() => {
                setError('');

                setNotice('');

                setShowDelete(true);
              }}

              style={styles.outlineDanger}
            >
              <Text style={styles.dangerText}>
                Delete my account
              </Text>
            </Pressable>
          ) : (
            <>
              <View style={styles.warning}>
                <Text style={styles.warningTitle}>
                  This action cannot be undone.
                </Text>

                <Text style={ui.muted}>
                  You will lose access to your
                  customer account and its order
                  history. Existing order and
                  transaction information may be
                  retained where necessary for
                  business or legal obligations.
                </Text>

                <Text style={ui.muted}>
                  Deleting your account does not
                  automatically cancel an existing
                  order or create a refund.
                </Text>
              </View>

              <Text style={styles.label}>
                Confirm your password
              </Text>

              <View style={styles.passwordField}>
                <LockKeyhole
                  size={18}
                  color={palette.secondary}
                />

                <TextInput
                  style={styles.passwordInput}

                  value={password}

                  onChangeText={setPassword}

                  editable={!busy}

                  secureTextEntry={
                    !passwordVisible
                  }

                  autoCapitalize="none"

                  autoCorrect={false}

                  autoComplete="current-password"

                  textContentType="password"

                  maxLength={256}

                  accessibilityLabel="Current password"

                  placeholder="Your current password"

                  placeholderTextColor={
                    palette.muted
                  }
                />

                <Pressable
                  accessibilityRole="button"

                  accessibilityLabel={
                    passwordVisible
                      ? 'Hide password'
                      : 'Show password'
                  }

                  disabled={busy}

                  onPress={() =>
                    setPasswordVisible(
                      value => !value,
                    )
                  }

                  style={styles.iconButton}
                >
                  {passwordVisible ? (
                    <EyeOff
                      size={20}
                      color={palette.secondary}
                    />
                  ) : (
                    <Eye
                      size={20}
                      color={palette.secondary}
                    />
                  )}
                </Pressable>
              </View>

              <Text style={styles.label}>
                Enter DELETE MY ACCOUNT
                to confirm.
              </Text>

              <TextInput
                style={ui.input}

                value={confirmation}

                onChangeText={
                  setConfirmation
                }

                editable={!busy}

                autoCapitalize="characters"

                autoCorrect={false}

                maxLength={30}

                accessibilityLabel="Account deletion confirmation"

                placeholder="DELETE MY ACCOUNT"

                placeholderTextColor={
                  palette.muted
                }
              />

              <Pressable
                accessibilityRole="button"

                accessibilityState={{
                  disabled:
                    busy ||

                    !password ||

                    confirmation !==
                      CONFIRMATION,
                }}

                disabled={
                  busy ||

                  !password ||

                  confirmation !==
                    CONFIRMATION
                }

                onPress={() => {
                  void deleteAccount();
                }}

                style={[
                  styles.dangerButton,

                  (
                    busy ||

                    !password ||

                    confirmation !==
                      CONFIRMATION
                  ) && {
                    opacity: 0.5,
                  },
                ]}
              >
                <Text style={styles.dangerButtonText}>
                  {busy

                    ? 'Deleting account...'

                    : 'Permanently delete account'}
                </Text>
              </Pressable>

              <Button
                secondary

                disabled={busy}

                onPress={cancelDeletion}
              >
                Keep my account
              </Button>
            </>
          )}
        </View>
      ) : (
        <View style={ui.panel}>
          <Text style={ui.sectionTitle}>
            Customer account controls
          </Text>

          <Text style={ui.muted}>
            Sign in to manage the personal
            information associated with your account.
          </Text>

          <Button
            onPress={() =>
              router.push({
                pathname: '/auth',

                params: {
                  returnTo: '/account',
                },
              })
            }
          >
            Sign in
          </Button>
        </View>
      )}

      {error ? (
        <Text
          accessibilityLiveRegion="polite"

          style={ui.error}
        >
          {error}
        </Text>
      ) : null}

      {notice ? (
        <View
          accessibilityLiveRegion="polite"

          style={styles.successNotice}
        >
          <CheckCircle2
            size={20}

            color={palette.success}
          />

          <Text style={styles.successText}>
            {notice}
          </Text>
        </View>
      ) : null}

      <Text style={ui.small}>
        Golden Rose Perfume — Privacy and security
      </Text>
    </>
  );
}

/* =====================================================
   ACCOUNT-SCOPED SCREEN ENTRY
===================================================== */

export default function PrivacySecurityScreen() {
  const router = useRouter();

  const customer =
    useCustomerSession();

  const palette = usePalette();

  const ui = useUI();

  const styles =
    useThemedStyles(baseStyles);

  const [completed, setCompleted] =
    useState(false);

  const [cleanupWarning, setCleanupWarning] =
    useState('');

  function goBack() {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/account');
    }
  }

  return (
    <Screen
      title="Privacy and security"

      subtitle="Control your Golden Rose experience"
    >
      <Pressable
        accessibilityRole="button"

        onPress={goBack}

        style={styles.backButton}
      >
        <ArrowLeft
          size={20}
          color={palette.goldDark}
        />

        <Text style={styles.linkText}>
          Back to account
        </Text>
      </Pressable>

      {completed ? (
        <View style={ui.panel}>
          <CheckCircle2
            size={42}
            color={palette.success}
          />

          <Text style={ui.sectionTitle}>
            Your account has been deleted
          </Text>

          <Text style={ui.muted}>
            Your Golden Rose customer login
            has been permanently removed.
            You can continue browsing as a guest.
          </Text>

          {cleanupWarning ? (
            <Text style={ui.small}>
              {cleanupWarning}
            </Text>
          ) : null}

          <Button
            onPress={() =>
              router.replace('/')
            }
          >
            Continue shopping
          </Button>
        </View>
      ) : !customer.ready ? (
        <Loading />
      ) : (
        <PrivacyContent
          key={
            customer.user?.id ?? 'guest'
          }

          customer={customer}

          onDeleted={warning => {
            setCleanupWarning(warning);

            setCompleted(true);
          }}
        />
      )}
    </Screen>
  );
}

/* =====================================================
   RESPONSIVE THEMED STYLES
===================================================== */

const baseStyles = StyleSheet.create({
  identity: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },

  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 68,
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },

  menuIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },

  menuTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
  },

  description: {
    color: colors.secondary,
    fontSize: 12,
    lineHeight: 19,
  },

  preferenceStatus: {
    color: colors.goldDark,
    fontSize: 13,
    fontWeight: '600',
  },

  dangerPanel: {
    backgroundColor: colors.surface,
    borderColor: colors.danger,
    borderWidth: 1,
    borderRadius: 15,
    padding: 16,
    gap: 14,
  },

  dangerTitle: {
    color: colors.danger,
    fontSize: 18,
    fontWeight: '700',
  },

  outlineDanger: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.danger,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
  },

  dangerText: {
    color: colors.danger,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },

  dangerButton: {
    minHeight: 54,
    borderRadius: 12,
    backgroundColor: '#A63232',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 14,
  },

  dangerButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },

  warning: {
    backgroundColor: colors.errorBackground,
    padding: 14,
    borderRadius: 12,
    gap: 10,
  },

  warningTitle: {
    color: colors.danger,
    fontSize: 14,
    fontWeight: '700',
  },

  label: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
  },

  passwordField: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.surface,
    paddingLeft: 13,
    gap: 8,
  },

  passwordInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 52,
    color: colors.text,
    fontSize: 16,
  },

  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },

  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    gap: 9,
  },

  linkText: {
    color: colors.goldDark,
    fontSize: 14,
    fontWeight: '600',
  },

  successNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.cream,
    borderRadius: 12,
    padding: 14,
    gap: 10,
  },

  successText: {
    flex: 1,
    color: colors.success,
    fontSize: 13,
    lineHeight: 21,
  },
});