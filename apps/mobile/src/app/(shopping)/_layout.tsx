import { HOME_PATH, SHOP_PATH } from '../../lib/shopping-routes';

import {
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import {
  usePathname,
  useRouter,
} from 'expo-router';

import {
  Tabs,
  TabList,
  TabSlot,
  TabTrigger,
} from 'expo-router/ui';

import {
  SafeAreaView,
  SafeAreaInsetsContext,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import {
  House,
  LayoutGrid,
  Heart,
  ShoppingBag,
  Bell,
  UserRound,
} from 'lucide-react-native';

import {
  useCustomerSession,
} from '../../lib/customer-auth';

import { useEngagementFeed } from '../../lib/engagement';
import {
  useShop,
} from '../../components/commerce';

import {
  usePalette,
  useDecorations,
  typography,
} from '../../theme/brand';

const ITEMS = [
  {
    name: 'home',
    href: HOME_PATH,
    label: 'Home',
    icon: House,
  },

  {
    name: 'shop',
    href: SHOP_PATH,
    label: 'Shop',
    icon: LayoutGrid,
  },

  {
    name: 'wishlist',
    href: '/wishlist',
    label: 'Wishlist',
    icon: Heart,
  },

  {
    name: 'bag',
    href: '/bag',
    label: 'Bag',
    icon: ShoppingBag,
  },

  {
    name: 'account',
    href: '/account',
    label: 'Account',
    icon: UserRound,
  },
] as const;

function CustomerHeader() {
  const router = useRouter();

  const palette = usePalette();
  const decoration = useDecorations();

  const customer =
    useCustomerSession();

  const { width, fontScale } =
    useWindowDimensions();

  const compact =
    width < 360 ||
    fontScale > 1.4;

  const feed = useEngagementFeed(customer.user?.id ?? null, 'inbox', customer.ready);
  const unread = feed.data?.pages[0]?.unread ?? 0;

  const count = useShop(state =>
    state.bag.reduce(
      (sum, item) =>
        sum + item.quantity,
      0,
    ),
  );

  const greeting = customer.user
    ? customer.firstName
      ? `Hello, ${customer.firstName}`
      : 'Welcome back'
    : 'Discover your scent';

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}

      style={{
        backgroundColor: palette.surface,
        borderBottomWidth: 1,
        borderBottomColor: palette.border,
      }}
    >
      <View style={styles.header}>
        <View style={styles.identity}>
          <Text
            style={[
              styles.brand,
              {
                color: palette.goldDark,
              },
            ]}
          >
            GOLDEN ROSE
          </Text>

          <Text
            accessibilityRole="header"

            style={[
              styles.greeting,
              {
                color: palette.text,

                fontSize:
                  compact ? 19 : 23,
              },
            ]}
          >
            {greeting}
          </Text>
        </View>

        <View style={styles.headerActions}>
          <Pressable accessibilityRole="button" accessibilityLabel={unread ? 'Notifications, ' + unread + ' unread' : 'Notifications'}
            onPress={() => router.push('/notifications')}
            style={[styles.iconButton, { backgroundColor: palette.cream, borderColor: palette.border }]}>
            <Bell size={20} color={palette.goldDark} />
            {unread > 0 && <View style={[styles.badge, { backgroundColor: palette.espresso }]}>
              <Text style={styles.badgeText}>{unread > 99 ? '99+' : unread}</Text>
            </View>}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open wishlist"

            onPress={() =>
              router.navigate('/wishlist')
            }

            style={[
              styles.iconButton,
              {
                backgroundColor: palette.cream,
                borderColor: palette.border,
              },
            ]}
          >
            <Heart
              size={21}
              strokeWidth={1.7}
              color={palette.text}
            />
          </Pressable>

          <Pressable
            accessibilityRole="button"

            accessibilityLabel={
              `Shopping bag, ${count} items`
            }

            onPress={() =>
              router.navigate('/bag')
            }

            style={[
              styles.iconButton,
              {
                backgroundColor: palette.cream,
                borderColor: palette.border,
              },
            ]}
          >
            <ShoppingBag
              size={21}
              strokeWidth={1.7}
              color={palette.text}
            />

            {count > 0 ? (
              <View
                style={[
                  styles.badge,

                  {
                    backgroundColor:
                      decoration.accent,
                  },
                ]}
              >
                <Text style={styles.badgeText}>
                  {count > 99
                    ? '99+'
                    : count}
                </Text>
              </View>
            ) : null}
          </Pressable>
        </View>
      </View>

      {customer.ready &&
      !customer.user ? (
        <View style={styles.authActions}>
          <Pressable
            accessibilityRole="button"

            onPress={() =>
              router.navigate({
                pathname: '/auth',

                params: {
                  mode: 'login',
                },
              })
            }

            style={styles.authButton}
          >
            <Text
              style={{
                color: palette.goldDark,
                fontSize: 13,
                fontWeight: '600',
              }}
            >
              Sign in
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"

            onPress={() =>
              router.navigate({
                pathname: '/auth',

                params: {
                  mode: 'register',
                },
              })
            }

            style={[
              styles.register,

              {
                backgroundColor:
                  palette.espresso,
              },
            ]}
          >
            <Text
              style={{
                color: palette.white,
                fontSize: 12,
                fontWeight: '600',
              }}
            >
              Create account
            </Text>
          </Pressable>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

export default function ShoppingLayout() {
  const pathname = usePathname().replace(/\/index$/, '') || '/';

  const palette = usePalette();
  const decoration = useDecorations();

  const insets = useSafeAreaInsets();

  const { width } =
    useWindowDimensions();

  const count = useShop(state =>
    state.bag.reduce(
      (sum, line) =>
        sum + line.quantity,
      0,
    ),
  );

  return (
    <Tabs
      style={[
        styles.root,
        {
          backgroundColor:
            palette.background,
        },
      ]}

      activityEnabled
    >
      <CustomerHeader />

      <View style={styles.content}>
        <SafeAreaInsetsContext.Provider
          value={{
            ...insets,

            /*
             * The fixed header and bottom bar
             * already handle these insets.
             */
            top: 0,
            bottom: 0,
          }}
        >
          <TabSlot
            style={styles.content}
          />
        </SafeAreaInsetsContext.Provider>
      </View>

      <TabList
        style={[
          styles.tabBar,

          {
            backgroundColor:
              decoration.tabBackground,

            borderTopColor:
              palette.border,

            paddingBottom:
              Math.max(
                9,
                insets.bottom,
              ),

            paddingLeft:
              Math.max(8, insets.left),

            paddingRight:
              Math.max(8, insets.right),
          },
        ]}
      >
        {ITEMS.map(item => {
          const Icon = item.icon;

          const tabPath = item.href.replace(/\/index$/, '') || '/';
          const selected = pathname === tabPath || (tabPath !== '/' && pathname.startsWith(tabPath + '/'));

          const tint =
            selected
              ? decoration.tabActive
              : decoration.tabInactive;

          return (
            <TabTrigger
              key={item.name}
              name={item.name}
              href={item.href}

              accessibilityRole="tab"
              aria-selected={selected}

              accessibilityLabel={
                item.label
              }

              accessibilityState={{
                selected,
              }}

              style={styles.tab}
            >
              <View
                style={[
                  styles.iconContainer,

                  selected && {
                    backgroundColor:
                      `${decoration.tabActive}20`,
                  },
                ]}
              >
                <Icon
                  size={23}
                  color={tint}

                  strokeWidth={
                    selected
                      ? 2.1
                      : 1.7
                  }
                />

                {item.name === 'bag' &&
                count > 0 ? (
                  <View
                    style={[
                      styles.tabBadge,

                      {
                        backgroundColor:
                          decoration.accent,
                      },
                    ]}
                  >
                    <Text
                      style={styles.badgeText}
                    >
                      {count > 99
                        ? '99+'
                        : count}
                    </Text>
                  </View>
                ) : null}
              </View>

              <Text
                maxFontSizeMultiplier={1.5}

                style={[
                  styles.tabLabel,

                  {
                    color: tint,

                    fontSize:
                      width < 360
                        ? 10
                        : 11,

                    fontWeight:
                      selected
                        ? '700'
                        : '500',
                  },
                ]}
              >
                {item.label}
              </Text>

              <View
                style={[
                  styles.indicator,

                  {
                    backgroundColor:
                      selected
                        ? decoration.tabActive
                        : 'transparent',
                  },
                ]}
              />
            </TabTrigger>
          );
        })}
      </TabList>
    </Tabs>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    minHeight: 0,
  },

  content: {
    flex: 1,
    minHeight: 0,
  },

  header: {
    width: '100%',
    maxWidth: 1080,
    alignSelf: 'center',
    minHeight: 72,
    paddingHorizontal: 18,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },

  identity: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },

  brand: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.7,
  },

  greeting: {
    fontFamily: typography.editorial,
    fontWeight: '700',
  },

  headerActions: {
    flexDirection: 'row',
    flexShrink: 0,
    gap: 5,
  },

  iconButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },

  authActions: {
    width: '100%',
    maxWidth: 1080,
    alignSelf: 'center',
    paddingHorizontal: 18,
    paddingBottom: 9,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 14,
  },

  authButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 4,
  },

  register: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 20,
  },

  badge: {
    position: 'absolute',
    right: -3,
    top: -3,
    minWidth: 19,
    minHeight: 19,
    paddingHorizontal: 4,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },

  badgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '700',
  },

  tabBar: {
    flexDirection: 'row',
    alignItems: 'stretch',
    justifyContent: 'space-around',
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    elevation: 8,
    shadowColor: '#000000',
    shadowOpacity: 0.1,
    shadowRadius: 8,

    shadowOffset: {
      width: 0,
      height: -3,
    },
  },

  tab: {
    flex: 1,
    minWidth: 0,
    minHeight: 63,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 1,
    paddingVertical: 3,
    gap: 5,
  },

  iconContainer: {
    width: 46,
    height: 32,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },

  tabBadge: {
    position: 'absolute',
    top: -3,
    right: 0,
    minWidth: 17,
    minHeight: 17,
    paddingHorizontal: 3,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },

  tabLabel: {
    textAlign: 'center',
  },

  indicator: {
    width: 13,
    height: 2,
    borderRadius: 2,
  },
});
