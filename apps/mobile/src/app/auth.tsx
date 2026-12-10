
import { HOME_PATH, SHOP_PATH } from '../lib/shopping-routes';

import {
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Keyboard,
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

import { SafeAreaView } from 'react-native-safe-area-context';

import { Image } from 'expo-image';
import { createURL } from 'expo-linking';

import {
  ArrowRight,
  Eye,
  EyeOff,
  ShieldCheck,
} from 'lucide-react-native';

import collectionPhoto from '../../assets/onboarding/collection.jpg';
import goldenRoseLogo from '../../assets/brand/logo.png';

import {
  finishCustomerIntroduction,
} from '../lib/customer-entry';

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
  showMobileToast,
  dismissMobileToast,
} from '../components/mobile-toast';

import {
  colors,
  typography,
  usePalette,
  useThemedStyles,
} from '../theme/brand';

/* =====================================================
   GOLDEN ROSE — CUSTOMER AUTHENTICATION

   Supports:
   - Customer login and registration
   - Six-digit password recovery
   - Automatic OTP verification
   - Native OTP autofill and clipboard paste
   - Recovery session authorization
   - Global success and error notifications
   - Guest shopping
   - WhatsApp customer assistance
   - Phone and tablet layouts
   - Light, dark and seasonal appearances
===================================================== */

type Mode =
  | 'login'
  | 'register'
  | 'recover'
  | 'verify'
  | 'reset';

type RecoverySession = {
  accessToken: string;
  expires: number;
};

const OTP_PATTERN = /^[0-9]{6}$/;

const OTP_PARTIAL_PATTERN = /^[0-9]{0,6}$/;

const RECOVERY_SESSION_DURATION =
  15 * 60 * 1000;

/* =====================================================
   ALLOWED POST-AUTHENTICATION DESTINATIONS
===================================================== */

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

function validEmail(value: string) {
  return (
    value.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
  );
}

/* =====================================================
   SAFE CUSTOMER-FACING AUTHENTICATION ERRORS

   Avoid displaying internal API errors, response
   payloads or authentication implementation details.
===================================================== */

function readableAuthError(
  issue: unknown,
  mode: Mode,
): string {
  const error =
    typeof issue === 'object' && issue !== null
      ? issue as {
          code?: string;
          status?: number;
          name?: string;
          message?: string;
        }
      : {};

  if (
    error.status === 429 ||
    error.code === 'over_email_send_rate_limit'
  ) {
    return 'Too many attempts. Wait a moment and try again.';
  }

  if (error.code === 'invalid_credentials') {
    return 'Invalid email or password.';
  }

  if (error.code === 'email_not_confirmed') {
    return 'Confirm your email address before signing in.';
  }

  if (
    error.code === 'otp_expired' ||
    error.code === 'invalid_otp'
  ) {
    return 'The recovery code is invalid or expired. Use the latest code.';
  }

  if (error.code === 'weak_password') {
    return 'Choose a stronger password and try again.';
  }

  if (
    error.code === 'user_already_exists' ||
    error.code === 'email_exists'
  ) {
    return 'Try signing in or requesting a password reset.';
  }

  if (
    error.name === 'AuthRetryableFetchError' ||
    error.status === 0 ||
    /network|fetch|connection/i.test(
      error.message ?? '',
    )
  ) {
    return 'Unable to connect. Check your internet connection and try again.';
  }

  if (
    typeof error.status === 'number' &&
    error.status >= 500
  ) {
    return 'Golden Rose account services are temporarily unavailable.';
  }

  switch (mode) {
    case 'login':
      return 'Unable to sign in. Check your email and password and try again.';

    case 'register':
      return 'Your account could not be created. Try again or sign in.';

    case 'recover':
      return 'The recovery request could not be completed. Try again shortly.';

    case 'verify':
      return 'The recovery code could not be verified. Request a new code if necessary.';

    case 'reset':
      return 'Your password could not be updated. Please try again.';
  }
}

/* =====================================================
   SIX-DIGIT RECOVERY INPUT

   Six visible boxes use one real TextInput.

   This permits:
   - Full-code clipboard paste
   - Native iOS OTP autofill
   - Android OTP autofill
   - Numeric keyboard
   - Backspace and correction
   - Automatic submission after the sixth digit

   An eight-digit code is never silently truncated.

   React Native compatibility:
   - No unnecessary TextInput instance ref
   - No StyleSheet.absoluteFillObject
===================================================== */

function RecoveryCodeInput({
  value,
  onChange,
  disabled,
  invalid,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  invalid: boolean;
}) {
  const palette = usePalette();

  const [focused, setFocused] =
    useState(false);

  const activeIndex =
    Math.min(value.length, 5);

  return (
    <View style={otpStyles.container}>
      <Text
        style={[
          otpStyles.label,
          {
            color: palette.text,
          },
        ]}
      >
        Recovery code
      </Text>

      <View style={otpStyles.inputArea}>
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={otpStyles.cells}
        >
          {Array.from(
            { length: 6 },
            (_, index) => {
              const digit =
                value[index] ?? '';

              const active =
                focused &&
                index === activeIndex;

              return (
                <View
                  key={index}
                  style={[
                    otpStyles.cell,
                    {
                      backgroundColor: palette.surface,

                      borderColor: invalid
                        ? palette.danger
                        : active
                          ? palette.goldDark
                          : palette.border,

                      borderWidth: active ? 2 : 1,

                      opacity:
                        disabled ? 0.7 : 1,
                    },
                  ]}
                >
                  <Text
                    style={[
                      otpStyles.digit,
                      {
                        color: palette.text,
                      },
                    ]}
                  >
                    {digit}
                  </Text>

                  {active && !digit && (
                    <View
                      style={[
                        otpStyles.cursor,
                        {
                          backgroundColor:
                            palette.goldDark,
                        },
                      ]}
                    />
                  )}
                </View>
              );
            },
          )}
        </View>

        {/* Native input for typing, pasting and autofill */}

        <TextInput
          value={value}
          onChangeText={onChange}
          editable={!disabled}
          keyboardType="number-pad"
          inputMode="numeric"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          autoCapitalize="none"
          autoCorrect={false}
          caretHidden
          autoFocus={!disabled}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          accessibilityLabel="Recovery code"
          accessibilityHint={
            'Enter or paste the complete six-digit recovery code. Verification starts automatically.'
          }
          accessibilityState={{
            disabled,
          }}
          selectionColor={palette.gold}
          style={[
            otpStyles.realInput,
            {
              color: 'transparent',
            },
          ]}
        />
      </View>

      <Text
        style={[
          otpStyles.hint,
          {
            color: palette.secondary,
          },
        ]}
      >
        Enter or paste all six digits.
        Verification starts automatically.
      </Text>

      <View style={otpStyles.security}>
        <ShieldCheck
          size={16}
          color={palette.goldDark}
        />

        <Text
          style={[
            otpStyles.securityText,
            {
              color: palette.secondary,
            },
          ]}
        >
          Never share your recovery code.
        </Text>
      </View>
    </View>
  );
}

/* =====================================================
   MAIN AUTHENTICATION SCREEN
===================================================== */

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
        : params.mode === 'recover'
          ? 'recover'
          : params.mode === 'verify'
            ? 'verify'
            : 'login',
  );

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');

  const [visible, setVisible] = useState(false);

  const [submitting, setBusy] = useState(false);
  const [contactBusy, setContactBusy] = useState(false);

  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [recoverySession, setRecoverySession] =
    useState<RecoverySession | null>(null);

  /*
   * These refs are still required.
   *
   * They prevent duplicate navigation,
   * duplicate email-link processing and
   * simultaneous authentication submissions.
   */

  const completing = useRef(false);
  const handledCode = useRef('');
  const requestInFlight = useRef(false);

  const noticeId = useRef<number | null>(null);

  const registering = mode === 'register';
  const recovering = mode === 'recover';
  const verifying = mode === 'verify';
  const resetting = mode === 'reset';

  const verifiedRecovery =
    recoverySession !== null;

  const {
    code,
    error_code: linkError,
    mode: linkMode,
  } = params;

  const busy =
    submitting ||
    Boolean(code && customer.client);

  const visibleError =
    busy
      ? ''
      : error ||
        customer.error ||
        (
          linkError
            ? 'This email link is invalid or expired. Request a new link.'
            : ''
        );

  const submitDisabled =
    busy ||
    (resetting && !verifiedRecovery) ||
    (verifying && !OTP_PATTERN.test(recoveryCode)) ||
    !customer.ready ||
    !customer.client;

  /* ===================================================
     NOTIFICATION HELPERS
  =================================================== */

  function clearFeedback() {
    setError('');
    setMessage('');

    if (noticeId.current !== null) {
      dismissMobileToast(noticeId.current);
      noticeId.current = null;
    }
  }

  function reportError(
    text: string,
    title = 'Action unsuccessful',
  ) {
    setMessage('');
    setError(text);

    noticeId.current = showMobileToast({
      kind: 'error',
      title,
      message: text,
    });
  }

  function reportSuccess(
    text: string,
    title: string,
  ) {
    setError('');
    setMessage(text);

    noticeId.current = showMobileToast({
      kind: 'success',
      title,
      message: text,
    });
  }

  function reportInformation(
    text: string,
    title: string,
  ) {
    setError('');
    setMessage(text);

    noticeId.current = showMobileToast({
      kind: 'info',
      title,
      message: text,
    });
  }

  /* ===================================================
     EXISTING AUTHENTICATION EMAIL LINKS

     Preserve the recovery-event authorization.

     Merely navigating to the reset screen does
     not authorize a password change.
  =================================================== */

  useEffect(() => {
    if (
      !customer.client ||
      !code ||
      handledCode.current === code
    ) {
      return;
    }

    handledCode.current = code;

    let recoveryToken: string | undefined;

    const {
      data: {
        subscription,
      },
    } = customer.client.auth.onAuthStateChange(
      (event, session) => {
        if (event === 'PASSWORD_RECOVERY') {
          recoveryToken = session?.access_token;
        }
      },
    );

    void customer.client.auth
      .exchangeCodeForSession(code)
      .then(result => {
        if (result.error) {
          throw result.error;
        }

        const isRecovery =
          recoveryToken !== undefined &&
          recoveryToken ===
            result.data.session?.access_token;

        if (
          linkMode === 'reset' &&
          !isRecovery
        ) {
          throw new Error(
            'Invalid recovery session.',
          );
        }

        if (
          isRecovery &&
          recoveryToken
        ) {
          setRecoverySession({
            accessToken: recoveryToken,
            expires:
              Date.now() +
              RECOVERY_SESSION_DURATION,
          });

          setMode('reset');

          setPassword('');
          setConfirmation('');

          const text =
            'Your recovery link has been verified.';

          setError('');
          setMessage(text);

          noticeId.current = showMobileToast({
            kind: 'success',
            title: 'Recovery verified',
            message: text,
          });
        } else {
          const text =
            'Your email address is verified.';

          setMessage(text);

          noticeId.current = showMobileToast({
            kind: 'success',
            title: 'Email verified',
            message: text,
          });
        }
      })
      .catch(() => {
        setMode(
          linkMode === 'reset'
            ? 'recover'
            : 'login',
        );

        const text =
          'This link could not be verified. Request a new link and open it on this device.';

        setError(text);

        noticeId.current = showMobileToast({
          kind: 'error',
          title: 'Link verification failed',
          message: text,
        });
      })
      .finally(() => {
        subscription.unsubscribe();

        router.setParams({
          code: '',
        });
      });

  }, [
    code,
    customer.client,
    linkMode,
    router,
  ]);

  /* ===================================================
     COMPLETE CUSTOMER INTRODUCTION

     Preserve product-return navigation.
  =================================================== */

  async function complete() {
    if (completing.current) {
      return;
    }

    completing.current = true;

    try {
      await finishCustomerIntroduction();

      if (
        params.returnTo === '/shop' &&
        /^[a-zA-Z0-9_-]{1,128}$/.test(
          params.product ?? '',
        ) &&
        params.product
      ) {
        router.replace({
          pathname: '/shop/[product]',
          params: {
            product: params.product,
            name: params.name ?? '',
          },
        });

        return;
      }

      router.replace(
        destination(params.returnTo),
      );
    } catch {
      completing.current = false;

      reportError(
        'Your account is ready, but the next screen could not be opened. Please try again.',
      );
    }
  }

  /* ===================================================
     AUTHENTICATION MODE TRANSITIONS
  =================================================== */

  async function changeMode(next: Mode) {
    if (
      busy ||
      requestInFlight.current
    ) {
      return;
    }

    /*
     * Explicitly leaving a verified password
     * recovery session clears that authorization.
     */

    if (
      resetting &&
      recoverySession &&
      customer.client
    ) {
      requestInFlight.current = true;
      setBusy(true);

      try {
        const { data } =
          await customer.client.auth.getSession();

        if (
          data.session?.access_token ===
          recoverySession.accessToken
        ) {
          const { error } =
            await customer.client.auth.signOut({
              scope: 'local',
            });

          if (error) {
            throw error;
          }
        }
      } catch {
        reportError(
          'Unable to close the recovery session. Please try again.',
        );

        return;
      } finally {
        requestInFlight.current = false;
        setBusy(false);
      }
    }

    clearFeedback();

    setMode(next);
    setRecoverySession(null);
    setRecoveryCode('');
    setPassword('');
    setConfirmation('');
    setVisible(false);

    if (linkError) {
      router.setParams({
        error_code: '',
      });
    }
  }

  /* ===================================================
     EMAIL AND PASSWORD INPUT CHANGES

     Old errors disappear immediately.
  =================================================== */

  function updateEmail(value: string) {
    setEmail(value);

    if (
      verifying &&
      value !== email
    ) {
      setRecoveryCode('');
    }

    clearFeedback();
  }

  function updatePassword(value: string) {
    setPassword(value);
    clearFeedback();
  }

  function updateConfirmation(value: string) {
    setConfirmation(value);
    clearFeedback();
  }

  /* ===================================================
     AUTOMATIC SIX-DIGIT RECOVERY VERIFICATION

     Pass the newly entered value directly to submit.
     Do not read an outdated React state value.
  =================================================== */

  function updateRecoveryCode(raw: string) {
    if (
      busy ||
      requestInFlight.current
    ) {
      return;
    }

    const next = raw.replace(/\s/g, '');

    clearFeedback();

    if (!OTP_PARTIAL_PATTERN.test(next)) {
      reportError(
        'Enter exactly six numeric digits from your recovery email.',
        'Invalid recovery code',
      );

      return;
    }

    if (next === recoveryCode) {
      return;
    }

    setRecoveryCode(next);

    if (
      OTP_PATTERN.test(next) &&
      customer.ready &&
      customer.client
    ) {
      if (
        !validEmail(
          email.trim().toLowerCase(),
        )
      ) {
        reportError(
          'Enter a valid email address before verifying your code.',
        );

        return;
      }

      void submit(next);
    }
  }

  /* ===================================================
     MAIN AUTHENTICATION SUBMISSION

     One request at a time.

     Both manual and automatic verification use
     this same function and synchronous request lock.
  =================================================== */

  async function submit(
    enteredCode?: string,
  ) {
    if (
      busy ||
      requestInFlight.current ||
      !customer.client
    ) {
      return;
    }

    clearFeedback();

    const client = customer.client;

    const address =
      email.trim().toLowerCase();

    const name =
      normalizeDisplayName(fullName);

    const token =
      enteredCode ?? recoveryCode;

    if (
      !resetting &&
      !validEmail(address)
    ) {
      reportError(
        'Enter a valid email address.',
      );

      return;
    }

    if (
      !recovering &&
      !verifying &&
      !password
    ) {
      reportError(
        'Enter your password.',
      );

      return;
    }

    if (
      resetting &&
      !recoverySession
    ) {
      reportError(
        'Verify a recovery code before choosing a new password.',
      );

      return;
    }

    if (
      verifying &&
      !OTP_PATTERN.test(token)
    ) {
      reportError(
        'Enter the complete six-digit recovery code.',
      );

      return;
    }

    if (
      registering ||
      resetting
    ) {
      if (
        registering &&
        name.length < 2
      ) {
        reportError(
          'Enter your full name.',
        );

        return;
      }

      if (
        password.length < 8 ||
        utf8Length(password) > 72
      ) {
        reportError(
          'Use at least eight characters and no more than 72 bytes.',
        );

        return;
      }

      if (password !== confirmation) {
        reportError(
          'The passwords do not match.',
        );

        return;
      }
    }

    requestInFlight.current = true;

    setBusy(true);

    Keyboard.dismiss();

    try {
      /* ===============================================
         STEP 1 — REQUEST RECOVERY EMAIL
      =============================================== */

      if (recovering) {
        const redirectTo = createURL(
          'auth',
          {
            queryParams: {
              mode: 'reset',
            },
          },
        );

        const { error } =
          await client.auth.resetPasswordForEmail(
            address,
            { redirectTo },
          );

        if (
          error &&
          error.code !== 'user_not_found'
        ) {
          throw error;
        }

        setEmail(address);
        setRecoveryCode('');
        setMode('verify');

        /*
         * Avoid disclosing whether an email
         * address belongs to an existing account.
         */

        reportInformation(
          'If an account exists for this address, check your email for the six-digit recovery code.',
          'Recovery request received',
        );

        return;
      }

      /* ===============================================
         STEP 2 — VERIFY RECOVERY OTP
      =============================================== */

      if (verifying) {
        const {
          data,
          error,
        } = await client.auth.verifyOtp({
          email: address,
          token,
          type: 'recovery',
        });

        if (
          error ||
          !data.session
        ) {
          reportError(
            error?.status === 429
              ? 'Too many attempts. Wait and try again.'
              : 'The code is invalid or expired. Check the latest email or request a new code.',
            'Verification failed',
          );

          return;
        }

        setRecoverySession({
          accessToken:
            data.session.access_token,
          expires:
            Date.now() +
            RECOVERY_SESSION_DURATION,
        });

        setRecoveryCode('');
        setPassword('');
        setConfirmation('');
        setVisible(false);

        setMode('reset');

        reportSuccess(
          'Your recovery code has been verified. Choose a new password.',
          'Code verified',
        );

        return;
      }

      /* ===============================================
         STEP 3 — SET NEW PASSWORD

         Require the exact verified recovery session.
         An ordinary login session is insufficient.
      =============================================== */

      if (resetting) {
        const {
          data,
        } = await client.auth.getSession();

        if (
          !recoverySession ||
          recoverySession.expires <= Date.now() ||
          data.session?.access_token !==
            recoverySession.accessToken
        ) {
          setRecoverySession(null);
          setPassword('');
          setConfirmation('');

          reportError(
            'This recovery session expired. Request a new recovery email.',
          );

          return;
        }

        const { error } =
          await client.auth.updateUser({
            password,
          });

        if (error) {
          throw error;
        }

        setRecoverySession(null);
        setPassword('');
        setConfirmation('');
        setVisible(false);

        reportSuccess(
          'Your new password has been saved successfully.',
          'Password updated',
        );

        setMode('login');

        await complete();

        return;
      }

      /* ===============================================
         CUSTOMER REGISTRATION
      =============================================== */

      if (registering) {
        const result =
          await client.auth.signUp({
            email: address,
            password,
            options: {
              emailRedirectTo: createURL(
                'auth',
                {
                  queryParams: {
                    mode: 'login',
                    returnTo:
                      destination(params.returnTo),
                  },
                },
              ),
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

          reportInformation(
            'Check your email on this device if confirmation is required. You can also sign in or request a password reset.',
            'Registration request received',
          );

          return;
        }

        reportSuccess(
          'Welcome to Golden Rose Perfume.',
          'Account created',
        );

      /* ===============================================
         CUSTOMER LOGIN
      =============================================== */

      } else {
        const result =
          await client.auth.signInWithPassword({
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

        setPassword('');
        setConfirmation('');
        setVisible(false);

        reportSuccess(
          'Welcome back to Golden Rose.',
          'Signed in successfully',
        );
      }

      /*
       * Global toast remains visible after navigation.
       */

      await complete();

    } catch (issue) {
      const text =
        readableAuthError(
          issue,
          mode,
        );

      reportError(
        text,
        text === 'Invalid email or password.'
          ? 'Invalid credentials'
          : 'Action unsuccessful',
      );
    } finally {
      requestInFlight.current = false;
      setBusy(false);
    }
  }

  /* ===================================================
     EXISTING WHATSAPP CUSTOMER SUPPORT
  =================================================== */

  async function contactStore() {
    if (contactBusy) {
      return;
    }

    setContactBusy(true);

    clearFeedback();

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
    } catch {
      reportError(
        'Unable to contact Golden Rose on WhatsApp. Check your connection and try again.',
      );
    } finally {
      clearTimeout(timeout);
      setContactBusy(false);
    }
  }

  /* ===================================================
     AUTHENTICATION PRESENTATION
  =================================================== */

  const signedIn =
    customer.ready &&
    Boolean(customer.user) &&
    !recovering &&
    !verifying &&
    !resetting;

  return (
    <SafeAreaView style={styles.root}>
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
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          <View
            style={[
              styles.shell,
              tablet &&
              !recovering &&
              !verifying &&
              !resetting &&
                styles.tabletShell,
            ]}
          >

            {/* PRESERVE TABLET EDITORIAL DESIGN */}

            {tablet &&
              !recovering &&
              !verifying &&
              !resetting ? (
                <View style={styles.editorial}>
                  <Image
                    alt=""
                    source={collectionPhoto}
                    style={styles.editorialImage}
                    contentFit="cover"
                    accessible={false}
                  />

                  <View style={styles.editorialOverlay}>
                    <Text style={styles.editorialTitle}>
                      Discover the beauty of fragrance.
                    </Text>
                  </View>
                </View>
            ) : null}

            <View style={styles.form}>

              {/* OFFICIAL GOLDEN ROSE BRAND */}

              <View style={styles.brandArea}>
                <Image
                  source={goldenRoseLogo}
                  alt=""
                  style={styles.brandLogo}
                  contentFit="contain"
                  accessible={false}
                />

                <View style={styles.brandWordmark}>
                  <Text style={styles.brand}>
                    Golden Rose
                  </Text>

                  <Text style={styles.brandCaption}>
                    PERFUME
                  </Text>
                </View>
              </View>

              {/* ALREADY AUTHENTICATED CUSTOMER */}

              {signedIn ? (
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
                    disabled={busy}
                    onPress={() => {
                      void complete();
                    }}
                  >
                    Continue shopping
                  </Button>
                </>
              ) : (
                <>

                  {/* SCREEN TITLE */}

                  <View style={styles.heading}>
                    <Text
                      accessibilityRole="header"
                      style={styles.title}
                    >
                      {resetting
                        ? 'Choose a new password'
                        : verifying
                          ? 'Check your email'
                          : recovering
                            ? 'Reset your password'
                            : registering
                              ? 'Create your account'
                              : 'Welcome back'}
                    </Text>

                    <Text style={ui.muted}>
                      {resetting
                        ? verifiedRecovery
                          ? 'Your recovery session is verified. Choose a new password.'
                          : 'Verify a recovery code before setting a new password.'
                        : verifying
                          ? 'Enter the six-digit code from your latest recovery email.'
                          : recovering
                            ? 'Enter your email address to request password recovery.'
                            : registering
                              ? 'Your personal fragrance experience begins here.'
                              : 'Sign in to continue shopping.'}
                    </Text>
                  </View>

                  {/* CUSTOMER NAME */}

                  {registering ? (
                    <View style={styles.field}>
                      <Text style={styles.label}>
                        Full name
                      </Text>

                      <TextInput
                        value={fullName}
                        onChangeText={value => {
                          setFullName(value);
                          clearFeedback();
                        }}
                        style={ui.input}
                        editable={!busy}
                        autoComplete="name"
                        autoCapitalize="words"
                        textContentType="name"
                        maxLength={80}
                        placeholder="Your full name"
                        placeholderTextColor={palette.muted}
                        accessibilityLabel="Full name"
                      />
                    </View>
                  ) : null}

                  {/* EMAIL ADDRESS */}

                  {!resetting ? (
                    <View style={styles.field}>
                      <Text style={styles.label}>
                        Email address
                      </Text>

                      <TextInput
                        value={email}
                        onChangeText={updateEmail}
                        style={ui.input}
                        editable={!busy}
                        autoCapitalize="none"
                        autoCorrect={false}
                        autoComplete="email"
                        keyboardType="email-address"
                        textContentType="emailAddress"
                        maxLength={254}
                        placeholder="you@example.com"
                        placeholderTextColor={palette.muted}
                        accessibilityLabel="Email address"
                      />
                    </View>
                  ) : null}

                  {/* SIX-DIGIT RECOVERY CODE */}

                  {verifying ? (
                    <RecoveryCodeInput
                      value={recoveryCode}
                      onChange={updateRecoveryCode}
                      disabled={
                        busy ||
                        !customer.ready ||
                        !customer.client
                      }
                      invalid={Boolean(visibleError)}
                    />
                  ) : null}

                  {/* PASSWORD */}

                  {!recovering &&
                    !verifying &&
                    (!resetting || verifiedRecovery) ? (
                      <View style={styles.field}>
                        <Text style={styles.label}>
                          {resetting
                            ? 'New password'
                            : 'Password'}
                        </Text>

                        <View
                          style={[
                            styles.password,
                            Boolean(visibleError) &&
                              mode === 'login' && {
                                borderColor:
                                  palette.danger,
                              },
                          ]}
                        >
                          <TextInput
                            value={password}
                            onChangeText={updatePassword}
                            style={styles.passwordInput}
                            editable={!busy}
                            secureTextEntry={!visible}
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
                            placeholder={
                              registering || resetting
                                ? 'Choose a password'
                                : 'Your password'
                            }
                            placeholderTextColor={
                              palette.muted
                            }
                            accessibilityLabel={
                              resetting
                                ? 'New password'
                                : 'Password'
                            }
                          />

                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={
                              visible
                                ? 'Hide password'
                                : 'Show password'
                            }
                            disabled={busy}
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

                        {registering || resetting ? (
                          <Text style={ui.small}>
                            Use at least eight characters.
                          </Text>
                        ) : null}
                      </View>
                  ) : null}

                  {/* CONFIRM NEW PASSWORD */}

                  {registering ||
                    (resetting && verifiedRecovery) ? (
                      <View style={styles.field}>
                        <Text style={styles.label}>
                          Confirm password
                        </Text>

                        <TextInput
                          value={confirmation}
                          onChangeText={updateConfirmation}
                          style={ui.input}
                          editable={!busy}
                          secureTextEntry={!visible}
                          autoCapitalize="none"
                          autoCorrect={false}
                          autoComplete="new-password"
                          textContentType="newPassword"
                          maxLength={256}
                          placeholder="Repeat your password"
                          placeholderTextColor={
                            palette.muted
                          }
                          accessibilityLabel="Confirm password"
                        />
                      </View>
                  ) : null}

                  {/* CURRENT REQUEST FEEDBACK ONLY */}

                  {visibleError ? (
                    <Text
                      accessibilityRole="alert"
                      accessibilityLiveRegion="polite"
                      style={[
                        styles.feedback,
                        {
                          color: palette.danger,
                          backgroundColor:
                            palette.errorBackground,
                          borderColor:
                            palette.danger,
                        },
                      ]}
                    >
                      {visibleError}
                    </Text>
                  ) : null}

                  {!busy && message ? (
                    <Text
                      accessibilityLiveRegion="polite"
                      style={[
                        styles.feedback,
                        {
                          color: palette.goldDark,
                          backgroundColor: palette.surface,
                          borderColor: palette.border,
                        },
                      ]}
                    >
                      {message}
                    </Text>
                  ) : null}

                  {/* PRIMARY AUTHENTICATION BUTTON */}

                  <Pressable
                    accessibilityRole="button"
                    disabled={submitDisabled}
                    accessibilityState={{
                      disabled: submitDisabled,
                      busy,
                    }}
                    onPress={() => {
                      void submit();
                    }}
                    style={[
                      styles.submit,
                      submitDisabled && {
                        opacity: 0.55,
                      },
                    ]}
                  >
                    <Text style={styles.submitText}>
                      {busy
                        ? verifying
                          ? 'Verifying code…'
                          : recovering
                            ? 'Sending recovery code…'
                            : resetting
                              ? 'Updating password…'
                              : registering
                                ? 'Creating account…'
                                : 'Signing in…'
                        : resetting
                          ? 'Update password'
                          : verifying
                            ? 'Continue'
                            : recovering
                              ? 'Send recovery code'
                              : registering
                                ? 'Create account'
                                : 'Sign in'}
                    </Text>

                    {busy ? (
                      <ActivityIndicator
                        color="#FFFFFF"
                      />
                    ) : (
                      <ArrowRight
                        size={19}
                        color="#FFFFFF"
                      />
                    )}
                  </Pressable>

                  {/* LOGIN AND REGISTRATION SWITCH */}

                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => {
                      void changeMode(
                        registering ||
                        recovering ||
                        verifying ||
                        resetting
                          ? 'login'
                          : 'register',
                      );
                    }}
                    style={styles.switchMode}
                  >
                    <Text style={styles.link}>
                      {recovering ||
                       verifying ||
                       resetting
                        ? 'Back to sign in'
                        : registering
                          ? 'Already have an account? Sign in'
                          : 'New to Golden Rose? Create an account'}
                    </Text>
                  </Pressable>

                  {/* EXISTING RECOVERY OPTIONS */}

                  {recovering ? (
                    <Pressable
                      accessibilityRole="button"
                      disabled={busy}
                      onPress={() => {
                        void changeMode('verify');
                      }}
                      style={styles.switchMode}
                    >
                      <Text style={styles.link}>
                        I have a recovery code
                      </Text>
                    </Pressable>
                  ) : null}

                  {mode === 'login' ||
                    verifying ||
                    (resetting && !verifiedRecovery) ? (
                      <Pressable
                        accessibilityRole="button"
                        disabled={busy}
                        onPress={() => {
                          void changeMode('recover');
                        }}
                        style={styles.switchMode}
                      >
                        <Text style={styles.link}>
                          {resetting || verifying
                            ? 'Request a new recovery email'
                            : 'Forgot password?'}
                        </Text>
                      </Pressable>
                  ) : null}

                  {/* PRESERVE GUEST SHOPPING */}

                  {!verifiedRecovery ? (
                    <>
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
                  ) : null}
                </>
              )}

              {/* EXISTING WHATSAPP SUPPORT */}

              <Pressable
                accessibilityRole="button"
                disabled={contactBusy || busy}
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

/* =====================================================
   RESPONSIVE AUTHENTICATION STYLES
===================================================== */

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
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingVertical: 12,
  },

  brandLogo: {
    width: 58,
    height: 65,
    borderRadius: 7,
  },

  brandWordmark: {
    minWidth: 0,
    alignItems: 'center',
    gap: 5,
  },

  brand: {
    fontFamily: typography.editorial,
    fontSize: 33,
    fontWeight: '700',
    color: colors.goldDark,
    textAlign: 'center',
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

  feedback: {
    fontSize: 13,
    lineHeight: 21,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1,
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
    flexShrink: 1,
    textAlign: 'center',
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
    flexShrink: 1,
  },
});

/* =====================================================
   SIX-DIGIT OTP STYLES

   Flexible sizing supports compact Android phones,
   iPhones, tablets and larger accessibility text.

   Explicit absolute positioning replaces the
   deprecated absoluteFillObject property.
===================================================== */

const otpStyles = StyleSheet.create({
  container: {
    gap: 12,
    minWidth: 0,
  },

  label: {
    fontSize: 13,
    fontWeight: '600',
  },

  inputArea: {
    position: 'relative',
    minWidth: 0,
  },

  cells: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 6,
  },

  cell: {
    flex: 1,
    minWidth: 0,
    minHeight: 54,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },

  digit: {
    fontSize: 23,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },

  cursor: {
    position: 'absolute',
    width: 2,
    height: 20,
    borderRadius: 1,
  },

  realInput: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    opacity: 0.02,
    fontSize: 20,
    padding: 0,
    margin: 0,
    backgroundColor: 'transparent',
  },

  hint: {
    fontSize: 12,
    lineHeight: 19,
  },

  security: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },

  securityText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 18,
  },
});
