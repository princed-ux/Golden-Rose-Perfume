import { SHOP_PATH } from '../lib/shopping-routes';

import {
  Pressable,
  Text,
  View,
} from 'react-native';

import { useRouter } from 'expo-router';
import { Trash2 } from 'lucide-react-native';

import {
  Screen,
  Button,
  Loading,
  EmptyState,
  ProductGrid,
  useShop,
  useSavedProducts,
  ui,
} from '../components/commerce';

import type { Product } from '../lib/catalogue';
import { colors } from '../theme/brand';

export default function WishlistScreen() {
  const router = useRouter();

  const wishlist = useShop(
    state => state.wishlist,
  );

  const saved = useSavedProducts(wishlist);

  const products = wishlist
    .map(item =>
      saved.products.get(item.productId),
    )
    .filter(
      (item): item is Product => Boolean(item),
    );

  const missing = wishlist.filter(
    item =>
      !saved.products.get(item.productId),
  );

  function openShop() {
    router.navigate({
      pathname: SHOP_PATH,
      params: {
        product: '',
        name: '',
        category: '',
      },
    });
  }

  function openProduct(product: Product) {
    router.push({
      pathname: '/shop/[product]',
      params: {
        product: product.id,
        name: product.name,
      },
    });
  }

  function remove(productId: string) {
    useShop.setState(state => ({
      wishlist: state.wishlist.filter(
        item => item.productId !== productId,
      ),
    }));
  }

  return (
    <Screen
      title="Your wishlist"
      subtitle={`${wishlist.length} saved fragrances`}
      refreshing={false}
      onRefresh={() => {
        void saved.refresh();
      }}
    >
      {!wishlist.length ? (
        <EmptyState
          title="Keep your favourites close"
          description="Tap the heart on a fragrance to save it to your wishlist."
          action="Explore fragrances"
          onPress={openShop}
        />
      ) : saved.loading ? (
        <Loading />
      ) : (
        <>
          {saved.error ? (
            <View style={ui.panel}>
              <Text style={ui.error}>
                Some saved fragrances could not be
                verified.
              </Text>

              <Button
                secondary
                onPress={() => {
                  void saved.refresh();
                }}
              >
                Retry
              </Button>
            </View>
          ) : null}

          {products.length ? (
            <ProductGrid
              products={products}
              onProduct={openProduct}
            />
          ) : null}

          {missing.map(item => (
            <View
              key={item.productId}
              style={ui.panel}
            >
              <View style={ui.between}>
                <View style={{ flex: 1, gap: 6 }}>
                  <Text style={ui.productName}>
                    {item.name}
                  </Text>

                  <Text style={ui.muted}>
                    {saved.error
                      ? 'Availability could not be confirmed.'
                      : 'Currently unavailable in the public collection.'}
                  </Text>
                </View>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${item.name}`}
                  hitSlop={12}
                  onPress={() =>
                    remove(item.productId)
                  }
                >
                  <Trash2
                    size={22}
                    color={colors.danger}
                  />
                </Pressable>
              </View>
            </View>
          ))}

          <Button secondary onPress={openShop}>
            Continue shopping
          </Button>
        </>
      )}
    </Screen>
  );
}
