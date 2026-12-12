import {
  useCallback,
  useState,
} from 'react';

import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  useFocusEffect,
} from 'expo-router';

import {
  Banknote,
  MessagesSquare,
} from 'lucide-react-native';

import {
  CustomerOrderPortal as CustomerOrderPortalCore,
} from './customer-order-portal-core';

import {
  MobileOrderConversation,
} from './order-conversation';

import {
  colors,
  usePalette,
  useThemedStyles,
} from '../theme/brand';

/* =====================================================
   GOLDEN ROSE — MOBILE ORDER WORKSPACE

   Original order portal:
   - Approved products
   - Product quantity changes
   - Final invoices
   - Official payment instructions
   - Verified payments
   - Receipt references
   - Delivery confirmation
   - Order tracking
   - Customer support

   Additional conversation workspace:
   - Persistent customer messages
   - Automatic order assistance
   - Private payment evidence
   - Receipt attachments
   - Owner replies
===================================================== */

type Props = {
  viewer: string;
  reference: string;
};

type PortalView =
  | 'messages'
  | 'details';

export function CustomerOrderPortal(
  props: Props,
) {
  return (
    <OrderWorkspace
      key={`${props.viewer}:${props.reference}`}
      {...props}
    />
  );
}

function OrderWorkspace({
  viewer,
  reference,
}: Props) {
  const palette =
    usePalette();

  const styles =
    useThemedStyles(baseStyles);

  const [view, setView] =
    useState<PortalView>('messages');

  const [focused, setFocused] =
    useState(false);

  /*
   * Stop message polling when the customer
   * navigates away from this screen.
   */

  useFocusEffect(
    useCallback(() => {
      setFocused(true);

      return () => {
        setFocused(false);
      };
    }, []),
  );

  function openDetails() {
    setView('details');
  }

  function openMessages() {
    setView('messages');
  }

  return (
    <View style={styles.container}>

      <View style={styles.navigation}>

        <Pressable
          accessibilityRole="tab"

          accessibilityLabel="Customer messages"

          accessibilityState={{
            selected:
              view === 'messages',
          }}

          onPress={openMessages}

          style={({ pressed }) => [
            styles.tab,

            view === 'messages' &&
              styles.activeTab,

            pressed && styles.pressed,
          ]}
        >

          <MessagesSquare
            size={23}

            color={
              view === 'messages'
                ? palette.white
                : palette.goldDark
            }
          />

          <Text
            style={[
              styles.tabLabel,

              view === 'messages' &&
                styles.activeLabel,
            ]}
          >
            Messages
          </Text>

        </Pressable>

        <Pressable
          accessibilityRole="tab"

          accessibilityLabel="Order details and payment"

          accessibilityState={{
            selected:
              view === 'details',
          }}

          onPress={openDetails}

          style={({ pressed }) => [
            styles.tab,

            view === 'details' &&
              styles.activeTab,

            pressed && styles.pressed,
          ]}
        >

          <Banknote
            size={23}

            color={
              view === 'details'
                ? palette.white
                : palette.goldDark
            }
          />

          <Text
            style={[
              styles.tabLabel,

              view === 'details' &&
                styles.activeLabel,
            ]}
          >
            Order details
          </Text>

        </Pressable>

      </View>

      {/*
       * Keep the conversation component mounted.
       * Unsent messages and pending submission
       * identifiers survive switching between tabs.
       */}

      <MobileOrderConversation
        viewer={viewer}

        reference={reference}

        enabled={
          focused &&
          view === 'messages'
        }

        onOrderDetails={openDetails}
      />

      {/*
       * Retain the full original order portal.
       * Its existing authentication, delivery,
       * payment and tracking logic remains intact.
       */}

      {view === 'details' && focused && (
        <CustomerOrderPortalCore
          key={`${viewer}:${reference}:details`}

          viewer={viewer}

          reference={reference}
        />
      )}

    </View>
  );
}

/* =====================================================
   RESPONSIVE AND SEASONAL APPEARANCE
===================================================== */

const baseStyles = StyleSheet.create({
  container: {
    width: '100%',
    minWidth: 0,
    gap: 16,
  },

  navigation: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
    padding: 7,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: 16,
  },

  tab: {
    flex: 1,
    minWidth: 0,
    minHeight: 65,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: colors.cream,
  },

  activeTab: {
    backgroundColor: colors.goldDark,
  },

  pressed: {
    opacity: 0.75,
  },

  tabLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
    textAlign: 'center',
  },

  activeLabel: {
    color: colors.white,
  },
});