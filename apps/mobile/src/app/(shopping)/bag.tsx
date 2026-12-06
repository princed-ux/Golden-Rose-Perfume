import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useRouter } from 'expo-router';

import {
  Sparkles,
  ArrowRight,
} from 'lucide-react-native';

import HomeScreen from '../../screens/index';

import {
  usePalette,
} from '../../theme/brand';

/* =====================================================
   GOLDEN ROSE — CUSTOMER HOME
   Dedicated entry point for Amara Intelligence
===================================================== */

export default function HomeRoute() {
  const router = useRouter();
  const palette = usePalette();

  return (
    <View style={styles.root}>

      <View
        style={[
          styles.assistantArea,
          {
            backgroundColor: palette.background,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open Amara fragrance assistant"

          onPress={() => router.push('/amara')}

          style={({ pressed }) => [
            styles.assistant,
            {
              backgroundColor: palette.surface,
              borderColor: palette.border,
              opacity: pressed ? 0.85 : 1,
            },
          ]}
        >
          <View
            style={[
              styles.icon,
              {
                backgroundColor: palette.cream,
              },
            ]}
          >
            <Sparkles
              size={24}
              color={palette.goldDark}
              strokeWidth={1.8}
            />
          </View>

          <View style={styles.description}>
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
              Your personal fragrance assistant
            </Text>
          </View>

          <View
            style={[
              styles.action,
              {
                backgroundColor: palette.goldDark,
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
              strokeWidth={2}
            />
          </View>
        </Pressable>
      </View>

      <View style={styles.content}>
        <HomeScreen />
      </View>

    </View>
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

  assistantArea: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    width: '100%',
  },

  assistant: {
    width: '100%',
    maxWidth: 1080,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    gap: 10,
    borderWidth: 1,
    borderRadius: 18,
  },

  icon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },

  description: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },

  title: {
    fontSize: 16,
    fontWeight: '700',
  },

  subtitle: {
    fontSize: 11,
    lineHeight: 16,
  },

  action: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 11,
    paddingVertical: 11,
    borderRadius: 22,
    gap: 5,
  },

  actionText: {
    fontSize: 11,
    fontWeight: '700',
  },
});