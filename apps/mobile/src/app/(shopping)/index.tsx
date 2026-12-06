import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useRouter } from 'expo-router';

import {
  ArrowRight,
} from 'lucide-react-native';

import HomeScreen from '../../screens/index';

import { AmaraAvatar } from
  '../../components/amara-avatar';

import {
  typography,
  usePalette,
} from '../../theme/brand';

/* =====================================================
   GOLDEN ROSE — CUSTOMER HOME
   AMARA INTELLIGENCE ENTRY POINT
===================================================== */

export default function HomeRoute() {
  const router = useRouter();

  const palette = usePalette();

  return (
    <View
      style={[
        styles.root,
        {
          backgroundColor: palette.background,
        },
      ]}
    >
      <View style={styles.assistantArea}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Meet Amara, your fragrance assistant"
          onPress={() => router.push('/amara')}
          style={({ pressed }) => [
            styles.assistantCard,
            {
              backgroundColor: palette.surface,

              borderColor: palette.border,

              opacity: pressed ? 0.85 : 1,
            },
          ]}
        >
          <AmaraAvatar size={57} />

          <View style={styles.identity}>
            <Text
              style={[
                styles.eyebrow,
                {
                  color: palette.goldDark,
                },
              ]}
            >
              YOUR PERSONAL CONSULTANT
            </Text>

            <Text
              style={[
                styles.title,
                {
                  color: palette.text,
                },
              ]}
            >
              Meet Amara
            </Text>

            <Text
              style={[
                styles.subtitle,
                {
                  color: palette.secondary,
                },
              ]}
            >
              Find a fragrance that feels like you.
            </Text>
          </View>

          <View
            style={[
              styles.action,
              {
                backgroundColor:
                  palette.goldDark,
              },
            ]}
          >
            <Text
              style={[
                styles.actionText,
                {
                  color: palette.surface,
                },
              ]}
            >
              Ask Amara
            </Text>

            <ArrowRight
              size={15}
              color={palette.surface}
              strokeWidth={1.8}
            />
          </View>
        </Pressable>
      </View>

      {/* Preserve all existing shopping functionality */}

      <View style={styles.content}>
        <HomeScreen />
      </View>
    </View>
  );
}

/* =====================================================
   RESPONSIVE HOME STYLES
===================================================== */

const styles = StyleSheet.create({
  root: {
    flex: 1,
    minHeight: 0,
  },

  assistantArea: {
    width: '100%',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 5,
  },

  assistantCard: {
    width: '100%',
    maxWidth: 1080,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 19,
    paddingHorizontal: 12,
    paddingVertical: 13,
    gap: 11,
  },

  identity: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },

  eyebrow: {
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 0.7,
    lineHeight: 12,
  },

  title: {
    fontFamily: typography.editorial,
    fontSize: 22,
    lineHeight: 27,
    fontWeight: '600',
  },

  subtitle: {
    fontSize: 11,
    lineHeight: 17,
  },

  action: {
    minHeight: 37,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 22,
    gap: 5,
  },

  actionText: {
    fontSize: 11,
    fontWeight: '600',
  },

  content: {
    flex: 1,
    minHeight: 0,
  },
});