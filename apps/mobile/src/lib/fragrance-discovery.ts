
import {
  createContext,
  createElement,
  useContext,
  type PropsWithChildren,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';

import AsyncStorage from
  '@react-native-async-storage/async-storage';

import {
  useShop,
} from '../components/commerce';

import type {
  Product,
} from './catalogue';

/* =====================================================
   GOLDEN ROSE — FRAGRANCE DISCOVERY ENGINE

   Local, account-scoped personalization.
   No paid AI request is required for automatic
   fragrance recommendations.
===================================================== */

const STORAGE_PREFIX =
  'golden-rose-fragrance-discovery-v1:';

const MAX_SIGNALS = 100;

const SESSION_SEED =
  Math.floor(
    Math.random() * 0xffffffff,
  ) >>> 0;

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type BudgetPreference =
  | 'any'
  | 'under-15000'
  | '15000-30000'
  | '30000-60000'
  | 'over-60000';

export const BUDGET_OPTIONS:
  readonly {
    id: BudgetPreference;
    label: string;
  }[] = [
    {
      id: 'any',
      label: 'Any budget',
    },
    {
      id: 'under-15000',
      label: 'Under ₦15,000',
    },
    {
      id: '15000-30000',
      label: '₦15,000 – ₦30,000',
    },
    {
      id: '30000-60000',
      label: '₦30,000 – ₦60,000',
    },
    {
      id: 'over-60000',
      label: 'Over ₦60,000',
    },
  ];

export type FragrancePreferences = {
  enabled: boolean;
  categories: string[];
  budget: BudgetPreference;
};

type ProductSignal = {
  productId: string;
  views: number;
  saves: number;
  bagAdds: number;
  updatedAt: number;
};

type DiscoveryProfile = {
  preferences: FragrancePreferences;
  signals: ProductSignal[];
};

type ScopedProfile = {
  key: string;
  profile: DiscoveryProfile;
};

export type DiscoveryRecommendation = {
  product: Product;
  reason: string;
  score: number;
};

/* =====================================================
   DEFAULT PREFERENCES
===================================================== */

function emptyProfile(): DiscoveryProfile {
  return {
    preferences: {
      enabled: true,
      categories: [],
      budget: 'any',
    },

    signals: [],
  };
}

function record(
  value: unknown,
): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value)
  );
}

function cleanCategory(
  value: unknown,
) {
  return typeof value === 'string'
    ? value.trim().slice(0, 120)
    : '';
}

function validBudget(
  value: unknown,
): value is BudgetPreference {
  return BUDGET_OPTIONS.some(
    option => option.id === value,
  );
}

function boundedCount(
  value: unknown,
  limit: number,
) {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value)
  ) {
    return 0;
  }

  return Math.max(
    0,
    Math.min(
      limit,
      Math.floor(value),
    ),
  );
}

/* =====================================================
   VALIDATE PERSISTED DISCOVERY PROFILE
===================================================== */

function parseProfile(
  raw: string | null,
): DiscoveryProfile {
  if (!raw) return emptyProfile();

  try {
    const value: unknown =
      JSON.parse(raw);

    if (!record(value)) {
      return emptyProfile();
    }

    const preferences =
      record(value.preferences)
        ? value.preferences
        : {};

    const categories =
      Array.isArray(
        preferences.categories,
      )
        ? Array.from(
            new Set(
              preferences.categories
                .map(cleanCategory)
                .filter(Boolean),
            ),
          ).slice(0, 12)
        : [];

    const signals =
      Array.isArray(value.signals)
        ? value.signals.flatMap(item => {
            if (
              !record(item) ||
              typeof item.productId !==
                'string' ||
              !UUID.test(item.productId) ||
              typeof item.updatedAt !==
                'number' ||
              !Number.isFinite(
                item.updatedAt,
              )
            ) {
              return [];
            }

            if (
              Date.now() -
                item.updatedAt >
              180 * 86400000
            ) {
              return [];
            }

            return [{
              productId: item.productId,

              views: boundedCount(
                item.views,
                20,
              ),

              saves: boundedCount(
                item.saves,
                5,
              ),

              bagAdds: boundedCount(
                item.bagAdds,
                10,
              ),

              updatedAt:
                item.updatedAt,
            }];
          })
        : [];

    const enabled =
      preferences.enabled !== false;

    return {
      preferences: {
        enabled,
        categories,

        budget:
          validBudget(preferences.budget)
            ? preferences.budget
            : 'any',
      },

      signals:
        enabled
          ? Array.from(
              new Map(
                signals.map(item => [
                  item.productId,
                  item,
                ]),
              ).values(),
            )
              .sort(
                (a, b) =>
                  b.updatedAt - a.updatedAt,
              )
              .slice(0, MAX_SIGNALS)
          : [],
    };
  } catch {
    return emptyProfile();
  }
}

/* =====================================================
   SESSION-STABLE PRODUCT ROTATION
===================================================== */

function hash(
  value: string,
  seed = SESSION_SEED,
) {
  let result =
    (2166136261 ^ seed) >>> 0;

  for (
    let index = 0;
    index < value.length;
    index += 1
  ) {
    result ^= value.charCodeAt(index);

    result = Math.imul(
      result,
      16777619,
    ) >>> 0;
  }

  result ^= result >>> 16;

  result = Math.imul(
    result,
    0x7feb352d,
  );

  result ^= result >>> 15;

  result = Math.imul(
    result,
    0x846ca68b,
  );

  return (
    result ^ (result >>> 16)
  ) >>> 0;
}

function uniqueProducts(
  products: readonly Product[],
) {
  return Array.from(
    new Map(
      products.map(product => [
        product.id,
        product,
      ]),
    ).values(),
  );
}

export function rotateProducts(
  products: readonly Product[],
  limit = 10,
) {
  return uniqueProducts(products)
    .sort(
      (left, right) =>
        hash(left.id) -
          hash(right.id) ||
        left.id.localeCompare(
          right.id,
        ),
    )
    .slice(0, limit);
}

/* =====================================================
   PRICE AND FRAGRANCE MATCHING
===================================================== */

function prices(product: Product) {
  return product.variants
    .filter(variant =>
      variant.currency === 'NGN' &&
      Number.isSafeInteger(
        variant.priceMinor,
      ) &&
      variant.priceMinor >= 0,
    )
    .map(variant => variant.priceMinor);
}

function priceOf(product: Product) {
  const values = prices(product);

  return values.length
    ? Math.min(...values)
    : null;
}

function withinBudget(
  product: Product,
  budget: BudgetPreference,
) {
  const values = prices(product);

  if (!values.length) return false;

  if (budget === 'any') return true;

  return values.some(price => {
    switch (budget) {
      case 'under-15000':
        return price < 1500000;

      case '15000-30000':
        return (
          price >= 1500000 &&
          price < 3000000
        );

      case '30000-60000':
        return (
          price >= 3000000 &&
          price <= 6000000
        );

      case 'over-60000':
        return price > 6000000;

      default:
        return false;
    }
  });
}

function normalized(
  value: string | null | undefined,
) {
  return (value ?? '')
    .trim()
    .toLowerCase();
}

function addWeight(
  target: Map<string, number>,
  key: string,
  amount: number,
) {
  if (!key) return;

  target.set(
    key,
    (target.get(key) ?? 0) +
      amount,
  );
}

/* =====================================================
   CUSTOMER PREFERENCE RANKING
===================================================== */

export function rankRecommendations(
  source: readonly Product[],
  profile: DiscoveryProfile,
  limit = 4,
): DiscoveryRecommendation[] {
  const products =
    uniqueProducts(source);

  const preferences =
    profile.preferences;

  const byId = new Map(
    products.map(product => [
      product.id,
      product,
    ]),
  );

  const categoryWeights =
    new Map<string, number>();

  const brandWeights =
    new Map<string, number>();

  const observedPrices: {
    price: number;
    weight: number;
  }[] = [];

  const observedIds =
    new Set<string>();

  if (preferences.enabled) {
    for (
      const signal of profile.signals
    ) {
      const product = byId.get(
        signal.productId,
      );

      if (!product) continue;

      const ageDays =
        Math.max(
          0,
          Date.now() -
            signal.updatedAt,
        ) / 86400000;

      const recency =
        Math.pow(
          0.5,
          ageDays / 45,
        );

      const weight =
        (
          signal.views +
          signal.saves * 5 +
          signal.bagAdds * 7
        ) * recency;

      if (weight <= 0) continue;

      observedIds.add(product.id);

      addWeight(
        categoryWeights,

        normalized(
          product.category,
        ),

        weight,
      );

      addWeight(
        brandWeights,

        normalized(
          product.brand,
        ),

        weight,
      );

      const price = priceOf(product);

      if (price !== null) {
        observedPrices.push({
          price,
          weight,
        });
      }
    }
  }

  const preferredCategories =
    new Set(
      preferences.categories.map(
        normalized,
      ),
    );

  const totalPriceWeight =
    observedPrices.reduce(
      (sum, item) =>
        sum + item.weight,
      0,
    );

  const preferredPrice =
    totalPriceWeight > 0
      ? observedPrices.reduce(
          (sum, item) =>
            sum +
            item.price * item.weight,
          0,
        ) / totalPriceWeight
      : null;

  const hasPersonalPreferences =
    preferences.enabled &&
    (
      preferredCategories.size > 0 ||
      profile.signals.length > 0 ||
      preferences.budget !== 'any'
    );

  const candidates = products
    .filter(product =>
      withinBudget(
        product,

        preferences.enabled
          ? preferences.budget
          : 'any',
      ),
    )
    .map(product => {
      const category =
        normalized(product.category);

      const brand =
        normalized(product.brand);

      /*
       * A small random contribution preserves
       * variety between application sessions.
       */
      let score =
        hash(product.id) /
        0xffffffff;

      let reason =
        'Discover something new from the collection.';

      if (!hasPersonalPreferences) {
        return {
          product,
          score,
          reason,
        };
      }

      if (
        preferredCategories.has(
          category,
        )
      ) {
        score += 30;

        reason =
          'Matches your selected fragrance preferences.';
      }

      const categoryScore =
        categoryWeights.get(category) ??
        0;

      const brandScore =
        brandWeights.get(brand) ??
        0;

      if (categoryScore > 0) {
        score += Math.min(
          24,
          categoryScore * 2,
        );

        if (
          !preferredCategories.has(
            category,
          )
        ) {
          reason =
            'From a category you have explored before.';
        }
      }

      if (brandScore > 0) {
        score += Math.min(
          16,
          brandScore,
        );

        if (
          categoryScore === 0 &&
          !preferredCategories.has(
            category,
          )
        ) {
          reason =
            'From a brand you have shown interest in.';
        }
      }

      const price = priceOf(product);

      if (
        preferredPrice !== null &&
        preferredPrice > 0 &&
        price !== null
      ) {
        const difference =
          Math.abs(
            price - preferredPrice,
          ) / preferredPrice;

        if (difference <= 0.3) {
          score += 6;

          if (
            categoryScore === 0 &&
            brandScore === 0 &&
            !preferredCategories.has(
              category,
            )
          ) {
            reason =
              'Within a price range you usually explore.';
          }
        }
      }

      if (
        preferences.budget !== 'any'
      ) {
        score += 4;

        if (
          categoryScore === 0 &&
          brandScore === 0 &&
          !preferredCategories.has(
            category,
          )
        ) {
          reason =
            'Includes an option within your selected budget.';
        }
      }

      /*
       * Encourage discovery instead of repeatedly
       * recommending the exact products the
       * customer has already viewed.
       */
      if (observedIds.has(product.id)) {
        score -= 9;
      }

      return {
        product,
        score,
        reason,
      };
    })
    .sort(
      (left, right) =>
        right.score - left.score ||
        left.product.id.localeCompare(
          right.product.id,
        ),
    );

  const selected:
    DiscoveryRecommendation[] = [];

  const categoriesUsed =
    new Map<string, number>();

  /*
   * First pass: maintain some diversity.
   */
  for (const item of candidates) {
    const category =
      normalized(
        item.product.category,
      );

    const used =
      categoriesUsed.get(category) ??
      0;

    if (
      category &&
      used >= 2
    ) {
      continue;
    }

    selected.push(item);

    categoriesUsed.set(
      category,
      used + 1,
    );

    if (selected.length >= limit) {
      return selected;
    }
  }

  /*
   * Second pass: fill remaining positions
   * if the catalogue has limited categories.
   */
  const chosen = new Set(
    selected.map(
      item => item.product.id,
    ),
  );

  for (const item of candidates) {
    if (
      chosen.has(item.product.id)
    ) {
      continue;
    }

    selected.push(item);

    if (selected.length >= limit) {
      break;
    }
  }

  return selected;
}

/* =====================================================
   RECORD BOUNDED SHOPPING SIGNALS
===================================================== */

type SignalKind =
  | 'views'
  | 'saves'
  | 'bagAdds';

function addSignal(
  profile: DiscoveryProfile,
  productId: string,
  kind: SignalKind,
): DiscoveryProfile {
  if (
    !profile.preferences.enabled ||
    !UUID.test(productId)
  ) {
    return profile;
  }

  const existing =
    profile.signals.find(
      item =>
        item.productId === productId,
    );

  const next: ProductSignal = {
    productId,

    views: existing?.views ?? 0,

    saves: existing?.saves ?? 0,

    bagAdds: existing?.bagAdds ?? 0,

    updatedAt: Date.now(),
  };

  const limits = {
    views: 20,
    saves: 5,
    bagAdds: 10,
  };

  next[kind] = Math.min(
    limits[kind],
    next[kind] + 1,
  );

  return {
    ...profile,

    signals: [
      next,

      ...profile.signals.filter(
        item =>
          item.productId !== productId,
      ),
    ].slice(0, MAX_SIGNALS),
  };
}

/* =====================================================
   REACTIVE CUSTOMER DISCOVERY HOOK
===================================================== */

function useDiscoveryProfile(
  customerId: string | null,
  customerReady: boolean,
) {
  const storageKey = customerReady
    ? STORAGE_PREFIX +
      (
        customerId
          ? `customer:${customerId}`
          : 'guest'
      )
    : null;

  const [state, setState] =
    useState<ScopedProfile | null>(
      null,
    );

  const ready =
    Boolean(
      storageKey &&
      state?.key === storageKey,
    );

  const profile = useMemo(
    () =>
      ready && state
        ? state.profile
        : emptyProfile(),

    [ready, state],
  );

  useEffect(() => {
    if (!storageKey) return;

    let active = true;

    void AsyncStorage
      .getItem(storageKey)
      .then(raw => {
        if (!active) return;

        setState({
          key: storageKey,
          profile: parseProfile(raw),
        });
      })
      .catch(() => {
        if (!active) return;

        setState({
          key: storageKey,
          profile: emptyProfile(),
        });
      });

    return () => {
      active = false;
    };
  }, [storageKey]);

  useEffect(() => {
    if (
      !state ||
      !storageKey ||
      state.key !== storageKey
    ) {
      return;
    }

    void AsyncStorage
      .setItem(
        storageKey,
        JSON.stringify(state.profile),
      )
      .catch(() => {
        // Recommendations remain available
        // in memory if local storage fails.
      });
  }, [state, storageKey]);

  const track = useCallback(
    (
      productId: string,
      kind: SignalKind,
    ) => {
      if (!storageKey) return;

      setState(current => {
        if (
          !current ||
          current.key !== storageKey
        ) {
          return current;
        }

        const updated = addSignal(
          current.profile,
          productId,
          kind,
        );

        return updated ===
          current.profile
          ? current
          : {
              key: current.key,
              profile: updated,
            };
      });
    },
    [storageKey],
  );

  /*
   * Observe new wishlist additions and bag
   * additions made while this profile is active.
   *
   * Do not attribute previously restored device
   * shopping data to a different signed-in user.
   */
  useEffect(() => {
    if (
      !useShop.persist.hasHydrated() ||
      !ready ||
      !profile.preferences.enabled
    ) {
      return;
    }

    const unsubscribe =
      useShop.subscribe(
        (next, previous) => {
          const previousWishlist =
            new Set(
              previous.wishlist.map(
                item => item.productId,
              ),
            );

          for (
            const item of next.wishlist
          ) {
            if (
              !previousWishlist.has(
                item.productId,
              )
            ) {
              track(
                item.productId,
                'saves',
              );
            }
          }

          const previousBag =
            new Map(
              previous.bag.map(
                item => [
                  item.variantId,
                  item.quantity,
                ],
              ),
            );

          for (
            const item of next.bag
          ) {
            const oldQuantity =
              previousBag.get(
                item.variantId,
              ) ?? 0;

            if (
              item.quantity >
              oldQuantity
            ) {
              track(
                item.productId,
                'bagAdds',
              );
            }
          }
        },
      );

    return unsubscribe;
  }, [
    ready,
    profile.preferences.enabled,
    track,
  ]);

  const recordView = useCallback(
    (product: Product) => {
      track(product.id, 'views');
    },
    [track],
  );

  const setPreferences =
    useCallback(
      (
        preferences:
          FragrancePreferences,
      ) => {
        if (!storageKey) return;

        setState(current => {
          if (
            !current ||
            current.key !== storageKey
          ) {
            return current;
          }

          return {
            key: storageKey,

            profile: {
              preferences: {
                enabled:
                  preferences.enabled,

                categories:
                  preferences.enabled
                    ? Array.from(
                        new Set(
                          preferences.categories
                            .map(cleanCategory)
                            .filter(Boolean),
                        ),
                      ).slice(0, 12)
                    : [],

                budget:
                  preferences.enabled &&
                  validBudget(
                    preferences.budget,
                  )
                    ? preferences.budget
                    : 'any',
              },

              signals:
                preferences.enabled
                  ? current.profile.signals
                  : [],
            },
          };
        });
      },
      [storageKey],
    );

  const reset = useCallback(() => {
    if (!storageKey) return;

    setState({
      key: storageKey,

      profile: {
        ...emptyProfile(),

        preferences: {
          ...emptyProfile().preferences,

          enabled:
            profile.preferences.enabled,
        },
      },
    });
  }, [
    storageKey,
    profile.preferences.enabled,
  ]);

  return { ready, profile, recordView, setPreferences, reset };
}

const DiscoveryContext = createContext<ReturnType<typeof useDiscoveryProfile> | null>(null);

export function FragranceDiscoveryProvider({
  customerId,
  customerReady,
  children,
}: PropsWithChildren<{ customerId: string | null; customerReady: boolean }>) {
  const discovery = useDiscoveryProfile(customerId, customerReady);
  return createElement(DiscoveryContext.Provider, { value: discovery }, children);
}

export function useFragranceDiscovery(products: readonly Product[]) {
  const discovery = useContext(DiscoveryContext);
  if (!discovery) throw new Error('Fragrance discovery requires its provider.');

  const { profile, ready } = discovery;
  const recommendations = useMemo(() => rankRecommendations(products, profile, 4), [products, profile]);
  const personalized = ready && profile.preferences.enabled && (
    profile.signals.length > 0 ||
    profile.preferences.categories.length > 0 ||
    profile.preferences.budget !== 'any'
  );

  return { ...discovery, preferences: profile.preferences, recommendations, personalized };
}
