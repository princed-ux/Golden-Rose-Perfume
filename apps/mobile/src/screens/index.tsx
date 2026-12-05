import { SHOP_PATH } from '../lib/shopping-routes';

import {
  useMemo,
} from 'react';

import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  useLocalSearchParams,
  useRouter,
} from 'expo-router';

import {
  useQuery,
} from '@tanstack/react-query';

import {
  ArrowRight,
  ChevronRight,
  Search,
} from 'lucide-react-native';

import {
  Screen,
  ProductGrid,
  Loading,
  EmptyState,
  Button,
  useUI,
} from '../components/commerce';

import { useCustomerSession } from '../lib/customer-auth';
import AmaraRecommendations from
  '../components/amara-recommendations';

import {
  loadCatalogue,
  PAGE_SIZE,
  type Product,
} from '../lib/catalogue';

import {
  rotateProducts,
  useFragranceDiscovery,
} from '../lib/fragrance-discovery';

import {
  colors,
  usePalette,
  useThemedStyles,
} from '../theme/brand';

/* =====================================================
   GOLDEN ROSE CUSTOMER HOME

   - Live published product catalogue
   - Category navigation
   - Product search
   - Session-stable product rotation
   - Personalized recommendations
   - Optional Amara AI assistance
   - Existing owner-controlled seasonal appearance
===================================================== */

const EMPTY_PRODUCTS: Product[] = [];

// Choose a catalogue sample once per launch, independent of component renders.
const DISCOVERY_SAMPLE_PAGE = 3 + Math.floor(Math.random() * 37);

export default function HomeScreen() {
  const router = useRouter();
  const customer = useCustomerSession();
  const { assistant } = useLocalSearchParams<{ assistant?: string }>();

  const palette = usePalette();

  const ui = useUI();

  const styles =
    useThemedStyles(baseStyles);

  /* =====================================================
     PRIMARY CATALOGUE QUERY

     Preserve the existing catalogue-home query
     key and response shape for the other screens.
  ===================================================== */

  const catalogue = useQuery({
    queryKey: [
      'catalogue-home',
    ],

    queryFn: ({ signal }) =>
      loadCatalogue({
        signal,
      }),

    staleTime: 30000,

    refetchOnMount: true,

    retry: 1,
  });

  const firstPage =
    catalogue.data?.items ??
    EMPTY_PRODUCTS;

  const nextOffset =
    catalogue.data?.nextOffset;

  /* =====================================================
     ADDITIONAL DISCOVERY PRODUCTS

     Retrieve a bounded number of additional pages
     so recommendations are not restricted to
     only the earliest catalogue entries.

     The complete Shop catalogue continues using
     its existing pagination implementation.
  ===================================================== */

  const additionalCatalogue =
    useQuery({
      queryKey: [
        'customer-discovery-pool',
        nextOffset ?? null,
      ],

      enabled:
        typeof nextOffset === 'number' &&
        nextOffset > 0,

      staleTime: 120000,

      retry: 1,

      queryFn: async ({
        signal,
      }) => {
        if (
          typeof nextOffset !== 'number'
        ) {
          return EMPTY_PRODUCTS;
        }

        const adjacent = await loadCatalogue({ offset: nextOffset, signal });
        if (adjacent.nextOffset === undefined) return adjacent.items;

        // A short catalogue may not reach the sample. Fall back to the next
        // sequential page while keeping the number of requests bounded.
        const sample = await loadCatalogue({ offset: DISCOVERY_SAMPLE_PAGE * PAGE_SIZE, signal });
        const extra = sample.items.length ? sample : await loadCatalogue({
          offset: adjacent.nextOffset,
          signal,
        });
        return [...adjacent.items, ...extra.items];
      },
    });

  const availableProducts =
    useMemo(
      () =>
        Array.from(
          new Map(
            [
              ...firstPage,

              ...(
                additionalCatalogue.data ??
                EMPTY_PRODUCTS
              ),
            ].map(product => [
              product.id,
              product,
            ]),
          ).values(),
        ),

      [
        firstPage,
        additionalCatalogue.data,
      ],
    );

  const categories = useMemo(
    () =>
      Array.from(
        new Set(
          catalogue.data?.categories ??
          [],
        ),
      ),

    [catalogue.data?.categories],
  );

  /* =====================================================
     PERSONALIZED FRAGRANCE DISCOVERY
  ===================================================== */

  const discovery = useFragranceDiscovery(availableProducts);

  /*
   * Keep the main Explore section separate
   * from the recommended products where
   * enough distinct products are available.
   */
  const products = useMemo(() => {
    const recommendedIds =
      new Set(
        discovery.recommendations.map(
          item => item.product.id,
        ),
      );

    const remaining =
      availableProducts.filter(
        product =>
          !recommendedIds.has(
            product.id,
          ),
      );

    if (remaining.length > 0) {
      return rotateProducts(
        remaining,
        10,
      );
    }

    return rotateProducts(
      availableProducts,
      10,
    );
  }, [
    availableProducts,
    discovery.recommendations,
  ]);

  /* =====================================================
     NAVIGATION

     Preserve existing product-detail parameters.
     No product card redirects directly to Bag.
  ===================================================== */

  function openShop(
    category = '',
  ) {
    router.navigate({
      pathname: SHOP_PATH,

      params: {
        category,
        product: '',
        name: '',
      },
    });
  }

  function openProduct(
    product: Product,
  ) {
    router.push({
      pathname: '/shop/[product]',
      params: {
        product: product.id,
        name: product.name,
        category: '',
      },
    });
  }

  function openSignIn() {
    router.navigate({
      pathname: '/auth',

      params: {
        mode: 'login',
        returnTo: '/',
      },
    });
  }

  function refreshCatalogue() {
    void catalogue.refetch();

    if (
      typeof nextOffset === 'number' &&
      nextOffset > 0
    ) {
      void additionalCatalogue.refetch();
    }
  }

  const refreshing =
    catalogue.isRefetching ||
    additionalCatalogue.isRefetching;

  /* =====================================================
     HOME INTERFACE

     The fixed customer header and navigation
     remain the responsibility of the shopping
     navigator, not this scrolling screen.
  ===================================================== */

  return (
    <Screen
      refreshing={refreshing}

      onRefresh={
        refreshCatalogue
      }
    >
      {/* Search */}

      <Pressable
        accessibilityRole="button"

        accessibilityLabel={
          'Search perfumes and brands'
        }

        onPress={() =>
          openShop()
        }

        style={({ pressed }) => [
          styles.search,

          pressed && {
            opacity: 0.8,
          },
        ]}
      >
        <Search
          size={22}
          color={palette.secondary}
          strokeWidth={1.7}
        />

        <Text style={styles.searchText}>
          Search perfumes, brands and more
        </Text>

        <ChevronRight
          size={18}
          color={palette.secondary}
        />
      </Pressable>

      {/* Real catalogue categories */}

      {categories.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text
              accessibilityRole="header"

              style={styles.sectionTitle}
            >
              Categories
            </Text>

            <Pressable
              accessibilityRole="button"

              onPress={() =>
                openShop()
              }

              style={styles.smallLink}
            >
              <Text style={styles.viewAllText}>
                Browse all
              </Text>
            </Pressable>
          </View>

          <ScrollView
            horizontal

            showsHorizontalScrollIndicator={
              false
            }

            contentContainerStyle={
              styles.categoryList
            }
          >
            <Pressable
              accessibilityRole="button"

              onPress={() =>
                openShop()
              }

              style={styles.activeCategory}
            >
              <Text
                style={
                  styles.activeCategoryText
                }
              >
                All
              </Text>
            </Pressable>

            {categories.map(category => (
              <Pressable
                key={category}

                accessibilityRole="button"

                onPress={() =>
                  openShop(category)
                }

                style={styles.category}
              >
                <Text style={styles.categoryText}>
                  {category}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}

      {/* Loading and catalogue availability */}

      {catalogue.isPending ? (
        <Loading />
      ) : catalogue.isError &&
        !catalogue.data ? (
        <EmptyState
          title={
            'Unable to load fragrances'
          }

          description={
            'Check your internet connection and try again.'
          }

          action="Try again"

          onPress={
            refreshCatalogue
          }
        />
      ) : availableProducts.length === 0 ? (
        <EmptyState
          title={
            'The collection is being prepared'
          }

          description={
            'Published fragrances will appear here when they become available.'
          }

          action="Refresh collection"

          onPress={
            refreshCatalogue
          }
        />
      ) : (
        <>
          {/* Automatic Amara recommendations.

              No separate AI page and no
              compulsory chat experience.
          */}

          <AmaraRecommendations
            key={customer.user?.id ?? 'guest'}
            initiallyOpen={assistant === 'open'}
            discovery={discovery}

            categories={categories}

            onProduct={openProduct}

            onSignIn={openSignIn}
          />

          <View style={ui.panel}>
            <Text style={ui.sectionTitle}>Fragrance Journal</Text>
            <Text style={ui.muted}>Explore fragrance care, gifting and choosing a scent.</Text>
            <Button secondary onPress={() => router.push('/fragrance-journal')}>Browse the journal</Button>
          </View>

          {/* General fragrance discovery */}

          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <View style={styles.sectionHeading}>
                <Text
                  accessibilityRole="header"

                  style={styles.sectionTitle}
                >
                  Explore fragrances
                </Text>

                <Text style={ui.muted}>
                  Find your signature scent
                </Text>
              </View>

              <Pressable
                accessibilityRole="button"

                onPress={() =>
                  openShop()
                }

                style={styles.viewAll}
              >
                <Text style={styles.viewAllText}>
                  View all
                </Text>

                <ArrowRight
                  size={18}
                  color={palette.goldDark}
                />
              </Pressable>
            </View>

            {products.length > 0 ? (
              <ProductGrid
                products={products}

                onProduct={
                  openProduct
                }
              />
            ) : (
              <EmptyState
                title={
                  'Explore the collection'
                }

                description={
                  'Find more fragrances in the shop.'
                }

                action="Browse shop"

                onPress={() =>
                  openShop()
                }
              />
            )}

            {catalogue.isRefetchError &&
            catalogue.data ? (
              <Text
                accessibilityLiveRegion="polite"

                style={ui.error}
              >
                The collection could not be
                refreshed. Previously loaded
                products are shown.
              </Text>
            ) : null}

            <Button
              secondary

              onPress={() =>
                openShop()
              }
            >
              Browse all fragrances
            </Button>
          </View>

          {/* Minimal footer, not a promotional
              website-style hero or image banner. */}

          <View style={styles.footer}>
            <View style={styles.footerLine} />

            <Text style={styles.footerBrand}>
              Golden Rose Perfume
            </Text>

            <Text style={styles.footerCaption}>
              The beauty of fragrance.
            </Text>
          </View>
        </>
      )}
    </Screen>
  );
}

/* =====================================================
   RESPONSIVE CUSTOMER HOME STYLES
===================================================== */

const baseStyles = StyleSheet.create({
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 54,
    gap: 11,
    paddingHorizontal: 15,
    paddingVertical: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 15,
  },

  searchText: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    lineHeight: 20,
    color: colors.secondary,
  },

  section: {
    width: '100%',
    gap: 14,
    marginTop: 4,
  },

  sectionHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },

  sectionHeading: {
    flex: 1,
    minWidth: 130,
    gap: 5,
  },

  sectionTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.text,
  },

  categoryList: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 3,
  },

  category: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 17,
    paddingVertical: 9,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 24,
  },

  categoryText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.text,
  },

  activeCategory: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 22,
    paddingVertical: 9,
    backgroundColor: colors.espresso,
    borderRadius: 24,
  },

  activeCategoryText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '600',
  },

  smallLink: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 4,
  },

  viewAll: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 4,
    gap: 7,
  },

  viewAllText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.goldDark,
  },

  footer: {
    alignItems: 'center',
    gap: 7,
    paddingTop: 18,
    paddingBottom: 8,
  },

  footerLine: {
    width: 48,
    height: 1,
    backgroundColor: colors.goldLight,
    marginBottom: 6,
  },

  footerBrand: {
    fontSize: 14,
    color: colors.goldDark,
    fontWeight: '600',
    textAlign: 'center',
  },

  footerCaption: {
    fontSize: 11,
    color: colors.secondary,
    textAlign: 'center',
  },
});