import { useState, type ReactNode } from 'react';

import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useRouter } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';

import {
  Heart,
  ShoppingBag,
  UserRound,
  ChevronRight,
  Pencil,
  Check,
  ClipboardList,
  BookOpen,
  Bell,
  MapPin,
  ShieldCheck,
} from 'lucide-react-native';

import {
  Screen,
  Button,
  Loading,
  getOrderingNumber,
  openWhatsApp,
  useUI,
} from '../components/commerce';

import {
  useCustomerSession,
  normalizeDisplayName,
} from '../lib/customer-auth';

import {
  detachCustomerPush,
} from '../lib/customer-push';

import {
  customerDeliveryKey,
} from '../lib/customer-delivery';

import {
  orderHistoryKey,
} from '../lib/customer-orders';

import {
  engagementQueryKey,
} from '../lib/engagement';

import { HOME_PATH } from '../lib/shopping-routes';

import {
  WhatsAppIcon,
} from '../components/whatsapp-icon';

import {
  colors,
  displayModes,
  useAppearance,
  usePalette,
  useThemedStyles,
} from '../theme/brand';

/* =====================================================
   GOLDEN ROSE — CUSTOMER ACCOUNT
===================================================== */

type CustomerSession =
  ReturnType<typeof useCustomerSession>;

type AccountMenuProps = {
  label: string;
  description?: string;
  icon: ReactNode;
  onPress: () => void;
  disabled?: boolean;
};

/* =====================================================
   ACCOUNT NAVIGATION COMPONENT
===================================================== */

function AccountMenuItem({
  label,
  description,
  icon,
  onPress,
  disabled = false,
}: AccountMenuProps) {
  const palette = usePalette();

  const styles =
    useThemedStyles(baseStyles);

  return (
    <Pressable
      accessibilityRole="button"

      accessibilityLabel={label}

      accessibilityState={{
        disabled,
      }}

      disabled={disabled}

      onPress={onPress}

      style={[
        styles.menuItem,

        disabled && {
          opacity: 0.6,
        },
      ]}
    >
      <View style={styles.menuIcon}>
        {icon}
      </View>

      <View style={styles.menuIdentity}>
        <Text style={styles.menuText}>
          {label}
        </Text>

        {description ? (
          <Text style={styles.menuDescription}>
            {description}
          </Text>
        ) : null}
      </View>

      <ChevronRight
        size={18}

        color={palette.secondary}
      />
    </Pressable>
  );
}

/* =====================================================
   ACCOUNT CONTENT
===================================================== */

function AccountContent({
  customer,
}: {
  customer: CustomerSession;
}) {
  const router = useRouter();

  const queryClient = useQueryClient();

  const palette = usePalette();

  const ui = useUI();

  const styles =
    useThemedStyles(baseStyles);

  const displayMode = useAppearance(
    state => state.displayMode,
  );

  const setDisplayMode = useAppearance(
    state => state.setDisplayMode,
  );

  const {
    client,
    user,
    ready,
    displayName,
  } = customer;

  const [profileName, setProfileName] =
    useState('');

  const [editingName, setEditingName] =
    useState(false);

  const [busy, setBusy] =
    useState(false);

  const [contactBusy, setContactBusy] =
    useState(false);

  const [error, setError] =
    useState('');

  const [message, setMessage] =
    useState('');

  /* ===================================================
     CUSTOMER PROFILE
  =================================================== */

  async function saveName() {
    if (!client || !user || busy) {
      return;
    }

    const name =
      normalizeDisplayName(profileName);

    setError('');

    setMessage('');

    if (
      name.length < 2 ||
      name.length > 80
    ) {
      setError(
        'Enter a valid display name.',
      );

      return;
    }

    setBusy(true);

    try {
      const current =
        await client.auth.getSession();

      if (
        current.error ||

        current.data.session?.user.id !==
          user.id
      ) {
        throw new Error(
          'Your account changed. Please try again.',
        );
      }

      const result =
        await client.auth.updateUser({
          data: {
            full_name: name,
          },
        });

      if (result.error) {
        throw result.error;
      }

      if (
        result.data.user?.id !== user.id
      ) {
        throw new Error(
          'Unable to verify your profile update.',
        );
      }

      setProfileName(name);

      setEditingName(false);

      setMessage(
        'Your profile has been updated.',
      );
    } catch (issue) {
      setError(
        issue instanceof Error

          ? issue.message

          : 'Unable to save your profile.',
      );
    } finally {
      setBusy(false);
    }
  }

  function editProfile() {
    setProfileName(displayName);

    setEditingName(true);

    setError('');

    setMessage('');
  }

  /* ===================================================
     CUSTOMER SIGN OUT AND PRIVATE CACHE CLEANUP
  =================================================== */

  async function signOut() {
    if (!client || busy) {
      return;
    }

    setBusy(true);

    setError('');

    setMessage('');

    try {
      const viewer =
        user?.id ?? null;

      if (viewer) {
        const current =
          await client.auth.getSession();

        if (
          current.error ||

          current.data.session?.user.id !==
            viewer
        ) {
          throw new Error(
            'Your account changed. Please try again.',
          );
        }

        await detachCustomerPush(
          viewer,
        ).catch(() => {});

        const privateKeys = [
          customerDeliveryKey(viewer),

          orderHistoryKey(viewer),

          engagementQueryKey(
            viewer,
            'inbox',
          ),

          engagementQueryKey(
            viewer,
            'journal',
          ),

          [
            'customer-notification-preferences',
            viewer,
          ] as const,
        ];

        await Promise.all(
          privateKeys.map(queryKey =>
            queryClient.cancelQueries({
              queryKey,
              exact: true,
            }),
          ),
        );

        // Recheck identity after asynchronous work.
        // Do not sign out a different customer.

        const latest =
          await client.auth.getSession();

        if (
          latest.error ||

          latest.data.session?.user.id !==
            viewer
        ) {
          throw new Error(
            'Your account changed. Please try again.',
          );
        }

        const result =
          await client.auth.signOut({
            scope: 'local',
          });

        if (result.error) {
          throw result.error;
        }

        for (const queryKey of privateKeys) {
          queryClient.removeQueries({
            queryKey,
            exact: true,
          });
        }
      } else {
        const result =
          await client.auth.signOut({
            scope: 'local',
          });

        if (result.error) {
          throw result.error;
        }
      }

      setProfileName('');

      setEditingName(false);

      router.navigate(HOME_PATH);
    } catch (issue) {
      setError(
        issue instanceof Error

          ? issue.message

          : 'Unable to sign out.',
      );
    } finally {
      setBusy(false);
    }
  }

  /* ===================================================
     CUSTOMER SUPPORT
  =================================================== */

  async function contactStore() {
    if (contactBusy) {
      return;
    }

    setContactBusy(true);

    setError('');

    const controller =
      new AbortController();

    const timeout = setTimeout(
      () => controller.abort(),

      15_000,
    );

    try {
      const number =
        await getOrderingNumber(
          controller.signal,
        );

      if (controller.signal.aborted) {
        throw new Error(
          'Connection timed out.',
        );
      }

      await openWhatsApp(
        number,

        'Hello Golden Rose Perfume. I would like some assistance.',
      );
    } catch (issue) {
      setError(
        controller.signal.aborted

          ? 'Connection timed out. Please try again.'

          : issue instanceof Error

            ? issue.message

            : 'Customer support is unavailable.',
      );
    } finally {
      clearTimeout(timeout);

      setContactBusy(false);
    }
  }

  /* ===================================================
     CUSTOMER IDENTITY PRESENTATION
  =================================================== */

  const initials =
    displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(
        word =>
          Array.from(word)[0]
            ?.toUpperCase() ?? '',
      )
      .join('');

  const visibleError =
    error || customer.error;

  /* ===================================================
     ACCOUNT INTERFACE
  =================================================== */

  return (
    <Screen
      title={
        user
          ? 'Your account'
          : undefined
      }

      subtitle={
        user

          ? 'Your profile and shopping preferences'

          : undefined
      }
    >
      {/* CUSTOMER IDENTITY */}

      {!ready ? (
        <Loading />
      ) : user ? (
        <View style={ui.panel}>
          <View style={ui.row}>
            <View style={styles.avatar}>
              {initials ? (
                <Text style={styles.initials}>
                  {initials}
                </Text>
              ) : (
                <UserRound
                  size={28}

                  color={palette.goldDark}
                />
              )}
            </View>

            <View style={styles.profileIdentity}>
              <Text style={styles.profileName}>
                {displayName ||
                  'Your profile'}
              </Text>

              <Text style={ui.muted}>
                {user.email ||
                  'Golden Rose customer'}
              </Text>

              <Text style={styles.memberLabel}>
                Golden Rose customer
              </Text>
            </View>

            {!editingName ? (
              <Pressable
                accessibilityRole="button"

                accessibilityLabel="Edit profile"

                disabled={busy}

                onPress={editProfile}

                style={styles.iconButton}
              >
                <Pencil
                  size={20}

                  color={palette.goldDark}
                />
              </Pressable>
            ) : null}
          </View>

          {editingName ? (
            <>
              <Text style={styles.label}>
                Your name
              </Text>

              <TextInput
                style={ui.input}

                value={profileName}

                onChangeText={setProfileName}

                editable={!busy}

                autoComplete="name"

                autoCapitalize="words"

                maxLength={80}

                accessibilityLabel="Your name"

                placeholder="Enter your name"

                placeholderTextColor={
                  palette.muted
                }
              />

              <Button
                disabled={busy}

                onPress={() => {
                  void saveName();
                }}
              >
                {busy

                  ? 'Saving...'

                  : 'Save changes'}
              </Button>

              <Button
                secondary

                disabled={busy}

                onPress={() => {
                  setEditingName(false);

                  setProfileName(
                    displayName,
                  );
                }}
              >
                Cancel
              </Button>
            </>
          ) : !displayName ? (
            <Button
              secondary

              onPress={editProfile}
            >
              Add your name
            </Button>
          ) : null}
        </View>
      ) : (
        <View style={styles.authContainer}>
          <View style={ui.panel}>
            <Text style={ui.title}>
              Your account
            </Text>

            <Text style={ui.muted}>
              Sign in to manage your profile,
              save delivery details, view order
              requests and enjoy personalized
              fragrance discovery.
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

            <Button
              secondary

              onPress={() =>
                router.push({
                  pathname: '/auth',

                  params: {
                    mode: 'register',

                    returnTo: '/account',
                  },
                })
              }
            >
              Create account
            </Button>
          </View>
        </View>
      )}

      {/* ACCOUNT FEEDBACK */}

      {visibleError ? (
        <Text
          accessibilityLiveRegion="polite"

          style={ui.error}
        >
          {visibleError}
        </Text>
      ) : null}

      {message ? (
        <View
          accessibilityLiveRegion="polite"

          style={styles.successNotice}
        >
          <Check
            size={19}

            color={palette.success}
          />

          <Text style={styles.successText}>
            {message}
          </Text>
        </View>
      ) : null}

      {/* SHOPPING AND ORDER MANAGEMENT */}

      <View style={ui.panel}>
        <Text
          accessibilityRole="header"

          style={ui.sectionTitle}
        >
          Your shopping
        </Text>

        {user ? (
          <>
            <AccountMenuItem
              label="My order requests"

              description="View your requests and their current status"

              icon={
                <ClipboardList
                  size={22}

                  color={palette.goldDark}
                />
              }

              onPress={() =>
                router.push('/order-history')
              }
            />

            <AccountMenuItem
              label="Delivery details"

              description="Saved phone number and delivery addresses"

              icon={
                <MapPin
                  size={22}

                  color={palette.goldDark}
                />
              }

              onPress={() =>
                router.push('/delivery-details')
              }
            />
          </>
        ) : null}

        <AccountMenuItem
          label="My wishlist"

          description="Your saved fragrances"

          icon={
            <Heart
              size={22}

              color={palette.goldDark}
            />
          }

          onPress={() =>
            router.navigate('/wishlist')
          }
        />

        <AccountMenuItem
          label="Shopping bag"

          description="Review your selected products"

          icon={
            <ShoppingBag
              size={22}

              color={palette.goldDark}
            />
          }

          onPress={() =>
            router.navigate('/bag')
          }
        />
      </View>

      {/* CUSTOMER EDUCATION AND COMMUNICATION */}

      <View style={ui.panel}>
        <Text
          accessibilityRole="header"

          style={ui.sectionTitle}
        >
          Discover and stay connected
        </Text>

        <AccountMenuItem
          label="Notifications"

          description="Store news, announcements and updates"

          icon={
            <Bell
              size={22}

              color={palette.goldDark}
            />
          }

          onPress={() =>
            router.push('/notifications')
          }
        />

        <AccountMenuItem
          label="Fragrance Journal"

          description="Fragrance education, care and inspiration"

          icon={
            <BookOpen
              size={22}

              color={palette.goldDark}
            />
          }

          onPress={() =>
            router.push('/fragrance-journal')
          }
        />

        <Button
          secondary

          onPress={() =>
            router.push({
              pathname: '/notifications',

              params: {
                preferences: '1',
              },
            })
          }
        >
          Notification preferences
        </Button>
      </View>

      {/* CUSTOMER DISPLAY MODE */}

      <View
        style={ui.panel}

        accessibilityRole="radiogroup"

        accessibilityLabel="Appearance"
      >
        <Text
          accessibilityRole="header"

          style={ui.sectionTitle}
        >
          Appearance
        </Text>

        <Text style={ui.muted}>
          Choose a display mode
          for this device.
        </Text>

        <View style={styles.appearanceOptions}>
          {displayModes.map(mode => {
            const selected =
              mode === displayMode;

            return (
              <Pressable
                key={mode}

                accessibilityRole="radio"

                accessibilityState={{
                  selected,
                  checked: selected,
                }}

                onPress={() =>
                  setDisplayMode(mode)
                }

                style={[
                  styles.appearanceOption,

                  {
                    backgroundColor:
                      selected

                        ? palette.cream

                        : palette.surface,

                    borderColor:
                      selected

                        ? palette.goldDark

                        : palette.border,
                  },
                ]}
              >
                <Text
                  style={{
                    color:
                      selected

                        ? palette.goldDark

                        : palette.text,

                    fontWeight: '600',
                  }}
                >
                  {mode[0].toUpperCase() +
                    mode.slice(1)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={ui.small}>
          System follows your device
          appearance automatically.
        </Text>
      </View>

      {/* PRIVACY AND SECURITY */}

      <View style={ui.panel}>
        <Text
          accessibilityRole="header"

          style={ui.sectionTitle}
        >
          Account settings
        </Text>

        <AccountMenuItem
          label="Privacy and security"

          description="Personal data, Amara preferences and account deletion"

          icon={
            <ShieldCheck
              size={22}

              color={palette.goldDark}
            />
          }

          disabled={busy}

          onPress={() =>
            router.push('/privacy-security')
          }
        />
      </View>

      {/* CUSTOMER SUPPORT */}

      <View style={ui.panel}>
        <Text
          accessibilityRole="header"

          style={ui.sectionTitle}
        >
          Customer support
        </Text>

        <AccountMenuItem
          label={
            contactBusy

              ? 'Connecting...'

              : 'Contact us on WhatsApp'
          }

          description="Speak with Golden Rose"

          icon={
            <WhatsAppIcon size={22} />
          }

          disabled={contactBusy}

          onPress={() => {
            void contactStore();
          }}
        />
      </View>

      {/* SIGN OUT */}

      {user ? (
        <Button
          secondary

          disabled={busy}

          onPress={() => {
            void signOut();
          }}
        >
          {busy

            ? 'Please wait...'

            : 'Sign out'}
        </Button>
      ) : null}

      <Text style={styles.footer}>
        Golden Rose Perfume
      </Text>
    </Screen>
  );
}

/* =====================================================
   ACCOUNT-SCOPED ENTRY
===================================================== */

export default function AccountScreen() {
  const customer =
    useCustomerSession();

  return (
    <AccountContent
      key={
        customer.user?.id ?? 'guest'
      }

      customer={customer}
    />
  );
}

/* =====================================================
   RESPONSIVE THEMED STYLES
===================================================== */

const baseStyles = StyleSheet.create({
  appearanceOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },

  appearanceOption: {
    flexGrow: 1,
    minWidth: 72,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
  },

  authContainer: {
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
  },

  avatar: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },

  initials: {
    color: colors.goldDark,
    fontSize: 21,
    fontWeight: '700',
  },

  profileIdentity: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },

  profileName: {
    fontSize: 21,
    color: colors.text,
    fontWeight: '700',
  },

  memberLabel: {
    color: colors.goldDark,
    fontSize: 11,
    fontWeight: '600',
  },

  label: {
    color: colors.text,
    fontWeight: '600',
    fontSize: 13,
  },

  iconButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },

  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 62,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },

  menuIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },

  menuIdentity: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },

  menuText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '600',
  },

  menuDescription: {
    color: colors.secondary,
    fontSize: 12,
    lineHeight: 18,
  },

  successNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    padding: 14,
    backgroundColor: colors.cream,
    borderRadius: 12,
  },

  successText: {
    flex: 1,
    color: colors.success,
    fontSize: 14,
    lineHeight: 21,
  },

  footer: {
    fontSize: 12,
    color: colors.goldDark,
    textAlign: 'center',
    paddingVertical: 12,
  },
});