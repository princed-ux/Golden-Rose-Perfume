
import {
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react-native';

import {
  ProductGrid,
  Button,
  findPublicProduct,
  useUI,
} from './commerce';

import {
  useCustomerSession,
} from '../lib/customer-auth';

import {
  BUDGET_OPTIONS,
  useFragranceDiscovery,
} from '../lib/fragrance-discovery';

import type {
  Product,
} from '../lib/catalogue';

import {
  colors,
  usePalette,
  useThemedStyles,
} from '../theme/brand';

/* =====================================================
   AMARA CUSTOMER RECOMMENDATIONS
===================================================== */

const LIVE_AI_ENABLED =
  process.env
    .EXPO_PUBLIC_AMARA_CUSTOMER_ENABLED
    === 'true';

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Discovery =
  ReturnType<
    typeof useFragranceDiscovery
  >;

type RecommendationReason = {
  id: string;
  name: string;
  reason: string;
};

type AssistantAnswer = {
  text: string;
  products: Product[];
  reasons: RecommendationReason[];
};

type Props = {
  initiallyOpen?: boolean;
  discovery: Discovery;
  categories: string[];

  onProduct: (
    product: Product,
  ) => void;

  onSignIn: () => void;
};

export default function AmaraRecommendations({
  initiallyOpen = false,
  discovery,
  categories,
  onProduct,
  onSignIn,
}: Props) {
  const palette = usePalette();
  const ui = useUI();

  const styles =
    useThemedStyles(baseStyles);

  const customer =
    useCustomerSession();

  const [showPreferences, setShowPreferences] =
    useState(false);

  const [showAssistant, setShowAssistant] = useState(initiallyOpen);

  const [question, setQuestion] =
    useState('');

  const [submitted, setSubmitted] =
    useState('');

  const [answer, setAnswer] =
    useState<AssistantAnswer | null>(
      null,
    );

  const [busy, setBusy] =
    useState(false);

  const [error, setError] =
    useState('');

  const request =
    useRef<AbortController | null>(
      null,
    );

  const identity =
    useRef(
      customer.user?.id ?? null,
    );

  useEffect(() => {
    identity.current =
      customer.user?.id ?? null;

    request.current?.abort();

  }, [customer.user?.id]);

  useEffect(() => {
    return () => {
      request.current?.abort();
    };
  }, []);

  const preferences =
    discovery.preferences;

  const recommended =
    discovery.recommendations
      .slice(0, 4);

  const availableCategories =
    Array.from(
      new Set(
        categories
          .map(item => item.trim())
          .filter(Boolean),
      ),
    );

  /* =====================================================
     CUSTOMER PREFERENCE CONTROLS
  ===================================================== */

  function toggleCategory(
    category: string,
  ) {
    if (
      !discovery.ready ||
      !preferences.enabled
    ) {
      return;
    }

    const selected =
      preferences.categories.includes(
        category,
      );

    discovery.setPreferences({
      ...preferences,

      categories:
        selected
          ? preferences.categories.filter(
              item => item !== category,
            )
          : [
              ...preferences.categories,
              category,
            ].slice(0, 12),
    });
  }

  function changePersonalization(
    enabled: boolean,
  ) {
    discovery.setPreferences({
      ...preferences,
      enabled,
    });
  }

  /* =====================================================
     OPTIONAL LIVE AI QUESTIONS

     The automatic recommendation engine above
     does not depend on this service.
  ===================================================== */

  async function askAmara() {
    if (
      !LIVE_AI_ENABLED ||
      request.current ||
      !customer.client ||
      !customer.user
    ) {
      return;
    }

    const text = question.trim();

    if (
      text.length < 3 ||
      text.length > 500
    ) {
      setError(
        'Enter a question between 3 and 500 characters.',
      );

      return;
    }

    const controller =
      new AbortController();

    request.current = controller;

    const userId =
      customer.user.id;

    const timeout = setTimeout(
      () => controller.abort(),
      40000,
    );

    setBusy(true);
    setError('');
    setAnswer(null);
    setSubmitted(text);

    try {
      const url =
        process.env
          .EXPO_PUBLIC_SUPABASE_URL;

      const key =
        process.env
          .EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

      if (
        url !==
          'https://eixbmsethgrtezhdmgsh.supabase.co' ||
        !key?.startsWith(
          'sb_publishable_',
        )
      ) {
        throw new Error(
          'Amara is not configured.',
        );
      }

      const session =
        await customer.client.auth
          .getSession();

      const token =
        session.data.session
          ?.access_token;

      if (
        session.error ||
        !token ||
        session.data.session?.user.id !==
          userId
      ) {
        throw new Error(
          'Please sign in again.',
        );
      }

      if (
        controller.signal.aborted ||
        identity.current !== userId
      ) {
        return;
      }

      const response = await fetch(
        `${url}/functions/v1/amara-customer`,

        {
          method: 'POST',

          headers: {
            apikey: key,

            Authorization:
              `Bearer ${token}`,

            'Content-Type':
              'application/json',
          },

          /*
           * Send only the question the customer
           * intentionally submits.
           *
           * Do not automatically send browsing
           * history, shopping bags or account
           * contact information.
           */
          body: JSON.stringify({
            question: text,
          }),

          signal: controller.signal,
        },
      );

      const result =
        await response.json()
          .catch(() => null);

      if (
        !response.ok ||
        result?.ok !== true ||
        typeof result.answer !== 'string' ||
        !Array.isArray(
          result.recommendations,
        )
      ) {
        throw new Error(
          typeof result?.error === 'string'
            ? result.error
            : 'Amara is temporarily unavailable.',
        );
      }

      const recommendations:
        RecommendationReason[] =
          result.recommendations
            .filter(
              (
                item:
                  RecommendationReason,
              ) =>
                item &&
                typeof item.id === 'string' &&
                UUID.test(item.id) &&
                typeof item.name === 'string' &&
                typeof item.reason === 'string',
            )
            .slice(0, 4);

      const unique =
        Array.from(
          new Map(
            recommendations.map(
              item => [
                item.id,
                item,
              ],
            ),
          ).values(),
        );

      const resolved =
        await Promise.allSettled(
          unique.map(item =>
            findPublicProduct(
              {
                productId: item.id,
                name: item.name,
              },

              controller.signal,
            ),
          ),
        );

      const products =
        resolved.flatMap(item =>
          item.status === 'fulfilled' &&
          item.value
            ? [item.value]
            : [],
        );

      if (
        controller.signal.aborted ||
        identity.current !== userId
      ) {
        return;
      }

      const verifiedIds =
        new Set(
          products.map(
            product => product.id,
          ),
        );

      setAnswer({
        text:
          result.answer.slice(0, 3000),

        products,

        reasons:
          unique.filter(item =>
            verifiedIds.has(item.id),
          ),
      });

      setQuestion('');
    } catch (issue) {
      if (
        identity.current !== userId
      ) {
        return;
      }

      setError(
        controller.signal.aborted
          ? 'The request was cancelled or timed out.'
          : issue instanceof Error
            ? issue.message
            : 'Amara could not complete your request.',
      );
    } finally {
      clearTimeout(timeout);

      if (
        request.current === controller
      ) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  function toggleAssistant() {
    if (showAssistant) {
      request.current?.abort();
    }

    setShowAssistant(
      current => !current,
    );
  }

  /* =====================================================
     RECOMMENDATION INTERFACE
  ===================================================== */

  return (
    <View style={styles.section}>
      <View style={styles.heading}>
        <View style={styles.headingIcon}>
          <Sparkles
            size={23}
            strokeWidth={1.6}
            color={palette.goldDark}
          />
        </View>

        <View style={styles.headingText}>
          <Text
            accessibilityRole="header"
            style={styles.title}
          >
            {discovery.personalized
              ? 'Selected for you'
              : 'Discover something new'}
          </Text>

          <Text style={ui.small}>
            Fragrance discovery with Amara
          </Text>
        </View>

        <Pressable
          accessibilityRole="button"

          accessibilityLabel={
            'Fragrance preferences'
          }

          accessibilityState={{
            expanded: showPreferences,
          }}

          disabled={!discovery.ready}

          onPress={() =>
            setShowPreferences(
              value => !value,
            )
          }

          style={[
            styles.iconButton,

            showPreferences &&
              styles.activeIcon,
          ]}
        >
          <SlidersHorizontal
            size={21}

            color={
              showPreferences
                ? palette.white
                : palette.goldDark
            }
          />
        </Pressable>
      </View>

      {/* Personalized controls are expandable,
          not a compulsory onboarding step. */}

      {showPreferences ? (
        <View style={ui.panel}>
          <View style={styles.preferenceHeader}>
            <View style={styles.preferenceText}>
              <Text style={styles.label}>
                Personalize my suggestions
              </Text>

              <Text style={ui.muted}>
                Use your fragrance preferences and
                shopping activity on this device.
              </Text>
            </View>

            <Switch
              value={preferences.enabled}

              disabled={!discovery.ready}

              onValueChange={
                changePersonalization
              }

              trackColor={{
                false: palette.border,
                true: palette.goldDark,
              }}

              thumbColor="#FFFFFF"

              accessibilityLabel={
                'Personalize fragrance recommendations'
              }
            />
          </View>

          {preferences.enabled ? (
            <>
              {availableCategories.length > 0 ? (
                <>
                  <Text style={styles.label}>
                    Fragrances you like
                  </Text>

                  <Text style={ui.small}>
                    Choose one or more categories.
                  </Text>

                  <ScrollView
                    horizontal

                    showsHorizontalScrollIndicator={
                      false
                    }

                    contentContainerStyle={
                      styles.chips
                    }
                  >
                    {availableCategories.map(
                      category => {
                        const selected =
                          preferences.categories
                            .includes(category);

                        return (
                          <Pressable
                            key={category}

                            accessibilityRole="button"

                            accessibilityState={{
                              selected,
                            }}

                            onPress={() =>
                              toggleCategory(
                                category,
                              )
                            }

                            style={[
                              styles.chip,

                              selected &&
                                styles.selectedChip,
                            ]}
                          >
                            <Text
                              style={[
                                styles.chipText,

                                selected && {
                                  color:
                                    palette.white,
                                },
                              ]}
                            >
                              {category}
                            </Text>
                          </Pressable>
                        );
                      },
                    )}
                  </ScrollView>
                </>
              ) : null}

              <Text style={styles.label}>
                Preferred budget
              </Text>

              <View style={styles.budgets}>
                {BUDGET_OPTIONS.map(option => {
                  const selected =
                    preferences.budget ===
                    option.id;

                  return (
                    <Pressable
                      key={option.id}

                      accessibilityRole="button"

                      accessibilityState={{
                        selected,
                      }}

                      onPress={() =>
                        discovery.setPreferences({
                          ...preferences,

                          budget:
                            option.id,
                        })
                      }

                      style={[
                        styles.chip,

                        selected &&
                          styles.selectedChip,
                      ]}
                    >
                      <Text
                        style={[
                          styles.chipText,

                          selected && {
                            color:
                              palette.white,
                          },
                        ]}
                      >
                        {option.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Pressable
                accessibilityRole="button"

                onPress={
                  discovery.reset
                }

                style={styles.reset}
              >
                <RotateCcw
                  size={16}
                  color={palette.secondary}
                />

                <Text style={ui.muted}>
                  Reset my preferences
                </Text>
              </Pressable>
            </>
          ) : (
            <Text style={ui.muted}>
              Personalization is off. You will
              continue to see rotating products
              from the available collection.
            </Text>
          )}

          <Button
            secondary

            onPress={() =>
              setShowPreferences(false)
            }
          >
            Done
          </Button>
        </View>
      ) : null}

      {/* Actual published product recommendations */}

      {recommended.length > 0 ? (
        <>
          <ProductGrid
            products={
              recommended.map(
                item => item.product,
              )
            }

            onProduct={onProduct}
          />

          {discovery.personalized ? (
            <Text style={ui.small}>
              Suggestions are based on your
              selected preferences and recent
              shopping activity.
            </Text>
          ) : null}
        </>
      ) : (
        <View style={styles.empty}>
          <Text style={styles.label}>
            No matching fragrances
          </Text>

          <Text style={ui.muted}>
            Try adjusting your preferred budget
            or fragrance categories.
          </Text>

          <Button
            secondary

            onPress={() =>
              setShowPreferences(true)
            }
          >
            Adjust preferences
          </Button>
        </View>
      )}

      {/* Optional AI assistance appears only
          after backend activation. */}

      {LIVE_AI_ENABLED ? (
        <View style={styles.assistant}>
          <Pressable
            accessibilityRole="button"

            accessibilityState={{
              expanded: showAssistant,
            }}

            onPress={toggleAssistant}

            style={styles.assistantHeader}
          >
            <Sparkles
              size={20}
              color={palette.goldDark}
            />

            <View style={styles.headingText}>
              <Text style={styles.label}>
                Need help choosing?
              </Text>

              <Text style={ui.small}>
                Ask Amara a fragrance question
              </Text>
            </View>

            {showAssistant ? (
              <ChevronUp
                size={19}
                color={palette.goldDark}
              />
            ) : (
              <ChevronDown
                size={19}
                color={palette.goldDark}
              />
            )}
          </Pressable>

          {showAssistant ? (
            <View style={styles.assistantBody}>
              {!customer.ready ? (
                <ActivityIndicator
                  size="small"
                  color={palette.goldDark}
                />
              ) : !customer.user ? (
                <>
                  <Text style={ui.muted}>
                    Sign in to receive AI-assisted
                    fragrance advice.
                  </Text>

                  <Button
                    onPress={onSignIn}
                  >
                    Sign in
                  </Button>
                </>
              ) : (
                <>
                  {submitted ? (
                    <View style={styles.question}>
                      <Text style={styles.questionText}>
                        {submitted}
                      </Text>
                    </View>
                  ) : null}

                  {busy ? (
                    <View style={styles.thinking}>
                      <ActivityIndicator
                        size="small"

                        color={
                          palette.goldDark
                        }
                      />

                      <Text style={ui.muted}>
                        Finding suitable fragrances...
                      </Text>
                    </View>
                  ) : null}

                  {answer ? (
                    <View style={styles.answer}>
                      <Text style={styles.label}>
                        Amara
                      </Text>

                      <Text style={styles.answerText}>
                        {answer.text}
                      </Text>

                      {answer.reasons.map(item => (
                        <View
                          key={item.id}

                          style={styles.reason}
                        >
                          <Text style={ui.productName}>
                            {item.name}
                          </Text>

                          <Text style={ui.muted}>
                            {item.reason}
                          </Text>
                        </View>
                      ))}

                      {answer.products.length > 0 ? (
                        <ProductGrid
                          products={
                            answer.products
                          }

                          onProduct={
                            onProduct
                          }
                        />
                      ) : null}
                    </View>
                  ) : null}

                  {error ? (
                    <Text
                      accessibilityLiveRegion="polite"

                      style={ui.error}
                    >
                      {error}
                    </Text>
                  ) : null}

                  <View style={styles.composer}>
                    <TextInput
                      value={question}

                      onChangeText={
                        setQuestion
                      }

                      editable={!busy}
                      multiline
                      maxLength={500}

                      style={styles.input}

                      placeholder={
                        'What fragrance are you looking for?'
                      }

                      placeholderTextColor={
                        palette.muted
                      }

                      accessibilityLabel={
                        'Your fragrance question'
                      }
                    />

                    <Pressable
                      accessibilityRole="button"

                      accessibilityLabel={
                        'Send fragrance question'
                      }

                      disabled={
                        busy ||
                        question.trim().length < 3
                      }

                      onPress={() => {
                        void askAmara();
                      }}

                      style={[
                        styles.send,

                        (
                          busy ||
                          question.trim().length < 3
                        ) && {
                          opacity: 0.45,
                        },
                      ]}
                    >
                      <Send
                        size={20}
                        color="#FFFFFF"
                      />
                    </Pressable>
                  </View>

                  <Text style={ui.small}>
                    AI answers may be imperfect.
                    Do not include passwords,
                    payment details or sensitive
                    personal information.
                  </Text>
                </>
              )}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/* =====================================================
   RESPONSIVE AND SEASONAL STYLING
===================================================== */

const baseStyles = StyleSheet.create({
  section: {
    width: '100%',
    gap: 14,
    paddingVertical: 8,
  },

  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },

  headingIcon: {
    width: 46,
    height: 46,
    borderRadius: 15,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },

  headingText: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },

  title: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.text,
  },

  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },

  activeIcon: {
    backgroundColor: colors.espresso,
    borderColor: colors.espresso,
  },

  preferenceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },

  preferenceText: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },

  label: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },

  chips: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },

  budgets: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },

  chip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },

  selectedChip: {
    backgroundColor: colors.espresso,
    borderColor: colors.espresso,
  },

  chipText: {
    fontSize: 12,
    fontWeight: '500',
    color: colors.text,
  },

  reset: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },

  empty: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 15,
    padding: 16,
    gap: 12,
  },

  assistant: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    overflow: 'hidden',
  },

  assistantHeader: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },

  assistantBody: {
    padding: 14,
    gap: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },

  question: {
    alignSelf: 'flex-end',
    backgroundColor: colors.espresso,
    borderRadius: 16,
    padding: 14,
    maxWidth: '95%',
  },

  questionText: {
    color: '#FFFFFF',
    fontSize: 14,
    lineHeight: 22,
  },

  thinking: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },

  answer: {
    gap: 12,
  },

  answerText: {
    color: colors.text,
    fontSize: 14,
    lineHeight: 24,
  },

  reason: {
    gap: 6,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },

  composer: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'flex-end',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    borderRadius: 15,
    padding: 7,
    gap: 8,
  },

  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    maxHeight: 140,
    paddingHorizontal: 10,
    paddingVertical: 10,
    color: colors.text,
    fontSize: 16,
  },

  send: {
    width: 46,
    height: 46,
    borderRadius: 12,
    backgroundColor: colors.espresso,
    alignItems: 'center',
    justifyContent: 'center',
  },
});