import { detachCustomerPush } from '../lib/customer-push';
import { HOME_PATH } from '../lib/shopping-routes';

import {
  useState,
} from 'react';

import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  useRouter,
} from 'expo-router';

import {
  Heart,
  ShoppingBag,
  UserRound,
  ChevronRight,
  Pencil,
  Check,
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

import { WhatsAppIcon } from '../components/whatsapp-icon';

import {
  colors,
  displayModes,
  useAppearance,
  usePalette,
  useThemedStyles,
} from '../theme/brand';

export default function AccountScreen() {
  const router = useRouter();

  const palette = usePalette();
  const displayMode = useAppearance(state => state.displayMode);
  const setDisplayMode = useAppearance(state => state.setDisplayMode);
  const ui = useUI();
  const styles = useThemedStyles(baseStyles);

  const customer = useCustomerSession();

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

  async function saveName() {
    if (!client || !user || busy) return;

    const name =
      normalizeDisplayName(profileName);

    setError('');
    setMessage('');

    if (name.length < 2) {
      setError('Enter a valid display name.');
      return;
    }

    setBusy(true);

    try {
      const result =
        await client.auth.updateUser({
          data: {
            full_name: name,
          },
        });

      if (result.error) throw result.error;

      if (result.data.user?.id !== user.id) {
        throw new Error(
          'Unable to verify your profile update.',
        );
      }

      setProfileName(name);
      setEditingName(false);
      setMessage('Your profile has been updated.');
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

  async function signOut() {
    if (!client || busy) return;

    setBusy(true);
    setError('');
    setMessage('');

    try {
      if (user) await detachCustomerPush(user.id).catch(() => {});
      const result =
        await client.auth.signOut({
          scope: 'local',
        });

      if (result.error) throw result.error;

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

  async function contactStore() {
    if (contactBusy) return;

    setContactBusy(true);
    setError('');

    const controller = new AbortController();

    const timeout = setTimeout(
      () => controller.abort(),
      15_000,
    );

    try {
      const number =
        await getOrderingNumber(
          controller.signal,
        );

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

  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(word =>
      Array.from(word)[0]?.toUpperCase() ?? '',
    )
    .join('');

  const visibleError =
    error || customer.error;

  return (
    <Screen
      title={user ? 'Your account' : undefined}
      subtitle={
        user
          ? 'Manage your personal information'
          : undefined
      }
    >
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
                {displayName || 'Your profile'}
              </Text>

              <Text style={ui.muted}>
                {user.email ??
                  'Golden Rose customer'}
              </Text>
            </View>

            {!editingName ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Edit profile"
                disabled={busy}
                onPress={() => {
                  setProfileName(displayName);
                  setEditingName(true);
                  setError('');
                  setMessage('');
                }}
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
                placeholderTextColor={palette.muted}
              />

              <Button
                disabled={busy}
                onPress={() => {
                  void saveName();
                }}
              >
                {busy ? 'Saving...' : 'Save changes'}
              </Button>

              <Button
                secondary
                disabled={busy}
                onPress={() => {
                  setEditingName(false);
                  setProfileName(displayName);
                }}
              >
                Cancel
              </Button>
            </>
          ) : !displayName ? (
            <Button
              secondary
              onPress={() => { setProfileName(displayName); setEditingName(true); }}
            >
              Add your name
            </Button>
          ) : null}
        </View>
      ) : (
        <View style={styles.authContainer}>
          <View style={ui.panel}>
            <Text style={ui.title}>Your account</Text>
            <Text style={ui.muted}>Sign in to manage your profile and save time when ordering.</Text>
            <Button onPress={() => router.push({ pathname: '/auth', params: { returnTo: '/account' } })}>Sign in</Button>
            <Button secondary onPress={() => router.push({ pathname: '/auth', params: { mode: 'register', returnTo: '/account' } })}>Create account</Button>
          </View>
        </View>
      )}

      <View style={ui.panel} accessibilityRole="radiogroup" accessibilityLabel="Appearance">
        <Text accessibilityRole="header" style={ui.sectionTitle}>Appearance</Text>
        <Text style={ui.muted}>Choose a display mode for this device.</Text>
        <View style={styles.appearanceOptions}>
          {displayModes.map(mode => {
            const selected = mode === displayMode;
            const label = mode[0].toUpperCase() + mode.slice(1);
            return (
              <Pressable
                key={mode}
                accessibilityRole="radio"
                accessibilityState={{ selected, checked: selected }}
                onPress={() => setDisplayMode(mode)}
                style={[
                  styles.appearanceOption,
                  { backgroundColor: selected ? palette.cream : palette.surface,
                    borderColor: selected ? palette.goldDark : palette.border },
                ]}
              >
                <Text style={{ color: selected ? palette.goldDark : palette.text, fontWeight: '600' }}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <Button secondary onPress={() => router.push({ pathname: '/notifications', params: { preferences: '1' } })}>
        Notifications and preferences
      </Button>

      {visibleError ? (
        <Text
          accessibilityLiveRegion="polite"
          style={ui.error}
        >
          {visibleError}
        </Text>
      ) : null}

      {message ? (
        <View style={styles.successNotice}>
          <Check size={19} color={palette.success} />

          <Text style={styles.successText}>
            {message}
          </Text>
        </View>
      ) : null}

      {user ? (
        <View style={ui.panel}>
          <Text style={ui.sectionTitle}>
            Shopping
          </Text>

          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.navigate('/wishlist')
            }
            style={styles.menuItem}
          >
            <Heart size={22} color={palette.goldDark} />

            <Text style={styles.menuText}>
              My wishlist
            </Text>

            <ChevronRight
              size={18}
              color={palette.secondary}
            />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.navigate('/bag')
            }
            style={styles.menuItem}
          >
            <ShoppingBag
              size={22}
              color={palette.goldDark}
            />

            <Text style={styles.menuText}>
              Shopping bag
            </Text>

            <ChevronRight
              size={18}
              color={palette.secondary}
            />
          </Pressable>
        </View>
      ) : null}

      <View style={ui.panel}>
        <Text style={ui.sectionTitle}>
          Customer support
        </Text>

        <Pressable
          accessibilityRole="button"
          disabled={contactBusy}
          onPress={() => {
            void contactStore();
          }}
          style={styles.menuItem}
        >
          <WhatsAppIcon size={22} />

          <Text style={styles.menuText}>
            {contactBusy
              ? 'Connecting...'
              : 'Contact us on WhatsApp'}
          </Text>

          <ChevronRight
            size={18}
            color={palette.secondary}
          />
        </Pressable>
      </View>

      {user ? (
        <Button
          secondary
          disabled={busy}
          onPress={() => {
            void signOut();
          }}
        >
          {busy ? 'Please wait...' : 'Sign out'}
        </Button>
      ) : null}

      <Text style={styles.footer}>
        Golden Rose Perfume
      </Text>
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  appearanceOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  appearanceOption: {
    flexGrow: 1, minWidth: 72, minHeight: 46, alignItems: 'center',
    justifyContent: 'center', borderWidth: 1, borderRadius: 12, paddingHorizontal: 10,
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

  label: {
    color: colors.text,
    fontWeight: '600',
    fontSize: 13,
  },

  passwordField: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.surface,
  },

  passwordInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 52,
    paddingHorizontal: 14,
    color: colors.text,
    fontSize: 16,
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
    minHeight: 50,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },

  menuText: {
    flex: 1,
    minWidth: 0,
    color: colors.text,
    fontSize: 14,
    fontWeight: '500',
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
