import {
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Image } from 'expo-image';

import { SafeAreaView } from
  'react-native-safe-area-context';

import { useRouter } from 'expo-router';

import {
  ArrowLeft,
  ArrowRight,
  BriefcaseBusiness,
  Heart,
  House,
  ImageOff,
  LayoutGrid,
  Leaf,
  Plus,
  RotateCcw,
  Send,
  ShoppingBag,
  Tag,
  UserRound,
  Waves,
  ExternalLink,
} from 'lucide-react-native';

import { AmaraAvatar } from
  '../components/amara-avatar';

import {
  findPublicProduct,
  useShop,
} from '../components/commerce';

import { SeasonalBackground } from
  '../components/seasonal-background';

import { useCustomerSession } from
  '../lib/customer-auth';

import {
  formatPrice,
  typography,
  usePalette,
} from '../theme/brand';

/* =====================================================
   GOLDEN ROSE PERFUME
   AMARA — PERSONAL FRAGRANCE CONSULTANT
===================================================== */

const PROJECT_URL =
  'https://eixbmsethgrtezhdmgsh.supabase.co';

const ENDPOINT =
  `${PROJECT_URL}/functions/v1/amara-customer-preview`;

const IMAGE_PREFIX =
  `${PROJECT_URL}/storage/v1/object/public/golden-rose-products/`;

const WEBSITE =
  'https://golden-rose-perfume.vercel.app';

const MAX_LENGTH = 500;

const MAX_MESSAGES = 80;

const TIMEOUT = 40000;

const UUID =
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const SCENT_STYLES = [
  'woody',
  'floral',
  'fresh',
  'sweet',
  'fruity',
  'musk',
  'amber',
] as const;

type ScentStyle =
  typeof SCENT_STYLES[number];

type ConversationState = {
  style: ScentStyle | null;
  budgetMinor: number | null;
  pending: boolean;
  exclusion: boolean;
};

type Recommendation = {
  id: string;
  name: string;
  reason: string;
  imageUrl: string | null;
  priceMinor: number | null;
};

type ChatMessage = {
  id: number;
  role: 'customer' | 'amara';
  text: string;
  recommendations: Recommendation[];
  sources: string[];
};

type AssistantResponse = {
  answer: string;
  route: string;
  state: ConversationState;
  recommendations: Recommendation[];
  sources: string[];
};

type CustomerClient = NonNullable<
  ReturnType<typeof useCustomerSession>['client']
>;

const EMPTY_STATE: ConversationState = {
  style: null,
  budgetMinor: null,
  pending: false,
  exclusion: false,
};

const QUICK_REPLIES = [
  {
    label: 'Under ₦20,000',
    question: 'Under ₦20,000',
    Icon: Tag,
  },
  {
    label: 'Woody',
    question: 'I prefer woody fragrances',
    Icon: Leaf,
  },
  {
    label: 'Fresh',
    question: 'I prefer fresh fragrances',
    Icon: Waves,
  },
  {
    label: 'For work',
    question: 'Recommend a fragrance for work',
    Icon: BriefcaseBusiness,
  },
] as const;

const NAVIGATION = [
  { label: 'Home', path: '/', Icon: House },
  { label: 'Shop', path: '/shop', Icon: LayoutGrid },
  { label: 'Wishlist', path: '/wishlist', Icon: Heart },
  { label: 'Bag', path: '/bag', Icon: ShoppingBag },
  { label: 'Account', path: '/account', Icon: UserRound },
] as const;

/* =====================================================
   RESPONSE VALIDATION
===================================================== */

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value)
  );
}

function isMoney(
  value: unknown,
): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function isScentStyle(
  value: unknown,
): value is ScentStyle {
  return SCENT_STYLES.some(
    style => style === value,
  );
}

function validImage(
  value: unknown,
): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith(IMAGE_PREFIX) &&
    value.length <= 1500 &&
    !value.includes('..') &&
    !value.includes('\\')
  );
}

function initialMessage(): ChatMessage {
  return {
    id: 0,
    role: 'amara',

    text:
      "Welcome to Golden Rose! I'm Amara, your fragrance assistant.\n\n" +
      'I can help you discover fragrances, explore perfume notes, ' +
      'find thoughtful gifts and get store information. ' +
      'What are you looking for today?',

    recommendations: [],
    sources: [],
  };
}

function parseResponse(
  value: unknown,
): AssistantResponse {
  if (
    !isRecord(value) ||
    value.ok !== true ||
    typeof value.answer !== 'string' ||
    !value.answer.trim() ||
    value.answer.length > 5000 ||
    !isRecord(value.state) ||
    !Array.isArray(value.recommendations)
  ) {
    throw new Error(
      'Unable to verify the assistant response.',
    );
  }

  const rawState = value.state;

  if (
    rawState.budgetMinor !== null &&
    !isMoney(rawState.budgetMinor)
  ) {
    throw new Error(
      'Unable to verify your shopping budget.',
    );
  }

  const state: ConversationState = {
    style: isScentStyle(rawState.style)
      ? rawState.style
      : null,

    budgetMinor: isMoney(rawState.budgetMinor)
      ? rawState.budgetMinor
      : null,

    pending: rawState.pending === true,

    exclusion: rawState.exclusion === true,
  };

  const recommendations: Recommendation[] = [];

  const seen = new Set<string>();

  for (const item of value.recommendations) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      !UUID.test(item.id) ||
      seen.has(item.id) ||
      typeof item.name !== 'string' ||
      typeof item.reason !== 'string'
    ) {
      continue;
    }

    seen.add(item.id);

    recommendations.push({
      id: item.id,

      name: item.name.slice(0, 180),

      reason: item.reason.slice(0, 500),

      imageUrl: validImage(item.imageUrl)
        ? item.imageUrl
        : null,

      priceMinor:
        item.currency === 'NGN' &&
        isMoney(item.priceMinor)
          ? item.priceMinor
          : null,
    });

    if (recommendations.length === 4) {
      break;
    }
  }

  const sources = Array.isArray(value.sources)
    ? Array.from(
        new Set(
          value.sources.filter(
            (source): source is string =>
              typeof source === 'string' &&
              (
                source === WEBSITE ||
                source.startsWith(`${WEBSITE}/`)
              ),
          ),
        ),
      ).slice(0, 5)
    : [];

  return {
    answer: value.answer,

    route: typeof value.route === 'string'
      ? value.route
      : 'answer',

    state,
    recommendations,
    sources,
  };
}

function sourceLabel(source: string) {
  if (source.endsWith('/about')) {
    return 'About Golden Rose';
  }

  if (source.endsWith('/contact')) {
    return 'Contact our team';
  }

  if (source.endsWith('/faq')) {
    return 'Help and frequently asked questions';
  }

  if (source.endsWith('/shop')) {
    return 'Explore the collection';
  }

  return 'Golden Rose website';
}

function requestError(status: number) {
  switch (status) {
    case 400:
      return 'Please enter a valid question.';

    case 401:
    case 403:
      return 'Your session needs refreshing. Please sign in again.';

    case 429:
      return 'Too many requests were sent in a short period. Please try again in a minute.';

    default:
      return 'I could not complete that request. Your conversation is still here.';
  }
}

/* =====================================================
   ANIMATED AMARA TYPING INDICATOR
===================================================== */

function TypingIndicator() {
  const palette = usePalette();

  const dots = useRef([
    new Animated.Value(0.35),
    new Animated.Value(0.35),
    new Animated.Value(0.35),
  ]).current;

  const [reduceMotion, setReduceMotion] =
    useState(false);

  useEffect(() => {
    let mounted = true;

    void AccessibilityInfo
      .isReduceMotionEnabled()
      .then(value => {
        if (mounted) setReduceMotion(value);
      })
      .catch(() => {});

    const subscription =
      AccessibilityInfo.addEventListener(
        'reduceMotionChanged',
        setReduceMotion,
      );

    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      dots.forEach(dot => dot.setValue(1));
      return;
    }

    const nativeDriver =
      Platform.OS !== 'web';

    const animations = dots.map(
      (dot, index) => Animated.sequence([
        Animated.delay(index * 140),

        Animated.timing(dot, {
          toValue: 1,
          duration: 260,
          useNativeDriver: nativeDriver,
          isInteraction: false,
        }),

        Animated.timing(dot, {
          toValue: 0.35,
          duration: 260,
          useNativeDriver: nativeDriver,
          isInteraction: false,
        }),

        Animated.delay((2 - index) * 140),
      ]),
    );

    const animation = Animated.loop(
      Animated.parallel(animations),
    );

    animation.start();

    return () => {
      animation.stop();

      dots.forEach(dot => {
        dot.stopAnimation();
        dot.setValue(0.35);
      });
    };
  }, [dots, reduceMotion]);

  return (
    <View
      accessibilityLabel="Amara is preparing a response"
      accessibilityLiveRegion="polite"
      style={styles.typingRow}
    >
      <AmaraAvatar size={38} />

      <View style={styles.typingContent}>
        <View
          style={[
            styles.typingBubble,
            {
              backgroundColor: palette.cream,
              borderColor: palette.border,
            },
          ]}
        >
          {dots.map((dot, index) => (
            <Animated.View
              key={index}
              style={[
                styles.typingDot,
                {
                  backgroundColor: palette.goldDark,

                  opacity: dot,

                  transform: [
                    {
                      scale: dot.interpolate({
                        inputRange: [0.35, 1],
                        outputRange: [0.8, 1.2],
                        extrapolate: 'clamp',
                      }),
                    },
                  ],
                },
              ]}
            />
          ))}
        </View>

        <Text
          style={[
            styles.typingLabel,
            {
              color: palette.secondary,
            },
          ]}
        >
          Preparing your response…
        </Text>
      </View>
    </View>
  );
}

/* =====================================================
   REAL CATALOGUE PRODUCT CARDS
===================================================== */

function RecommendationCard({
  product,
}: {
  product: Recommendation;
}) {
  const router = useRouter();
  const palette = usePalette();

  const saved = useShop(state =>
    state.wishlist.some(
      item => item.productId === product.id,
    ),
  );

  const toggleWishlist = useShop(
    state => state.toggleWishlist,
  );

  const [imageFailed, setImageFailed] =
    useState(false);

  const [saving, setSaving] =
    useState(false);

  const [saveError, setSaveError] =
    useState('');

  const activeSave =
    useRef<AbortController | null>(null);

  useEffect(() => {
    setImageFailed(false);
  }, [product.imageUrl]);

  useEffect(() => {
    return () => {
      activeSave.current?.abort();
      activeSave.current = null;
    };
  }, []);

  function openProduct() {
    router.push({
      pathname: '/shop/[product]',

      params: {
        product: product.id,
      },
    });
  }

  async function saveProduct() {
    if (activeSave.current) return;

    const controller =
      new AbortController();

    activeSave.current = controller;

    const timeout = setTimeout(
      () => controller.abort(),
      12000,
    );

    const current = () =>
      activeSave.current === controller;

    setSaving(true);
    setSaveError('');

    try {
      const verified =
        await findPublicProduct(
          {
            productId: product.id,
            name: product.name,
          },
          controller.signal,
        );

      if (!current()) return;

      if (
        controller.signal.aborted ||
        !verified ||
        verified.id !== product.id
      ) {
        throw new Error(
          'This fragrance could not be verified.',
        );
      }

      toggleWishlist(verified);

    } catch {
      if (current()) {
        setSaveError(
          'Unable to update your wishlist. Try again.',
        );
      }

    } finally {
      clearTimeout(timeout);

      if (current()) {
        activeSave.current = null;
        setSaving(false);
      }
    }
  }

  return (
    <View
      style={[
        styles.productCard,
        {
          backgroundColor: palette.surface,
          borderColor: palette.border,
        },
      ]}
    >
      <View
        style={[
          styles.productArtwork,
          {
            backgroundColor: palette.cream,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`View ${product.name}`}
          onPress={openProduct}
          style={styles.artworkPressable}
        >
          {product.imageUrl && !imageFailed ? (
            <Image
              source={{ uri: product.imageUrl }}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={180}
              onError={() => setImageFailed(true)}
              accessibilityLabel={product.name}
              style={styles.productImage}
            />
          ) : (
            <View style={styles.imageFallback}>
              <ImageOff
                size={24}
                color={palette.secondary}
              />

              <Text
                style={[
                  styles.imageFallbackText,
                  { color: palette.secondary },
                ]}
              >
                Image unavailable
              </Text>
            </View>
          )}
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            saved
              ? 'Remove from wishlist'
              : 'Save to wishlist'
          }
          accessibilityState={{
            disabled: saving,
            selected: saved,
          }}
          disabled={saving}
          onPress={() => {
            void saveProduct();
          }}
          style={[
            styles.heartButton,
            {
              backgroundColor: palette.surface,
            },
          ]}
        >
          {saving ? (
            <ActivityIndicator
              size="small"
              color={palette.goldDark}
            />
          ) : (
            <Heart
              size={20}
              color={
                saved
                  ? palette.danger
                  : palette.text
              }
              fill={
                saved
                  ? palette.danger
                  : 'transparent'
              }
            />
          )}
        </Pressable>
      </View>

      <View style={styles.productInformation}>
        <Text
          style={[
            styles.productName,
            { color: palette.text },
          ]}
        >
          {product.name}
        </Text>

        {product.priceMinor !== null ? (
          <Text
            style={[
              styles.productPrice,
              { color: palette.goldDark },
            ]}
          >
            From {formatPrice(product.priceMinor)}
          </Text>
        ) : null}

        <Text
          style={[
            styles.productReason,
            { color: palette.secondary },
          ]}
        >
          {product.reason}
        </Text>

        <Pressable
          accessibilityRole="button"
          onPress={openProduct}
          style={[
            styles.detailsButton,
            {
              backgroundColor: palette.goldDark,
            },
          ]}
        >
          <Text
            style={[
              styles.detailsButtonText,
              {
                color: palette.surface,
              },
            ]}
          >
            View details
          </Text>

          <ArrowRight
            size={15}
            color={palette.surface}
          />
        </Pressable>

        {saveError ? (
          <Text
            accessibilityLiveRegion="polite"
            style={[
              styles.smallError,
              { color: palette.danger },
            ]}
          >
            {saveError}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/* =====================================================
   CUSTOMER NAVIGATION
===================================================== */

function CustomerNavigation() {
  const router = useRouter();
  const palette = usePalette();

  return (
    <View
      style={[
        styles.navigation,
        {
          backgroundColor: palette.surface,
          borderTopColor: palette.border,
        },
      ]}
    >
      {NAVIGATION.map(
        ({ label, path, Icon }) => (
          <Pressable
            key={path}
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={() => router.replace(path)}
            style={styles.navItem}
          >
            <Icon
              size={23}
              color={palette.secondary}
              strokeWidth={1.7}
            />

            <Text
              style={[
                styles.navLabel,
                { color: palette.secondary },
              ]}
            >
              {label}
            </Text>
          </Pressable>
        ),
      )}
    </View>
  );
}

/* =====================================================
   AMARA CONVERSATION
===================================================== */

function Conversation({
  client,
  customerId,
}: {
  client: CustomerClient;
  customerId: string;
}) {
  const router = useRouter();
  const palette = usePalette();

  const list = useRef<FlatList<ChatMessage>>(null);

  const request =
    useRef<AbortController | null>(null);

  const mounted = useRef(true);

  const shouldFollow = useRef(true);

  const sequence = useRef(1);

  const memory = useRef<ConversationState>({
    ...EMPTY_STATE,
  });

  const [messages, setMessages] =
    useState<ChatMessage[]>([
      initialMessage(),
    ]);

  const [draft, setDraft] =
    useState('');

  const [busy, setBusy] =
    useState(false);

  const [error, setError] =
    useState('');

  const [failedQuestion, setFailedQuestion] =
    useState<string | null>(null);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
      request.current?.abort();
      request.current = null;
    };
  }, []);

  function append(
    message: Omit<ChatMessage, 'id'>,
  ) {
    const id = sequence.current++;

    setMessages(previous => [
      ...previous,
      { ...message, id },
    ].slice(-MAX_MESSAGES));
  }

  function reset() {
    request.current?.abort();

    request.current = null;

    memory.current = {
      ...EMPTY_STATE,
    };

    sequence.current = 1;
    shouldFollow.current = true;

    setMessages([initialMessage()]);
    setDraft('');
    setError('');
    setFailedQuestion(null);
    setBusy(false);
  }

  async function send(
    input: string,
    retry = false,
  ) {
    if (request.current) return;

    const question = input.trim();

    if (
      question.length < 3 ||
      question.length > MAX_LENGTH
    ) {
      setError(
        'Enter a question between 3 and 500 characters.',
      );

      return;
    }

    const controller =
      new AbortController();

    request.current = controller;

    shouldFollow.current = true;

    const current = () =>
      mounted.current &&
      request.current === controller;

    const timeout = setTimeout(
      () => controller.abort(),
      TIMEOUT,
    );

    function ensureActive() {
      if (controller.signal.aborted) {
        throw new Error('Request timed out.');
      }
    }

    setBusy(true);
    setError('');
    setFailedQuestion(null);

    if (!retry) {
      append({
        role: 'customer',
        text: question,
        recommendations: [],
        sources: [],
      });

      setDraft('');
    }

    try {
      const url =
        process.env.EXPO_PUBLIC_SUPABASE_URL
          ?.trim();

      const key =
        process.env
          .EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
          ?.trim();

      if (
        url !== PROJECT_URL ||
        !key?.startsWith('sb_publishable_')
      ) {
        throw new Error(
          'The assistant connection is not configured.',
        );
      }

      const result =
        await client.auth.getSession();

      if (!current()) return;

      ensureActive();

      const session = result.data.session;

      if (
        result.error ||
        !session ||
        session.user.id !== customerId ||
        session.user.is_anonymous ||
        !session.user.email_confirmed_at
      ) {
        throw new Error(
          'Please sign in with your verified customer account.',
        );
      }

      const response = await fetch(
        ENDPOINT,
        {
          method: 'POST',

          headers: {
            apikey: key,

            Authorization:
              `Bearer ${session.access_token}`,

            'Content-Type':
              'application/json',
          },

          body: JSON.stringify({
            question,
            state: memory.current,
          }),

          signal: controller.signal,
        },
      );

      const body: unknown =
        await response.json()
          .catch(() => null);

      if (!current()) return;

      ensureActive();

      if (!response.ok) {
        throw new Error(
          requestError(response.status),
        );
      }

      const answer =
        parseResponse(body);

      const confirmed =
        await client.auth.getSession();

      if (!current()) return;

      ensureActive();

      if (
        confirmed.error ||
        confirmed.data.session?.user.id
          !== customerId
      ) {
        throw new Error(
          'Your customer session has changed.',
        );
      }

      memory.current = answer.state;

      append({
        role: 'amara',

        text: answer.answer,

        recommendations:
          answer.recommendations,

        sources:
          answer.sources,
      });

      if (
        answer.route === 'catalogue_unavailable'
      ) {
        setFailedQuestion(question);
      }

    } catch (issue) {
      if (!current()) return;

      setFailedQuestion(question);

      setError(
        controller.signal.aborted
          ? 'The response is taking longer than expected. You can retry without losing your conversation.'
          : issue instanceof Error
            ? issue.message
            : 'Unable to reach Amara right now.',
      );

    } finally {
      clearTimeout(timeout);

      if (current()) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  async function openSource(
    source: string,
  ) {
    try {
      await Linking.openURL(source);
    } catch {
      setError(
        'Unable to open the requested page.',
      );
    }
  }

  const canSend =
    !busy &&
    draft.trim().length >= 3;

  const showSuggestions =
    !busy && !failedQuestion;

  function renderMessage({
    item,
  }: {
    item: ChatMessage;
  }) {
    if (item.role === 'customer') {
      return (
        <View
          style={[
            styles.customerMessage,
            {
              backgroundColor: palette.goldDark,
            },
          ]}
        >
          <Text
            selectable
            style={[
              styles.messageText,
              {
                color: palette.surface,
              },
            ]}
          >
            {item.text}
          </Text>
        </View>
      );
    }

    return (
      <View style={styles.assistantRow}>
        <AmaraAvatar size={38} />

        <View style={styles.assistantContent}>
          <View
            style={[
              styles.assistantBubble,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
              },
            ]}
          >
            <Text
              style={[
                styles.senderName,
                {
                  color: palette.goldDark,
                },
              ]}
            >
              Amara
            </Text>

            <Text
              selectable
              style={[
                styles.messageText,

                item.id === 0 &&
                  styles.welcomeMessage,

                {
                  color: palette.text,
                },
              ]}
            >
              {item.text}
            </Text>
          </View>

          {item.recommendations.length > 0 ? (
            <View style={styles.recommendations}>
              <Text
                style={[
                  styles.recommendationHeading,
                  {
                    color: palette.text,
                  },
                ]}
              >
                Selected for you
              </Text>

              {item.recommendations.map(
                product => (
                  <RecommendationCard
                    key={product.id}
                    product={product}
                  />
                ),
              )}
            </View>
          ) : null}

          {item.sources.map(source => (
            <Pressable
              key={source}
              accessibilityRole="link"
              onPress={() => {
                void openSource(source);
              }}
              style={styles.sourceLink}
            >
              <ExternalLink
                size={14}
                color={palette.goldDark}
              />

              <Text
                style={[
                  styles.linkText,
                  {
                    color: palette.goldDark,
                  },
                ]}
              >
                {sourceLabel(source)}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={
        Platform.OS === 'ios'
          ? 'padding'
          : undefined
      }
    >
      {/* FIXED PREMIUM HEADER */}

      <View
        style={[
          styles.header,
          {
            backgroundColor: palette.surface,
            borderBottomColor: palette.border,
          },
        ]}
      >
        <View style={styles.headerInner}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={() => {
              if (router.canGoBack()) {
                router.back();
              } else {
                router.replace('/');
              }
            }}
            style={[
              styles.headerButton,
              {
                backgroundColor: palette.cream,
              },
            ]}
          >
            <ArrowLeft
              size={22}
              color={palette.text}
            />
          </Pressable>

          <AmaraAvatar size={62} />

          <View style={styles.headerIdentity}>
            <Text
              style={[
                styles.title,
                { color: palette.text },
              ]}
            >
              Amara
            </Text>

            <Text
              style={[
                styles.subtitle,
                { color: palette.secondary },
              ]}
            >
              Your fragrance assistant
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New conversation"
            onPress={reset}
            style={styles.headerButton}
          >
            <Plus
              size={25}
              color={palette.goldDark}
            />
          </Pressable>
        </View>
      </View>

      {/* VIRTUALIZED CONVERSATION */}

      <FlatList
        ref={list}
        data={messages}
        renderItem={renderMessage}
        keyExtractor={item => String(item.id)}
        style={styles.flex}
        contentContainerStyle={styles.conversation}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        showsVerticalScrollIndicator={false}
        initialNumToRender={10}
        maxToRenderPerBatch={8}
        windowSize={7}
        removeClippedSubviews={false}
        scrollEventThrottle={100}
        onScroll={({ nativeEvent }) => {
          const remaining =
            nativeEvent.contentSize.height -
            nativeEvent.contentOffset.y -
            nativeEvent.layoutMeasurement.height;

          shouldFollow.current =
            remaining < 160;
        }}
        onContentSizeChange={() => {
          if (shouldFollow.current) {
            list.current?.scrollToEnd({
              animated: messages.length > 1,
            });
          }
        }}
        ItemSeparatorComponent={() => (
          <View style={styles.messageSpacing} />
        )}
        ListFooterComponent={
          <View style={styles.conversationFooter}>
            {busy ? (
              <TypingIndicator />
            ) : null}

            {!busy && (error || failedQuestion) ? (
              <View
                accessibilityLiveRegion="polite"
                style={[
                  styles.recovery,
                  {
                    backgroundColor: palette.surface,
                    borderColor: palette.border,
                  },
                ]}
              >
                {error ? (
                  <Text
                    style={[
                      styles.errorText,
                      { color: palette.danger },
                    ]}
                  >
                    {error}
                  </Text>
                ) : null}

                {failedQuestion ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      void send(
                        failedQuestion,
                        true,
                      );
                    }}
                    style={styles.retryButton}
                  >
                    <RotateCcw
                      size={16}
                      color={palette.goldDark}
                    />

                    <Text
                      style={[
                        styles.linkText,
                        {
                          color: palette.goldDark,
                        },
                      ]}
                    >
                      Try again
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {showSuggestions ? (
              <View style={styles.quickReplies}>
                {QUICK_REPLIES.map(
                  ({ label, question, Icon }) => (
                    <Pressable
                      key={label}
                      accessibilityRole="button"
                      onPress={() => {
                        void send(question);
                      }}
                      style={({ pressed }) => [
                        styles.quickReply,

                        {
                          backgroundColor: palette.cream,
                          borderColor: palette.border,
                          opacity: pressed ? 0.75 : 1,
                        },
                      ]}
                    >
                      <Icon
                        size={17}
                        color={palette.goldDark}
                        strokeWidth={1.7}
                      />

                      <Text
                        style={[
                          styles.quickReplyText,
                          {
                            color: palette.text,
                          },
                        ]}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  ),
                )}
              </View>
            ) : null}
          </View>
        }
      />

      {/* FIXED MESSAGE COMPOSER */}

      <View
        style={[
          styles.composerArea,
          {
            backgroundColor: palette.surface,
            borderTopColor: palette.border,
          },
        ]}
      >
        <View
          style={[
            styles.composer,
            {
              backgroundColor: palette.background,
              borderColor: palette.border,
            },
          ]}
        >
          <TextInput
            accessibilityLabel="Message Amara"
            value={draft}
            onChangeText={setDraft}
            placeholder="Ask Amara about fragrances..."
            placeholderTextColor={palette.secondary}
            maxLength={MAX_LENGTH}
            multiline
            style={[
              styles.input,
              {
                color: palette.text,
              },
            ]}
          />

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send message"
            accessibilityState={{
              disabled: !canSend,
              busy,
            }}
            disabled={!canSend}
            onPress={() => {
              void send(draft);
            }}
            style={[
              styles.sendButton,
              {
                backgroundColor: palette.goldDark,

                opacity:
                  canSend || busy
                    ? 1
                    : 0.5,
              },
            ]}
          >
            {busy ? (
              <ActivityIndicator
                size="small"
                color={palette.surface}
              />
            ) : (
              <Send
                size={21}
                color={palette.surface}
                strokeWidth={1.8}
              />
            )}
          </Pressable>
        </View>

        <Text
          style={[
            styles.disclaimer,
            {
              color: palette.secondary,
            },
          ]}
        >
          Confirm product details and availability before ordering.
        </Text>
      </View>

      <CustomerNavigation />
    </KeyboardAvoidingView>
  );
}

/* =====================================================
   AUTHENTICATED SCREEN
===================================================== */

export default function AmaraScreen() {
  const router = useRouter();
  const palette = usePalette();

  const customer = useCustomerSession();

  const verified = Boolean(
    customer.user?.email_confirmed_at &&
    !customer.user?.is_anonymous,
  );

  return (
    <SafeAreaView
      edges={[
        'top',
        'bottom',
        'left',
        'right',
      ]}
      style={[
        styles.screen,
        {
          backgroundColor: palette.background,
        },
      ]}
    >
      <SeasonalBackground />

      {!customer.ready ? (
        <View style={styles.center}>
          <AmaraAvatar size={86} />

          <ActivityIndicator
            size="large"
            color={palette.goldDark}
          />

          <Text
            style={[
              styles.subtitle,
              {
                color: palette.secondary,
              },
            ]}
          >
            Preparing your fragrance assistant…
          </Text>
        </View>
      ) : customer.user &&
        customer.client &&
        verified ? (
        <Conversation
          key={customer.user.id}
          customerId={customer.user.id}
          client={customer.client}
        />
      ) : (
        <>
          <View style={styles.center}>
            <AmaraAvatar size={112} />

            <Text
              style={[
                styles.welcomeTitle,
                { color: palette.text },
              ]}
            >
              Meet Amara
            </Text>

            <Text
              style={[
                styles.welcomeSubtitle,
                { color: palette.secondary },
              ]}
            >
              Your personal fragrance assistant.
              Discover scents, explore your preferences
              and find a fragrance that feels like you.
            </Text>

            <Pressable
              accessibilityRole="button"
              onPress={() =>
                router.push('/auth')
              }
              style={[
                styles.authButton,
                {
                  backgroundColor: palette.goldDark,
                },
              ]}
            >
              <Text
                style={[
                  styles.authButtonText,
                  {
                    color: palette.surface,
                  },
                ]}
              >
                Sign in to meet Amara
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() =>
                router.replace('/shop')
              }
            >
              <Text
                style={[
                  styles.linkText,
                  {
                    color: palette.goldDark,
                  },
                ]}
              >
                Continue shopping
              </Text>
            </Pressable>
          </View>

          <CustomerNavigation />
        </>
      )}
    </SafeAreaView>
  );
}

/* =====================================================
   GOLDEN ROSE VISUAL DESIGN
===================================================== */

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },

  flex: {
    flex: 1,
    minHeight: 0,
  },

  header: {
    borderBottomWidth: 1,
  },

  headerInner: {
    width: '100%',
    maxWidth: 900,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 12,
  },

  headerButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
  },

  headerIdentity: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },

  title: {
    fontFamily: typography.editorial,
    fontSize: 28,
    lineHeight: 32,
    fontWeight: '600',
  },

  subtitle: {
    fontSize: 12,
    lineHeight: 18,
  },

  conversation: {
    width: '100%',
    maxWidth: 820,
    alignSelf: 'center',
    flexGrow: 1,
    paddingHorizontal: 14,
    paddingTop: 22,
    paddingBottom: 24,
  },

  messageSpacing: {
    height: 22,
  },

  assistantRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },

  assistantContent: {
    flex: 1,
    minWidth: 0,
    gap: 10,
  },

  assistantBubble: {
    borderWidth: 1,
    borderRadius: 20,
    borderTopLeftRadius: 7,
    paddingHorizontal: 15,
    paddingVertical: 14,
    gap: 8,
  },

  senderName: {
    fontSize: 12,
    fontWeight: '700',
  },

  messageText: {
    fontSize: 15,
    lineHeight: 24,
  },

  welcomeMessage: {
    fontSize: 15,
    lineHeight: 25,
  },

  customerMessage: {
    alignSelf: 'flex-end',
    maxWidth: '86%',
    borderRadius: 22,
    borderBottomRightRadius: 7,
    paddingHorizontal: 17,
    paddingVertical: 12,
  },

  conversationFooter: {
    gap: 16,
    paddingTop: 22,
  },

  quickReplies: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },

  quickReply: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 24,
    minHeight: 43,
    paddingHorizontal: 13,
    paddingVertical: 10,
    gap: 7,
  },

  quickReplyText: {
    fontSize: 12,
    fontWeight: '600',
  },

  recommendationHeading: {
    fontFamily: typography.editorial,
    fontSize: 19,
    lineHeight: 25,
    fontWeight: '600',
  },

  recommendations: {
    gap: 11,
  },

  productCard: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderWidth: 1,
    borderRadius: 17,
    padding: 9,
    gap: 12,
  },

  productArtwork: {
    width: '37%',
    minWidth: 76,
    maxWidth: 155,
    minHeight: 140,
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 12,
  },

  artworkPressable: {
    flex: 1,
    minHeight: 140,
  },

  productImage: {
    width: '100%',
    height: '100%',
    minHeight: 140,
  },

  imageFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 8,
  },

  imageFallbackText: {
    fontSize: 10,
    textAlign: 'center',
  },

  heartButton: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },

  productInformation: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 5,
    gap: 7,
  },

  productName: {
    fontFamily: typography.editorial,
    fontSize: 18,
    lineHeight: 23,
    fontWeight: '600',
  },

  productPrice: {
    fontSize: 15,
    fontWeight: '700',
  },

  productReason: {
    fontSize: 12,
    lineHeight: 19,
  },

  detailsButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 39,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 4,
    gap: 6,
  },

  detailsButtonText: {
    fontSize: 12,
    fontWeight: '600',
  },

  sourceLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 5,
    minHeight: 32,
  },

  linkText: {
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
    lineHeight: 18,
  },

  typingRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },

  typingContent: {
    gap: 7,
  },

  typingBubble: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderWidth: 1,
    borderRadius: 24,
    paddingHorizontal: 20,
    paddingVertical: 16,
  },

  typingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },

  typingLabel: {
    fontSize: 11,
    lineHeight: 17,
  },

  recovery: {
    borderWidth: 1,
    borderRadius: 15,
    padding: 13,
    gap: 10,
  },

  errorText: {
    fontSize: 13,
    lineHeight: 21,
  },

  smallError: {
    fontSize: 11,
    lineHeight: 17,
  },

  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 36,
    gap: 8,
  },

  composerArea: {
    borderTopWidth: 1,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 7,
    gap: 7,
  },

  composer: {
    width: '100%',
    maxWidth: 820,
    alignSelf: 'center',
    borderWidth: 1,
    borderRadius: 29,
    flexDirection: 'row',
    alignItems: 'flex-end',
    padding: 6,
    gap: 8,
  },

  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    maxHeight: 112,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    lineHeight: 23,
  },

  sendButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },

  disclaimer: {
    fontSize: 10,
    lineHeight: 15,
    textAlign: 'center',
    paddingHorizontal: 10,
  },

  navigation: {
    borderTopWidth: 1,
    flexDirection: 'row',
    paddingHorizontal: 5,
    paddingTop: 9,
    paddingBottom: 8,
  },

  navItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 46,
  },

  navLabel: {
    fontSize: 10,
    fontWeight: '600',
  },

  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 26,
    paddingVertical: 22,
    gap: 18,
  },

  welcomeTitle: {
    fontFamily: typography.editorial,
    fontSize: 34,
    fontWeight: '600',
    textAlign: 'center',
  },

  welcomeSubtitle: {
    fontSize: 15,
    lineHeight: 25,
    maxWidth: 420,
    textAlign: 'center',
  },

  authButton: {
    minHeight: 49,
    minWidth: 200,
    paddingHorizontal: 20,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },

  authButtonText: {
    fontSize: 14,
    fontWeight: '700',
  },
});