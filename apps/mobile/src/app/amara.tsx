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
  Modal,
  Platform,
  Pressable,
  ScrollView,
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
  History,
  Plus,
  X,
  Send,
  Heart,
  House,
  LayoutGrid,
  ShoppingBag,
  UserRound,
  ImageOff,
  RotateCcw,
  MessageCircle,
  Trash2,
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
  useAmaraSession,
  formatAmaraPrice,
  type AmaraProduct,
  type AmaraMessage,
} from '../lib/amara-session';

import {
  typography,
  usePalette,
} from '../theme/brand';

type CustomerClient = NonNullable<
  ReturnType<typeof useCustomerSession>['client']
>;

type Session = ReturnType<
  typeof useAmaraSession
>;

const WELCOME =
  "Hi! I'm Amara, your personal fragrance consultant. " +
  "Tell me what you enjoy, where you'll be wearing your fragrance, " +
  "or how much you would like to spend. We'll find something that feels like you.";

const SUGGESTIONS = [
  'Find a fragrance for work',
  'Between ₦10,000 and ₦20,000',
  'I prefer woody fragrances',
  'Help me choose a perfume',
];

const NAVIGATION = [
  { label: 'Home', path: '/', Icon: House },
  { label: 'Shop', path: '/shop', Icon: LayoutGrid },
  { label: 'Wishlist', path: '/wishlist', Icon: Heart },
  { label: 'Bag', path: '/bag', Icon: ShoppingBag },
  { label: 'Account', path: '/account', Icon: UserRound },
] as const;

/* =====================================================
   SHARED CUSTOMER NAVIGATION
===================================================== */

function Navigation() {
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
      {NAVIGATION.map(({ label, path, Icon }) => (
        <Pressable
          key={path}
          accessibilityRole="button"
          accessibilityLabel={label}
          onPress={() => router.replace(path)}
          style={styles.navItem}
        >
          <Icon
            size={22}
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
      ))}
    </View>
  );
}

/* =====================================================
   ANIMATED RESPONSE INDICATOR
===================================================== */

function TypingIndicator() {
  const palette = usePalette();

  const dots = useRef([
    new Animated.Value(0.35),
    new Animated.Value(0.35),
    new Animated.Value(0.35),
  ]).current;

  const [reduced, setReduced] =
    useState(false);

  useEffect(() => {
    let mounted = true;

    void AccessibilityInfo
      .isReduceMotionEnabled()
      .then(value => {
        if (mounted) setReduced(value);
      })
      .catch(() => {});

    const subscription =
      AccessibilityInfo.addEventListener(
        'reduceMotionChanged',
        setReduced,
      );

    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (reduced) {
      dots.forEach(dot => dot.setValue(1));
      return;
    }

    const native =
      Platform.OS !== 'web';

    const animation = Animated.loop(
      Animated.parallel(
        dots.map((dot, index) =>
          Animated.sequence([
            Animated.delay(index * 130),

            Animated.timing(dot, {
              toValue: 1,
              duration: 250,
              useNativeDriver: native,
              isInteraction: false,
            }),

            Animated.timing(dot, {
              toValue: 0.35,
              duration: 250,
              useNativeDriver: native,
              isInteraction: false,
            }),

            Animated.delay((2 - index) * 130),
          ]),
        ),
      ),
    );

    animation.start();

    return () => {
      animation.stop();

      dots.forEach(dot => {
        dot.stopAnimation();
        dot.setValue(0.35);
      });
    };
  }, [dots, reduced]);

  return (
    <View
      style={styles.assistantRow}
      accessibilityLiveRegion="polite"
      accessibilityLabel="Amara is preparing a response"
    >
      <AmaraAvatar size={36} />

      <View style={styles.assistantBody}>
        <View
          style={[
            styles.typingBubble,
            {
              backgroundColor: palette.surface,
              borderColor: palette.border,
            },
          ]}
        >
          {dots.map((dot, index) => (
            <Animated.View
              key={index}
              style={[
                styles.dot,
                {
                  backgroundColor: palette.goldDark,
                  opacity: dot,
                  transform: [{
                    scale: dot.interpolate({
                      inputRange: [0.35, 1],
                      outputRange: [0.8, 1.2],
                      extrapolate: 'clamp',
                    }),
                  }],
                },
              ]}
            />
          ))}
        </View>

        <Text
          style={[
            styles.caption,
            { color: palette.secondary },
          ]}
        >
          Preparing your response…
        </Text>
      </View>
    </View>
  );
}

/* =====================================================
   CATALOGUE PRODUCT CARD
===================================================== */

function ProductCard({
  product,
}: {
  product: AmaraProduct;
}) {
  const router = useRouter();
  const palette = usePalette();

  const saved = useShop(state =>
    state.wishlist.some(
      item => item.productId === product.id,
    ),
  );

  const toggleWishlist =
    useShop(state => state.toggleWishlist);

  const [imageFailed, setImageFailed] =
    useState(false);

  const [saving, setSaving] =
    useState(false);

  const [error, setError] =
    useState('');

  const request =
    useRef<AbortController | null>(null);

  useEffect(() => {
    setImageFailed(false);
  }, [product.imageUrl]);

  useEffect(() => {
    return () => {
      request.current?.abort();
      request.current = null;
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

  async function save() {
    if (request.current) return;

    const controller =
      new AbortController();

    request.current = controller;

    setSaving(true);
    setError('');

    const timeout = setTimeout(
      () => controller.abort(),
      12000,
    );

    try {
      const verified =
        await findPublicProduct(
          {
            productId: product.id,
            name: product.name,
          },
          controller.signal,
        );

      if (
        request.current !== controller
      ) {
        return;
      }

      if (
        controller.signal.aborted ||
        !verified ||
        verified.id !== product.id
      ) {
        throw new Error(
          'Product could not be verified.',
        );
      }

      toggleWishlist(verified);

    } catch {
      if (request.current === controller) {
        setError(
          'Unable to update wishlist. Try again.',
        );
      }
    } finally {
      clearTimeout(timeout);

      if (request.current === controller) {
        request.current = null;
        setSaving(false);
      }
    }
  }

  return (
    <View
      style={[
        styles.product,
        {
          backgroundColor: palette.surface,
          borderColor: palette.border,
        },
      ]}
    >
      <View
        style={[
          styles.artwork,
          { backgroundColor: palette.cream },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`View ${product.name}`}
          onPress={openProduct}
          style={styles.artworkButton}
        >
          {product.imageUrl && !imageFailed ? (
            <Image
              source={{ uri: product.imageUrl }}
              contentFit="cover"
              cachePolicy="memory-disk"
              transition={150}
              accessibilityLabel={product.name}
              onError={() => setImageFailed(true)}
              style={styles.productImage}
            />
          ) : (
            <View style={styles.imageFallback}>
              <ImageOff
                size={23}
                color={palette.secondary}
              />

              <Text
                style={[
                  styles.caption,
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
          onPress={() => void save()}
          style={[
            styles.heart,
            { backgroundColor: palette.surface },
          ]}
        >
          {saving ? (
            <ActivityIndicator
              size="small"
              color={palette.goldDark}
            />
          ) : (
            <Heart
              size={18}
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

      <View style={styles.productBody}>
        <Text
          style={[
            styles.productTitle,
            { color: palette.text },
          ]}
        >
          {product.name}
        </Text>

        {product.priceMinor !== null ? (
          <Text
            style={[
              styles.price,
              { color: palette.goldDark },
            ]}
          >
            From {formatAmaraPrice(
              product.priceMinor,
            )}
          </Text>
        ) : null}

        <Text
          style={[
            styles.caption,
            { color: palette.secondary },
          ]}
        >
          {product.reason}
        </Text>

        <Pressable
          accessibilityRole="button"
          onPress={openProduct}
          style={[
            styles.primary,
            { backgroundColor: palette.goldDark },
          ]}
        >
          <Text
            style={[
              styles.buttonText,
              { color: palette.surface },
            ]}
          >
            View fragrance
          </Text>

          <ArrowRight
            size={15}
            color={palette.surface}
          />
        </Pressable>

        {error ? (
          <Text
            style={[
              styles.caption,
              { color: palette.danger },
            ]}
          >
            {error}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/* =====================================================
   PERSISTENT HISTORY PANEL
===================================================== */

function HistoryPanel({
  visible,
  session,
  close,
}: {
  visible: boolean;
  session: Session;
  close: () => void;
}) {
  const palette = usePalette();

  const [deleteId, setDeleteId] =
    useState<string | null>(null);

  const selected =
    session.active?.id;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={close}
      presentationStyle="fullScreen"
    >
      <SafeAreaView
        style={[
          styles.screen,
          { backgroundColor: palette.background },
        ]}
      >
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
            <AmaraAvatar size={42} />

            <View style={styles.identity}>
              <Text
                style={[
                  styles.title,
                  { color: palette.text },
                ]}
              >
                Conversations
              </Text>

              <Text
                style={[
                  styles.caption,
                  { color: palette.secondary },
                ]}
              >
                Your personal Amara history
              </Text>
            </View>

            <Pressable
              accessibilityLabel="Close history"
              accessibilityRole="button"
              onPress={close}
              style={styles.iconButton}
            >
              <X
                size={23}
                color={palette.text}
              />
            </Pressable>
          </View>
        </View>

        <ScrollView
          contentContainerStyle={styles.historyContent}
        >
          <Pressable
            accessibilityRole="button"
            disabled={
              session.busy ||
              !session.ready
            }
            onPress={() => {
              session.newConversation();
              close();
            }}
            style={[
              styles.primary,
              { backgroundColor: palette.goldDark },
            ]}
          >
            <Plus
              size={19}
              color={palette.surface}
            />

            <Text
              style={[
                styles.buttonText,
                { color: palette.surface },
              ]}
            >
              New conversation
            </Text>
          </Pressable>

          <View
            style={[
              styles.memory,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
              },
            ]}
          >
            <Text
              style={[
                styles.sectionTitle,
                { color: palette.text },
              ]}
            >
              What Amara remembers
            </Text>

            <Text
              style={[
                styles.body,
                { color: palette.secondary },
              ]}
            >
              {session.preferredStyle
                ? `Your saved scent preference is ${session.preferredStyle}.`
                : 'No long-term scent preference has been saved yet.'}
            </Text>

            {session.state.style &&
            !session.state.exclusion &&
            session.state.style !==
              session.preferredStyle ? (
              <Pressable
                accessibilityRole="button"
                disabled={session.busy}
                onPress={() =>
                  void session.rememberPreference()
                }
              >
                <Text
                  style={[
                    styles.link,
                    { color: palette.goldDark },
                  ]}
                >
                  Remember {session.state.style} fragrances
                </Text>
              </Pressable>
            ) : null}

            {session.preferredStyle ? (
              <Pressable
                accessibilityRole="button"
                disabled={session.busy}
                onPress={() =>
                  void session.forgetPreference()
                }
              >
                <Text
                  style={[
                    styles.link,
                    { color: palette.danger },
                  ]}
                >
                  Forget saved preference
                </Text>
              </Pressable>
            ) : null}

            <Text
              style={[
                styles.caption,
                { color: palette.secondary },
              ]}
            >
              Previous conversations remain in your history
              until you delete them.
            </Text>
          </View>

          <View style={styles.sectionHeader}>
            <Text
              style={[
                styles.sectionTitle,
                { color: palette.text },
              ]}
            >
              Saved conversations
            </Text>

            <Pressable
              accessibilityRole="button"
              disabled={session.busy}
              onPress={() =>
                void session.refreshHistory()
              }
            >
              <RotateCcw
                size={19}
                color={palette.goldDark}
              />
            </Pressable>
          </View>

          {session.history.map(item => (
            <View
              key={item.id}
              style={[
                styles.historyItem,
                {
                  borderColor:
                    item.id === selected
                      ? palette.goldDark
                      : palette.border,

                  backgroundColor: palette.surface,
                },
              ]}
            >
              <Pressable
                accessibilityRole="button"
                disabled={session.busy}
                onPress={async () => {
                  await session.openConversation(
                    item.id,
                  );
                  close();
                }}
                style={styles.historyOpen}
              >
                <MessageCircle
                  size={21}
                  color={palette.goldDark}
                />

                <View style={styles.identity}>
                  <Text
                    numberOfLines={2}
                    style={[
                      styles.historyTitle,
                      { color: palette.text },
                    ]}
                  >
                    {item.title}
                  </Text>

                  <Text
                    style={[
                      styles.caption,
                      { color: palette.secondary },
                    ]}
                  >
                    {new Date(
                      item.updated_at,
                    ).toLocaleDateString('en-NG')}
                  </Text>
                </View>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  deleteId === item.id
                    ? 'Confirm deletion'
                    : 'Delete conversation'
                }
                disabled={session.busy}
                onPress={() => {
                  if (deleteId !== item.id) {
                    setDeleteId(item.id);
                    return;
                  }

                  setDeleteId(null);

                  void session.deleteConversation(
                    item.id,
                  );
                }}
                style={styles.iconButton}
              >
                {deleteId === item.id ? (
                  <Text
                    style={[
                      styles.caption,
                      { color: palette.danger },
                    ]}
                  >
                    Delete?
                  </Text>
                ) : (
                  <Trash2
                    size={18}
                    color={palette.secondary}
                  />
                )}
              </Pressable>
            </View>
          ))}

          {!session.history.length &&
          !session.loading ? (
            <Text
              style={[
                styles.body,
                { color: palette.secondary },
              ]}
            >
              Your conversations will appear here after
              your first message.
            </Text>
          ) : null}

          {session.hasMore ? (
            <Pressable
              accessibilityRole="button"
              disabled={session.busy}
              onPress={() =>
                void session.loadMore()
              }
              style={styles.secondaryButton}
            >
              <Text
                style={[
                  styles.link,
                  { color: palette.goldDark },
                ]}
              >
                Load older conversations
              </Text>
            </Pressable>
          ) : null}

          {session.busy ? (
            <ActivityIndicator
              color={palette.goldDark}
            />
          ) : null}

          {session.error ? (
            <Text
              style={[
                styles.body,
                { color: palette.danger },
              ]}
            >
              {session.error}
            </Text>
          ) : null}

          {session.memoryWarning ? (
            <Text
              style={[
                styles.caption,
                { color: palette.secondary },
              ]}
            >
              {session.memoryWarning}
            </Text>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

/* =====================================================
   MAIN CONVERSATION
===================================================== */

function Conversation({
  client,
  userId,
}: {
  client: CustomerClient;
  userId: string;
}) {
  const router = useRouter();
  const palette = usePalette();

  const session = useAmaraSession(
    client,
    userId,

    process.env
      .EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
      ?.trim() ?? '',
  );

  const [draft, setDraft] =
    useState('');

  const [showHistory, setShowHistory] =
    useState(false);

  const [sending, setSending] =
    useState(false);

  const [localError, setLocalError] =
    useState('');

  const list =
    useRef<FlatList<AmaraMessage>>(null);

  const follow = useRef(true);

  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;

    return () => {
      mounted.current = false;
    };
  }, []);

  async function send(
    text: string,
    retry = false,
  ) {
    if (
      session.busy ||
      !session.ready ||
      sending ||
      !text.trim()
    ) {
      return;
    }

    follow.current = true;

    setSending(true);
    setLocalError('');

    if (!retry) {
      setDraft('');
    }

    try {
      const accepted = retry
        ? await session.retry()
        : await session.send(text);

      if (!accepted &&
          !retry &&
          mounted.current) {
        setDraft(previous =>
          previous || text,
        );
      }
    } finally {
      if (mounted.current) {
        setSending(false);
      }
    }
  }

  function newChat() {
    if (session.busy) return;

    session.newConversation();

    follow.current = true;

    setDraft('');
    setLocalError('');
  }

  async function openSource(
    source: string,
  ) {
    try {
      if (source.endsWith('/shop')) {
        router.push('/shop');
        return;
      }

      await Linking.openURL(source);
    } catch {
      setLocalError(
        'Unable to open this page.',
      );
    }
  }

  function renderMessage({
    item,
  }: {
    item: AmaraMessage;
  }) {
    if (item.role === 'customer') {
      return (
        <View
          style={[
            styles.customerBubble,
            { backgroundColor: palette.goldDark },
          ]}
        >
          <Text
            selectable
            style={[
              styles.body,
              { color: palette.surface },
            ]}
          >
            {item.text}
          </Text>
        </View>
      );
    }

    return (
      <View style={styles.assistantRow}>
        <AmaraAvatar size={36} />

        <View style={styles.assistantBody}>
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
                styles.sender,
                { color: palette.goldDark },
              ]}
            >
              Amara
            </Text>

            <Text
              selectable
              style={[
                styles.body,
                { color: palette.text },
              ]}
            >
              {item.text}
            </Text>
          </View>

          {item.recommendations.length ? (
            <>
              <Text
                style={[
                  styles.sectionTitle,
                  { color: palette.text },
                ]}
              >
                Selected for you
              </Text>

              {item.recommendations.map(product => (
                <ProductCard
                  key={product.id}
                  product={product}
                />
              ))}
            </>
          ) : null}

          {item.sources.map(source => (
            <Pressable
              key={source}
              accessibilityRole="link"
              onPress={() =>
                void openSource(source)
              }
              style={styles.source}
            >
              <ExternalLink
                size={15}
                color={palette.goldDark}
              />

              <Text
                style={[
                  styles.link,
                  { color: palette.goldDark },
                ]}
              >
                {source.endsWith('/shop')
                  ? 'Explore the collection'
                  : source.endsWith('/contact')
                    ? 'Contact Golden Rose'
                    : source.endsWith('/faq')
                      ? 'Help and FAQ'
                      : 'About Golden Rose'}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
    );
  }

  const canSend =
    session.ready &&
    !session.busy &&
    !sending &&
    draft.trim().length > 0;

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={
        Platform.OS === 'ios'
          ? 'padding'
          : undefined
      }
    >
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
              styles.iconButton,
              { backgroundColor: palette.cream },
            ]}
          >
            <ArrowLeft
              size={22}
              color={palette.text}
            />
          </Pressable>

          <AmaraAvatar size={49} />

          <View style={styles.identity}>
            <Text
              style={[
                styles.title,
                { color: palette.text },
              ]}
            >
              Amara
            </Text>

            <Text
              numberOfLines={1}
              style={[
                styles.caption,
                { color: palette.secondary },
              ]}
            >
              Your fragrance consultant
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Conversation history"
            onPress={() => {
              setShowHistory(true);

              if (!session.busy) {
                void session.refreshHistory();
              }
            }}
            style={styles.iconButton}
          >
            <History
              size={22}
              color={palette.goldDark}
            />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New conversation"
            disabled={
              session.busy ||
              !session.ready
            }
            onPress={newChat}
            style={styles.iconButton}
          >
            <Plus
              size={24}
              color={palette.goldDark}
            />
          </Pressable>
        </View>
      </View>

      {session.loading ? (
        <View style={styles.center}>
          <AmaraAvatar size={70} />

          <ActivityIndicator
            color={palette.goldDark}
          />

          <Text
            style={[
              styles.caption,
              { color: palette.secondary },
            ]}
          >
            Restoring your conversations…
          </Text>
        </View>
      ) : (
        <FlatList
          ref={list}
          data={session.messages}
          renderItem={renderMessage}
          keyExtractor={item => String(item.id)}
          key={session.active?.id ?? 'new-chat'}
          style={styles.flex}
          contentContainerStyle={styles.conversation}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          initialNumToRender={10}
          maxToRenderPerBatch={8}
          windowSize={7}
          removeClippedSubviews={false}
          scrollEventThrottle={100}
          showsVerticalScrollIndicator={false}
          onScroll={({ nativeEvent }) => {
            const remaining =
              nativeEvent.contentSize.height -
              nativeEvent.contentOffset.y -
              nativeEvent.layoutMeasurement.height;

            follow.current = remaining < 160;
          }}
          onContentSizeChange={() => {
            if (follow.current) {
              list.current?.scrollToEnd({
                animated: session.messages.length > 0,
              });
            }
          }}
          ItemSeparatorComponent={() => (
            <View style={{ height: 20 }} />
          )}
          ListEmptyComponent={
            <View style={styles.welcome}>
              <AmaraAvatar size={86} />

              <Text
                style={[
                  styles.welcomeTitle,
                  { color: palette.text },
                ]}
              >
                Find your signature scent
              </Text>

              <Text
                style={[
                  styles.welcomeText,
                  { color: palette.secondary },
                ]}
              >
                {WELCOME}
              </Text>

              {session.preferredStyle ? (
                <Text
                  style={[
                    styles.caption,
                    { color: palette.goldDark },
                  ]}
                >
                  I remember that you enjoy{' '}
                  {session.preferredStyle} fragrances.
                </Text>
              ) : null}
            </View>
          }
          ListFooterComponent={
            <View style={styles.footer}>
              {sending ? (
                <TypingIndicator />
              ) : null}

              {!sending &&
              (session.error || localError) ? (
                <View
                  style={[
                    styles.recovery,
                    {
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.body,
                      { color: palette.danger },
                    ]}
                  >
                    {localError || session.error}
                  </Text>

                  {!session.ready ? (
                    <Pressable
                      accessibilityRole="button"
                      disabled={session.busy}
                      onPress={() =>
                        void session.refreshHistory()
                      }
                    >
                      <Text
                        style={[
                          styles.link,
                          { color: palette.goldDark },
                        ]}
                      >
                        Reload conversations
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}

              {!session.busy &&
              session.retryQuestion ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    void send(
                      session.retryQuestion!,
                      true,
                    )
                  }
                  style={styles.source}
                >
                  <RotateCcw
                    size={17}
                    color={palette.goldDark}
                  />

                  <Text
                    style={[
                      styles.link,
                      { color: palette.goldDark },
                    ]}
                  >
                    Retry unanswered message
                  </Text>
                </Pressable>
              ) : null}

              {!sending &&
              !session.busy &&
              session.ready &&
              !session.retryQuestion ? (
                <View style={styles.suggestions}>
                  {SUGGESTIONS.map(question => (
                    <Pressable
                      key={question}
                      accessibilityRole="button"
                      onPress={() =>
                        void send(question)
                      }
                      style={[
                        styles.chip,
                        {
                          backgroundColor: palette.cream,
                          borderColor: palette.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.buttonText,
                          { color: palette.text },
                        ]}
                      >
                        {question}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}

              {session.memoryWarning ? (
                <Text
                  style={[
                    styles.caption,
                    { color: palette.secondary },
                  ]}
                >
                  {session.memoryWarning}
                </Text>
              ) : null}
            </View>
          }
        />
      )}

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
            placeholder="Message Amara..."
            placeholderTextColor={palette.secondary}
            maxLength={500}
            editable={
              session.ready &&
              !session.busy &&
              !sending
            }
            multiline
            style={[
              styles.input,
              { color: palette.text },
            ]}
          />

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send message"
            accessibilityState={{
              disabled: !canSend,
              busy: sending,
            }}
            disabled={!canSend}
            onPress={() =>
              void send(draft)
            }
            style={[
              styles.send,
              {
                backgroundColor: palette.goldDark,

                opacity:
                  canSend || sending
                    ? 1
                    : 0.45,
              },
            ]}
          >
            {sending ? (
              <ActivityIndicator
                color={palette.surface}
              />
            ) : (
              <Send
                size={20}
                color={palette.surface}
              />
            )}
          </Pressable>
        </View>

        <Text
          style={[
            styles.disclaimer,
            { color: palette.secondary },
          ]}
        >
          Conversations are saved to your account.
          Confirm product details before ordering.
        </Text>
      </View>

      <Navigation />

      <HistoryPanel
        visible={showHistory}
        session={session}
        close={() => {
          follow.current = true;
          setShowHistory(false);
        }}
      />
    </KeyboardAvoidingView>
  );
}

/* =====================================================
   AUTHORIZED SCREEN
===================================================== */

export default function AmaraScreen() {
  const router = useRouter();
  const palette = usePalette();

  const customer =
    useCustomerSession();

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
        { backgroundColor: palette.background },
      ]}
    >
      <SeasonalBackground />

      {!customer.ready ? (
        <View style={styles.center}>
          <AmaraAvatar size={80} />

          <ActivityIndicator
            color={palette.goldDark}
          />
        </View>
      ) : customer.client &&
        customer.user &&
        verified ? (
        <Conversation
          key={customer.user.id}
          client={customer.client}
          userId={customer.user.id}
        />
      ) : (
        <>
          <View style={styles.center}>
            <AmaraAvatar size={105} />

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
                styles.welcomeText,
                { color: palette.secondary },
              ]}
            >
              Discover fragrances with your personal
              consultant. Sign in to save your conversations
              and personalized preferences.
            </Text>

            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/auth')}
              style={[
                styles.primary,
                { backgroundColor: palette.goldDark },
              ]}
            >
              <Text
                style={[
                  styles.buttonText,
                  { color: palette.surface },
                ]}
              >
                Sign in to Amara
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => router.replace('/shop')}
            >
              <Text
                style={[
                  styles.link,
                  { color: palette.goldDark },
                ]}
              >
                Continue shopping
              </Text>
            </Pressable>
          </View>

          <Navigation />
        </>
      )}
    </SafeAreaView>
  );
}

/* =====================================================
   GOLDEN ROSE RESPONSIVE STYLES
===================================================== */

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    minWidth: 0,
  },

  flex: {
    flex: 1,
    minHeight: 0,
    minWidth: 0,
  },

  header: {
    borderBottomWidth: 1,
  },

  headerInner: {
    width: '100%',
    maxWidth: 860,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 12,
    gap: 8,
  },

  iconButton: {
    width: 40,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },

  identity: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },

  title: {
    fontFamily: typography.editorial,
    fontSize: 23,
    lineHeight: 29,
    fontWeight: '600',
  },

  caption: {
    fontSize: 11,
    lineHeight: 17,
  },

  conversation: {
    width: '100%',
    maxWidth: 780,
    alignSelf: 'center',
    flexGrow: 1,
    padding: 15,
    paddingBottom: 24,
  },

  welcome: {
    alignItems: 'center',
    paddingVertical: 25,
    gap: 15,
  },

  welcomeTitle: {
    fontFamily: typography.editorial,
    fontSize: 29,
    lineHeight: 36,
    fontWeight: '600',
    textAlign: 'center',
  },

  welcomeText: {
    fontSize: 14,
    lineHeight: 24,
    maxWidth: 450,
    textAlign: 'center',
  },

  assistantRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
  },

  assistantBody: {
    flex: 1,
    minWidth: 0,
    gap: 10,
  },

  assistantBubble: {
    borderWidth: 1,
    borderRadius: 19,
    borderTopLeftRadius: 6,
    padding: 14,
    gap: 7,
  },

  customerBubble: {
    maxWidth: '85%',
    alignSelf: 'flex-end',
    borderRadius: 20,
    borderBottomRightRadius: 6,
    paddingHorizontal: 15,
    paddingVertical: 11,
  },

  sender: {
    fontSize: 12,
    fontWeight: '700',
  },

  body: {
    fontSize: 14,
    lineHeight: 23,
  },

  sectionTitle: {
    fontFamily: typography.editorial,
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
  },

  product: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderWidth: 1,
    borderRadius: 15,
    padding: 9,
    gap: 10,
  },

  artwork: {
    width: '36%',
    maxWidth: 145,
    minWidth: 78,
    minHeight: 130,
    overflow: 'hidden',
    borderRadius: 10,
    position: 'relative',
  },

  artworkButton: {
    flex: 1,
    minHeight: 130,
  },

  productImage: {
    width: '100%',
    height: '100%',
    minHeight: 130,
  },

  imageFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 7,
  },

  heart: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },

  productBody: {
    flex: 1,
    minWidth: 0,
    gap: 7,
  },

  productTitle: {
    fontFamily: typography.editorial,
    fontSize: 17,
    lineHeight: 23,
    fontWeight: '600',
  },

  price: {
    fontSize: 14,
    fontWeight: '700',
  },

  primary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minHeight: 44,
    borderRadius: 24,
    paddingHorizontal: 13,
    paddingVertical: 9,
  },

  buttonText: {
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },

  source: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 38,
  },

  link: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 20,
    flexShrink: 1,
  },

  footer: {
    paddingTop: 20,
    gap: 15,
  },

  typingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: 23,
    paddingHorizontal: 18,
    paddingVertical: 13,
    gap: 7,
  },

  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },

  suggestions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'center',
  },

  chip: {
    borderWidth: 1,
    borderRadius: 22,
    minHeight: 40,
    paddingHorizontal: 13,
    paddingVertical: 10,
    justifyContent: 'center',
  },

  recovery: {
    borderWidth: 1,
    borderRadius: 13,
    padding: 13,
    gap: 9,
  },

  composerArea: {
    borderTopWidth: 1,
    padding: 10,
    gap: 6,
  },

  composer: {
    width: '100%',
    maxWidth: 780,
    alignSelf: 'center',
    borderWidth: 1,
    borderRadius: 26,
    flexDirection: 'row',
    alignItems: 'flex-end',
    padding: 6,
    gap: 6,
  },

  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 42,
    maxHeight: 112,
    fontSize: 15,
    lineHeight: 22,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },

  send: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },

  disclaimer: {
    fontSize: 10,
    lineHeight: 15,
    textAlign: 'center',
  },

  navigation: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingHorizontal: 4,
    paddingVertical: 8,
  },

  navItem: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 43,
    gap: 5,
  },

  navLabel: {
    fontSize: 10,
    fontWeight: '600',
  },

  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 25,
    gap: 17,
  },

  historyContent: {
    width: '100%',
    maxWidth: 700,
    alignSelf: 'center',
    padding: 17,
    gap: 14,
  },

  memory: {
    borderWidth: 1,
    borderRadius: 15,
    padding: 15,
    gap: 10,
  },

  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  historyItem: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 13,
    padding: 10,
    gap: 5,
  },

  historyOpen: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 45,
  },

  historyTitle: {
    fontSize: 14,
    fontWeight: '600',
  },

  secondaryButton: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
});