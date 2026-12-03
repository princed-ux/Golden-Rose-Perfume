import { HOME_PATH, SHOP_PATH } from '../lib/shopping-routes';

import {
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';

import {
  useLocalSearchParams,
  useRouter,
} from 'expo-router';

import {
  SafeAreaView,
} from 'react-native-safe-area-context';

import { finishCustomerIntroduction } from '../lib/customer-entry';

import { Image } from 'expo-image';
import collectionPhoto from '../../assets/onboarding/collection.jpg';
import { createURL } from 'expo-linking';

import {
  ArrowRight,
  Eye,
  EyeOff,
} from 'lucide-react-native';

import {
  useCustomerSession,
  normalizeDisplayName,
  utf8Length,
} from '../lib/customer-auth';

import {
  Button,
  getOrderingNumber,
  openWhatsApp,
  useUI,
} from '../components/commerce';

import {
  SeasonalBackground,
} from '../components/seasonal-background';

import {
  WhatsAppIcon,
} from '../components/whatsapp-icon';

import {
  colors,
  typography,
  usePalette,
  useThemedStyles,
} from '../theme/brand';

type Mode = 'login' | 'register' | 'recover' | 'reset';

function destination(value: unknown) {
  switch (value) {
    case '/shop':
      return SHOP_PATH;
    case '/bag':
    case '/wishlist':
    case '/account':
      return value;
    default:
      return HOME_PATH;
  }
}

export default function AuthenticationScreen() {
  const router = useRouter();

  const params = useLocalSearchParams<{
    mode?: string;
    returnTo?: string;
    product?: string;
    name?: string;
    code?: string;
    error_code?: string;
  }>();

  const palette = usePalette();
  const ui = useUI();

  const styles =
    useThemedStyles(baseStyles);

  const customer =
    useCustomerSession();

  const { width, fontScale } =
    useWindowDimensions();

  const tablet =
    width >= 850 &&
    fontScale <= 1.3;

  const [mode, setMode] = useState<Mode>(
    params.mode === 'register'
      ? 'register'
      : params.mode === 'reset'
        ? 'reset'
        : 'login',
  );

  const [fullName, setFullName] =
    useState('');

  const [email, setEmail] =
    useState('');

  const [password, setPassword] =
    useState('');

  const [confirmation, setConfirmation] =
    useState('');

  const [visible, setVisible] =
    useState(false);

  const [submitting, setBusy] =
    useState(false);

  const [contactBusy, setContactBusy] =
    useState(false);

  const [error, setError] =
    useState('');

  const [message, setMessage] =
    useState('');

  const completing = useRef(false);

  const registering = mode === 'register';
  const recovering = mode === 'recover';
  const resetting = mode === 'reset';
  const [verifiedRecovery, setVerifiedRecovery] = useState(false);
  const handledCode = useRef('');
  const requestInFlight = useRef(false);
  const { code, error_code: linkError, mode: linkMode } = params;
  const busy = submitting || Boolean(code && customer.client);
  const visibleError = error || customer.error || (linkError ? 'This email link is invalid or expired. Request a new link and try again.' : '');

  useEffect(() => {
    if (!customer.client || !code || handledCode.current === code) return;

    handledCode.current = code;
    let recoveryToken: string | undefined;
    const { data: { subscription } } = customer.client.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') recoveryToken = session?.access_token;
    });
    void customer.client.auth.exchangeCodeForSession(code).then(result => {
      if (result.error) throw result.error;
      const isRecovery = recoveryToken !== undefined && recoveryToken === result.data.session?.access_token;
      if (linkMode === 'reset' && !isRecovery) {
        throw new Error('This link cannot be used to reset a password.');
      }
      if (isRecovery) {
        setVerifiedRecovery(true);
        setMode('reset');
      } else {
        setMessage('Your email address is verified.');
      }
    }).catch(() => {
      setMode(linkMode === 'reset' ? 'recover' : 'login');
      setError('This link could not be verified. Request a new link and open it on this device.');
    }).finally(() => {
      subscription.unsubscribe();
      router.setParams({ code: '' });
    });
  }, [code, customer.client, linkMode, router]);

  async function complete() {
    if (completing.current) return;

    completing.current = true;

    await finishCustomerIntroduction();

    if (params.returnTo === '/shop' && /^[a-zA-Z0-9_-]{1,128}$/.test(params.product ?? '') && params.product) {
      router.replace({ pathname: '/shop/[product]', params: { product: params.product, name: params.name ?? '' } });
      return;
    }
    router.replace(destination(params.returnTo));
  }

  function changeMode(next: Mode) {
    if (busy) return;
    setMode(next);
    setPassword('');
    setConfirmation('');
    setVisible(false);
    setError('');
    setMessage('');
  }

  async function submit() {
    if (
      busy ||
      requestInFlight.current ||
      !customer.client
    ) {
      return;
    }

    setError('');
    setMessage('');

    const address =
      email.trim().toLowerCase();

    const name =
      normalizeDisplayName(fullName);

    if (!resetting && (address.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address))) {
      setError(
        'Enter a valid email address.',
      );
      return;
    }

    if (!recovering && !password) {
      setError('Enter your password.');
      return;
    }

    if (resetting && !verifiedRecovery) return;

    if (registering || resetting) {
      if (registering && name.length < 2) {
        setError('Enter your full name.');
        return;
      }

      if (
        password.length < 8 ||
        utf8Length(password) > 72
      ) {
        setError(
          'Use at least eight characters and no more than 72 bytes.',
        );
        return;
      }

      if (password !== confirmation) {
        setError(
          'The passwords do not match.',
        );
        return;
      }
    }

    requestInFlight.current = true;
    setBusy(true);

    try {
      if (recovering) {
        const redirectTo = createURL('auth', { queryParams: { mode: 'reset' } });
        const { error } = await customer.client.auth.resetPasswordForEmail(address, { redirectTo });
        if (error) throw error;
        setMessage('If an account exists for this address, open the reset link from your email on this device.');
        return;
      }

      if (resetting) {
        const { error } = await customer.client.auth.updateUser({ password });
        if (error) throw error;
        setVerifiedRecovery(false);
        setPassword('');
        setConfirmation('');
        setMode('login');
        setMessage('Your password was updated.');
        return;
      }

      if (registering) {
        const result =
          await customer.client.auth.signUp({
            email: address,
            password,

            options: {
              emailRedirectTo: createURL('auth', { queryParams: { mode: 'login', returnTo: destination(params.returnTo) } }),
              data: {
                full_name: name,
              },
            },
          });

        if (result.error) {
          throw result.error;
        }

        setPassword('');
        setConfirmation('');
        setVisible(false);

        if (!result.data.session) {
          setMode('login');

          setMessage(
            'Check your email on this device for a verification link. If you already have an account, sign in or reset your password.',
          );

          return;
        }
      } else {
        const result =
          await customer.client.auth
            .signInWithPassword({
              email: address,
              password,
            });

        if (result.error) {
          throw result.error;
        }

        if (!result.data.session) {
          throw new Error(
            'Unable to establish your session.',
          );
        }
      }

      await complete();
    } catch (issue) {
      setError(
        issue instanceof Error
          ? issue.message
          : 'Unable to complete authentication.',
      );
    } finally {
      requestInFlight.current = false;
      setBusy(false);
    }
  }

  async function contactStore() {
    if (contactBusy) return;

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

      await openWhatsApp(
        number,

        'Hello Golden Rose Perfume. I would like some assistance.',
      );
    } catch (issue) {
      setError(
        issue instanceof Error
          ? issue.message
          : 'Unable to contact Golden Rose.',
      );
    } finally {
      clearTimeout(timeout);
      setContactBusy(false);
    }
  }

  return (
    <SafeAreaView
      style={styles.root}
    >
      <SeasonalBackground />

      <KeyboardAvoidingView
        style={styles.flex}

        behavior={
          Platform.OS === 'ios'
            ? 'padding'
            : undefined
        }
      >
        <ScrollView
          style={styles.flex}

          contentContainerStyle={
            styles.scroll
          }

          keyboardShouldPersistTaps="handled"

          showsVerticalScrollIndicator={false}
        >
          <View
            style={[
              styles.shell,

              tablet &&
                styles.tabletShell,
            ]}
          >
            {tablet ? (
              <View style={styles.editorial}>
                <Image
                  alt=""
                  source={collectionPhoto}

                  style={styles.editorialImage}
                  contentFit="cover"
                  accessible={false}
                />

                <View
                  style={styles.editorialOverlay}
                >
                  <Text
                    style={styles.editorialTitle}
                  >
                    Discover the beauty of fragrance.
                  </Text>
                </View>
              </View>
            ) : null}

            <View style={styles.form}>
              <View style={styles.brandArea}>
                <Text style={styles.brand}>
                  Golden Rose
                </Text>

                <Text style={styles.brandCaption}>
                  PERFUME
                </Text>
              </View>

              {customer.ready &&
              customer.user && !recovering && !resetting ? (
                <>
                  <Text style={styles.title}>
                    {customer.firstName
                      ? `Hello, ${customer.firstName}`
                      : 'Welcome back'}
                  </Text>

                  <Text style={ui.muted}>
                    {message || 'You are signed in.'}
                  </Text>

                  <Button
                    onPress={() => {
                      void complete();
                    }}
                  >
                    Continue shopping
                  </Button>
                </>
              ) : (
                <>
                  <View style={styles.heading}>
                    <Text
                      accessibilityRole="header"

                      style={styles.title}
                    >
                      {resetting ? 'Choose a new password' : recovering ? 'Reset your password' : registering ? 'Create your account' : 'Welcome back'}
                    </Text>

                    <Text style={ui.muted}>
                      {resetting ? 'Use the verified email link to create a new password.' : recovering ? 'Enter your email to request a secure reset link.' : registering ? 'Your personal fragrance experience begins here.' : 'Sign in to continue shopping.'}
                    </Text>
                  </View>

                  {registering ? (
                    <View style={styles.field}>
                      <Text style={styles.label}>
                        Full name
                      </Text>

                      <TextInput
                        value={fullName}
                        onChangeText={setFullName}
                        style={ui.input}
                        editable={!busy}
                        autoComplete="name"
                        autoCapitalize="words"
                        textContentType="name"
                        maxLength={80}
                        placeholder="Your full name"

                        placeholderTextColor={
                          palette.muted
                        }

                        accessibilityLabel={
                          'Full name'
                        }
                      />
                    </View>
                  ) : null}

                  {!resetting ? <View style={styles.field}>
                    <Text style={styles.label}>
                      Email address
                    </Text>

                    <TextInput
                      value={email}
                      onChangeText={setEmail}
                      style={ui.input}
                      editable={!busy}
                      autoCapitalize="none"
                      autoCorrect={false}
                      autoComplete="email"
                      keyboardType="email-address"
                      textContentType="emailAddress"
                      maxLength={254}
                      placeholder="you@example.com"

                      placeholderTextColor={
                        palette.muted
                      }

                      accessibilityLabel={
                        'Email address'
                      }
                    />
                  </View> : null}

                  {!recovering && (!resetting || verifiedRecovery) ? <View style={styles.field}>
                    <Text style={styles.label}>
                      Password
                    </Text>

                    <View style={styles.password}>
                      <TextInput
                        value={password}
                        onChangeText={setPassword}

                        style={
                          styles.passwordInput
                        }

                        editable={!busy}

                        secureTextEntry={
                          !visible
                        }

                        autoCapitalize="none"
                        autoCorrect={false}

                        autoComplete={
                          registering || resetting
                            ? 'new-password'
                            : 'current-password'
                        }

                        textContentType={
                          registering || resetting
                            ? 'newPassword'
                            : 'password'
                        }

                        maxLength={256}
                        placeholder="Your password"

                        placeholderTextColor={
                          palette.muted
                        }

                        accessibilityLabel={
                          'Password'
                        }
                      />

                      <Pressable
                        accessibilityRole="button"

                        accessibilityLabel={
                          visible
                            ? 'Hide password'
                            : 'Show password'
                        }

                        onPress={() =>
                          setVisible(value => !value)
                        }

                        style={styles.eye}
                      >
                        {visible ? (
                          <EyeOff
                            size={21}
                            color={palette.secondary}
                          />
                        ) : (
                          <Eye
                            size={21}
                            color={palette.secondary}
                          />
                        )}
                      </Pressable>
                    </View>
                  </View> : null}

                  {registering || (resetting && verifiedRecovery) ? (
                    <View style={styles.field}>
                      <Text style={styles.label}>
                        Confirm password
                      </Text>

                      <TextInput
                        value={confirmation}
                        onChangeText={setConfirmation}
                        style={ui.input}
                        editable={!busy}
                        secureTextEntry={!visible}
                        autoCapitalize="none"
                        autoCorrect={false}
                        autoComplete="new-password"
                        textContentType="newPassword"
                        maxLength={256}

                        placeholder={
                          'Repeat your password'
                        }

                        placeholderTextColor={
                          palette.muted
                        }

                        accessibilityLabel={
                          'Confirm password'
                        }
                      />
                    </View>
                  ) : null}

                  {visibleError ? (
                    <Text
                      accessibilityLiveRegion="polite"
                      style={ui.error}
                    >
                      {visibleError}
                    </Text>
                  ) : null}

                  {message ? (
                    <Text
                      accessibilityLiveRegion="polite"

                      style={{
                        color: palette.success,
                        lineHeight: 22,
                        fontSize: 14,
                      }}
                    >
                      {message}
                    </Text>
                  ) : null}

                  <Pressable
                    accessibilityRole="button"

                    disabled={
                      busy ||
                      (resetting && !verifiedRecovery) ||
                      !customer.ready ||
                      !customer.client
                    }

                    accessibilityState={{
                      disabled:
                        busy ||
                        (resetting && !verifiedRecovery) ||
                        !customer.ready ||
                        !customer.client,
                    }}

                    onPress={() => {
                      void submit();
                    }}

                    style={[
                      styles.submit,

                      (
                        busy ||
                        (resetting && !verifiedRecovery) ||
                        !customer.ready ||
                        !customer.client
                      ) && {
                        opacity: 0.55,
                      },
                    ]}
                  >
                    <Text style={styles.submitText}>
                      {busy
                        ? 'Please wait...'
                        : resetting ? 'Update password' : recovering ? 'Send reset link' : registering ? 'Create account' : 'Sign in'}
                    </Text>

                    {busy ? <ActivityIndicator color="#FFFFFF" /> : <ArrowRight size={19} color="#FFFFFF" />}
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => changeMode(registering || recovering || resetting ? 'login' : 'register')}
                    style={styles.switchMode}
                  >
                    <Text style={styles.link}>
                      {recovering || resetting ? 'Back to sign in' : registering
                        ? 'Already have an account? Sign in'
                        : 'New to Golden Rose? Create an account'}
                    </Text>
                  </Pressable>

                  {mode === 'login' || (resetting && !verifiedRecovery) ? (
                    <Pressable accessibilityRole="button" disabled={busy} onPress={() => changeMode('recover')} style={styles.switchMode}>
                      <Text style={styles.link}>{resetting ? 'Request a new reset link' : 'Forgot password?'}</Text>
                    </Pressable>
                  ) : null}

                  <View style={styles.divider}>
                    <View style={styles.line} />

                    <Text style={ui.small}>
                      or
                    </Text>

                    <View style={styles.line} />
                  </View>

                  <Button
                    secondary
                    disabled={busy}

                    onPress={() => {
                      void complete();
                    }}
                  >
                    Continue as guest
                  </Button>
                </>
              )}

              <Pressable
                accessibilityRole="button"
                disabled={contactBusy}

                onPress={() => {
                  void contactStore();
                }}

                style={styles.support}
              >
                <WhatsAppIcon size={23} />

                <Text style={styles.supportText}>
                  {contactBusy
                    ? 'Connecting...'
                    : 'Contact us on WhatsApp'}
                </Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const baseStyles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },

  flex: {
    flex: 1,
  },

  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingVertical: 30,
  },

  shell: {
    width: '100%',
    maxWidth: 470,
    alignSelf: 'center',
    gap: 36,
  },

  tabletShell: {
    maxWidth: 1080,
    flexDirection: 'row',
    alignItems: 'stretch',
  },

  editorial: {
    flex: 1,
    minHeight: 580,
    borderRadius: 26,
    overflow: 'hidden',
  },

  editorialImage: {
    width: '100%',
    height: '100%',
    position: 'absolute',
  },

  editorialOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: '#00000020',
    padding: 30,
  },

  editorialTitle: {
    fontFamily: typography.editorial,
    fontSize: 40,
    color: '#FFFFFF',
    maxWidth: 340,
  },

  form: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
    gap: 18,
  },

  brandArea: {
    alignItems: 'center',
    gap: 5,
    paddingVertical: 20,
  },

  brand: {
    fontFamily: typography.editorial,
    fontSize: 33,
    fontWeight: '700',
    color: colors.goldDark,
  },

  brandCaption: {
    fontSize: 10,
    letterSpacing: 6,
    color: colors.secondary,
  },

  heading: {
    gap: 8,
    marginBottom: 5,
  },

  title: {
    fontFamily: typography.editorial,
    fontSize: 33,
    color: colors.text,
    fontWeight: '500',
  },

  field: {
    gap: 8,
  },

  label: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },

  password: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 54,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },

  passwordInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: colors.text,
    fontSize: 16,
  },

  eye: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },

  submit: {
    minHeight: 56,
    borderRadius: 14,
    backgroundColor: colors.espresso,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    paddingVertical: 14,
    gap: 14,
  },

  submitText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },

  switchMode: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },

  link: {
    color: colors.goldDark,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 22,
  },

  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },

  line: {
    height: 1,
    flex: 1,
    backgroundColor: colors.border,
  },

  support: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 10,
  },

  supportText: {
    color: colors.secondary,
    fontSize: 13,
    fontWeight: '500',
  },
});
