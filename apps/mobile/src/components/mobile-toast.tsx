
import {
  useEffect,
  useRef,
  useSyncExternalStore,
} from 'react';

import {
  AccessibilityInfo,
  Animated,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import {
  CheckCircle2,
  AlertCircle,
  Info,
  X,
} from 'lucide-react-native';

import {
  useDarkAppearance,
  usePalette,
} from '../theme/brand';

export type MobileToastKind =
  | 'success'
  | 'error'
  | 'info';

export interface MobileToastInput {
  kind: MobileToastKind;
  message: string;
  title?: string;
  duration?: number;
}

interface MobileToastNotice {
  id: number;
  kind: MobileToastKind;
  title: string;
  message: string;
  duration: number;
}

const defaultTitles: Record<MobileToastKind, string> = {
  success: 'Successful',
  error: 'Action unsuccessful',
  info: 'Golden Rose',
};

/*
 * Shared transient notification state.
 *
 * Notifications are deliberately not persisted
 * to device storage.
 */

let sequence = 0;

let current: MobileToastNotice | null = null;

const listeners = new Set<() => void>();

function publish(
  notice: MobileToastNotice | null,
) {
  current = notice;

  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot() {
  return current;
}

function getServerSnapshot() {
  return null;
}

/* =====================================================
   PUBLIC NOTIFICATION API
===================================================== */

export function showMobileToast(
  input: MobileToastInput,
): number | null {
  const message = input.message.trim();

  if (!message) {
    return null;
  }

  const duration =
    typeof input.duration === 'number' &&
    Number.isFinite(input.duration)

      ? Math.min(
          12000,
          Math.max(2000, input.duration),
        )

      : input.kind === 'error'
        ? 6500
        : 4500;

  const id = ++sequence;

  publish({
    id,
    kind: input.kind,

    title:
      input.title?.trim().slice(0, 100) ||
      defaultTitles[input.kind],

    message: message.slice(0, 500),

    duration,
  });

  return id;
}

export function dismissMobileToast(
  id?: number | null,
) {
  if (!current) {
    return;
  }

  if (
    typeof id === 'number' &&
    current.id !== id
  ) {
    return;
  }

  publish(null);
}

/* =====================================================
   ANIMATED GLOBAL TOAST HOST
===================================================== */

export function MobileToastHost() {
  const notice = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  const palette = usePalette();
  const dark = useDarkAppearance();
  const insets = useSafeAreaInsets();

  const opacity = useRef(
    new Animated.Value(0),
  ).current;

  const translateY = useRef(
    new Animated.Value(-18),
  ).current;

  useEffect(() => {
    if (!notice) {
      return;
    }

    let active = true;

    opacity.stopAnimation();
    translateY.stopAnimation();

    opacity.setValue(0);
    translateY.setValue(-18);

    const animation = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 180,
        useNativeDriver: Platform.OS !== 'web',
      }),

      Animated.timing(translateY, {
        toValue: 0,
        duration: 220,
        useNativeDriver: Platform.OS !== 'web',
      }),
    ]);

    animation.start();

    if (Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibility(
        `${notice.title}. ${notice.message}`,
      );
    }

    const timer = setTimeout(() => {
      if (!active) return;

      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 0,
          duration: 180,
          useNativeDriver: Platform.OS !== 'web',
        }),

        Animated.timing(translateY, {
          toValue: -12,
          duration: 180,
          useNativeDriver: Platform.OS !== 'web',
        }),
      ]).start(({ finished }) => {
        if (active && finished) {
          dismissMobileToast(notice.id);
        }
      });
    }, notice.duration);

    return () => {
      active = false;
      clearTimeout(timer);
      animation.stop();
      opacity.stopAnimation();
      translateY.stopAnimation();
    };
  }, [notice, opacity, translateY]);

  if (!notice) {
    return null;
  }

  const success = notice.kind === 'success';
  const failed = notice.kind === 'error';

  const Icon =
    success
      ? CheckCircle2
      : failed
        ? AlertCircle
        : Info;

  const accent =
    success
      ? palette.success
      : failed
        ? palette.danger
        : palette.goldDark;

  const background =
    success

      ? dark
        ? '#20372A'
        : '#EFF7EF'

      : failed
        ? palette.errorBackground
        : palette.surface;

  return (
    <View
      pointerEvents="box-none"

      style={[
        styles.overlay,
        {
          top: insets.top + 12,
          left: Math.max(12, insets.left),
          right: Math.max(12, insets.right),
        },
      ]}
    >
      <Animated.View
        accessibilityRole="alert"

        accessibilityLiveRegion={
          failed ? 'assertive' : 'polite'
        }

        style={[
          styles.toast,
          {
            opacity,
            transform: [{ translateY }],
            backgroundColor: background,
            borderColor: accent,
          },
        ]}
      >
        <View
          style={[
            styles.icon,
            {
              backgroundColor: palette.surface,
              borderColor: accent,
            },
          ]}
        >
          <Icon
            size={25}
            color={accent}
            strokeWidth={1.9}
          />
        </View>

        <View style={styles.content}>
          <Text
            style={[
              styles.title,
              { color: accent },
            ]}
          >
            {notice.title}
          </Text>

          <Text
            style={[
              styles.message,
              { color: palette.text },
            ]}
          >
            {notice.message}
          </Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss notification"

          onPress={() =>
            dismissMobileToast(notice.id)
          }

          hitSlop={8}

          style={styles.close}
        >
          <X
            size={19}
            color={accent}
          />
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    zIndex: 1000,
    elevation: 1000,
    alignItems: 'center',
  },

  toast: {
    width: '100%',
    maxWidth: 480,

    flexDirection: 'row',
    alignItems: 'flex-start',

    gap: 12,

    paddingHorizontal: 14,
    paddingVertical: 14,

    borderRadius: 16,
    borderWidth: 1,
    borderLeftWidth: 4,

    shadowColor: '#000000',
    shadowOpacity: 0.13,
    shadowRadius: 14,

    shadowOffset: {
      width: 0,
      height: 6,
    },

    elevation: 10,
  },

  icon: {
    width: 42,
    height: 42,

    borderRadius: 12,
    borderWidth: 1,

    alignItems: 'center',
    justifyContent: 'center',
  },

  content: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },

  title: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
  },

  message: {
    fontSize: 13,
    lineHeight: 20,
  },

  close: {
    minWidth: 32,
    minHeight: 32,

    alignItems: 'center',
    justifyContent: 'center',
  },
});
