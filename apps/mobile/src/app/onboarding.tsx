
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  AccessibilityInfo,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import {
  useFocusEffect,
  useRouter,
} from 'expo-router';

import {
  SafeAreaView,
} from 'react-native-safe-area-context';

import { finishCustomerIntroduction } from '../lib/customer-entry';

import { Image } from 'expo-image';
import collectionPhoto from '../../assets/onboarding/collection.jpg';
import ritualPhoto from '../../assets/onboarding/ritual.jpg';
import sprayPhoto from '../../assets/onboarding/spray.jpg';

import {
  LinearGradient,
} from 'expo-linear-gradient';

import {
  ArrowRight,
  ArrowLeft,
  Pause,
  Play,
} from 'lucide-react-native';

import {
  typography,
} from '../theme/brand';

const DURATION = 3000;

const SLIDES = [
  {
    image: sprayPhoto,

    title: 'Discover your signature scent.',

    description:
      'Fragrances that express who you are.',
  },

  {
    image: ritualPhoto,

    title: 'Make every moment memorable.',

    description:
      'Find a scent for every occasion.',
  },

  {
    image: collectionPhoto,

    title: 'Your fragrance journey starts here.',

    description:
      'Explore, discover and shop with ease.',
  },
] as const;

export default function OnboardingScreen() {
  const router = useRouter();

  const { width, height, fontScale } =
    useWindowDimensions();

  const [step, setStep] =
    useState(0);

  const [paused, setPaused] =
    useState(false);

  const [reduceMotion, setReduceMotion] = useState(true);

  const [focused, setFocused] =
    useState(false);

  const [foreground, setForeground] =
    useState(
      AppState.currentState !== 'background' &&
      AppState.currentState !== 'inactive',
    );

  const [finishing, setFinishing] =
    useState(false);

  const finished = useRef(false);

  const slide = SLIDES[step];

  const compact =
    height < 680 ||
    fontScale > 1.3;

  useFocusEffect(
    useCallback(() => {
      setFocused(true);

      return () => {
        setFocused(false);
      };
    }, []),
  );

  useEffect(() => {
    const subscription =
      AppState.addEventListener(
        'change',
        state => {
          setForeground(state === 'active');
        },
      );

    return () => subscription.remove();
  }, []);

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (active) setReduceMotion(value);
    }).catch(() => {});
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => { active = false; subscription.remove(); };
  }, []);

  const finish = useCallback(
    async () => {
      if (finished.current) return;

      finished.current = true;
      setFinishing(true);

      await finishCustomerIntroduction();
      router.replace('/auth');
    },
    [router],
  );

  const next = useCallback(() => {
    if (finished.current) return;

    if (step >= SLIDES.length - 1) {
      void finish();
      return;
    }

    setStep(value =>
      Math.min(
        value + 1,
        SLIDES.length - 1,
      ),
    );
  }, [step, finish]);

  useEffect(() => {
    if (
      paused ||
      reduceMotion ||
      !focused ||
      !foreground ||
      finishing
    ) {
      return;
    }

    const timer = setTimeout(
      next,
      DURATION,
    );

    return () => clearTimeout(timer);
  }, [
    next,
    paused,
    reduceMotion,
    focused,
    foreground,
    finishing,
  ]);

  return (
    <View style={styles.root}>
      <Image
        alt=""
        source={slide.image}
        style={styles.background}
        contentFit="cover"
        transition={reduceMotion ? 0 : 350}
        accessible={false}
      />

      <LinearGradient
        colors={[
          'rgba(16,13,12,0.40)',
          'rgba(16,13,12,0.03)',
          'rgba(16,13,12,0.60)',
          'rgba(16,13,12,0.96)',
        ]}

        locations={[
          0,
          0.32,
          0.62,
          1,
        ]}

        style={styles.background}
        pointerEvents="none"
      />

      <SafeAreaView
        style={styles.safeArea}
      >
        <View style={styles.header}>
          <View>
            <Text style={styles.brand}>
              GOLDEN ROSE
            </Text>

            <Text style={styles.brandCaption}>
              PERFUME
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            disabled={finishing}
            onPress={() => {
              void finish();
            }}
            style={styles.skip}
          >
            <Text style={styles.skipText}>
              Skip
            </Text>

            <ArrowRight
              size={16}
              color="#FFFFFF"
            />
          </Pressable>
        </View>

        <ScrollView
          style={styles.contentScroll}

          contentContainerStyle={
            styles.scrollContent
          }

          showsVerticalScrollIndicator={false}
        >
          <View
            style={[
              styles.content,

              {
                maxWidth:
                  width >= 768
                    ? 640
                    : 480,
              },
            ]}
          >
            <Text
              style={styles.counter}
            >
              0{step + 1} / 03
            </Text>

            <Text
              accessibilityRole="header"

              style={[
                styles.title,

                compact && {
                  fontSize: 32,
                },
              ]}
            >
              {slide.title}
            </Text>

            <Text style={styles.description}>
              {slide.description}
            </Text>

            <View style={styles.progressRow}>
              {SLIDES.map((_, index) => (
                <Pressable
                  key={index}

                  accessibilityRole="button"

                  accessibilityLabel={
                    `Introduction ${index + 1}`
                  }

                  accessibilityState={{
                    selected: step === index,
                  }}

                  disabled={finishing}

                  onPress={() =>
                    setStep(index)
                  }

                  style={styles.progressTarget}
                >
                  <View
                    style={[
                      styles.progress,

                      index === step &&
                        styles.activeProgress,

                      index < step &&
                        styles.completedProgress,
                    ]}
                  />
                </Pressable>
              ))}

              <Pressable
                accessibilityRole="button"

                disabled={reduceMotion}
                accessibilityLabel={
                  reduceMotion ? 'Automatic slides off because reduced motion is enabled' : paused
                    ? 'Resume introduction'
                    : 'Pause introduction'
                }

                onPress={() =>
                  setPaused(value => !value)
                }

                style={styles.iconButton}
              >
                {paused || reduceMotion ? (
                  <Play
                    size={18}
                    color="#FFFFFF"
                  />
                ) : (
                  <Pause
                    size={18}
                    color="#FFFFFF"
                  />
                )}
              </Pressable>
            </View>

            <View style={styles.actions}>
              {step > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Previous slide"
                  disabled={finishing}
                  onPress={() =>
                    setStep(value =>
                      Math.max(0, value - 1),
                    )
                  }
                  style={styles.backButton}
                >
                  <ArrowLeft
                    size={22}
                    color="#FFFFFF"
                  />
                </Pressable>
              ) : null}

              <Pressable
                accessibilityRole="button"
                disabled={finishing}
                onPress={next}
                style={styles.nextButton}
              >
                <Text style={styles.nextText}>
                  {step === SLIDES.length - 1
                    ? 'Get started'
                    : 'Next'}
                </Text>

                <ArrowRight
                  size={21}
                  color="#30251A"
                />
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#211B18',
  },

  background: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },

  safeArea: {
    flex: 1,
    paddingHorizontal: 24,
  },

  header: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },

  brand: {
    fontSize: 15,
    color: '#F1DEB9',
    fontWeight: '700',
    letterSpacing: 2,
  },

  brandCaption: {
    color: '#FFFFFF',
    fontSize: 9,
    letterSpacing: 4,
    marginTop: 5,
  },

  skip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 44,
    paddingHorizontal: 8,
  },

  skipText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },

  contentScroll: {
    flex: 1,
  },

  scrollContent: {
    flexGrow: 1,
    justifyContent: 'flex-end',
    paddingTop: 70,
    paddingBottom: 24,
  },

  content: {
    width: '100%',
    alignSelf: 'center',
    gap: 20,
  },

  counter: {
    fontSize: 12,
    fontWeight: '600',
    color: '#E5C791',
    letterSpacing: 3,
  },

  title: {
    fontFamily: typography.editorial,
    fontSize: 43,
    color: '#FFFFFF',
    fontWeight: '500',
  },

  description: {
    color: '#F1E8DC',
    fontSize: 16,
    lineHeight: 25,
    maxWidth: 450,
  },

  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },

  progressTarget: {
    flex: 1,
    height: 44,
    justifyContent: 'center',
  },

  progress: {
    height: 4,
    borderRadius: 4,
    backgroundColor: '#FFFFFF35',
  },

  activeProgress: {
    backgroundColor: '#F4D49B',
  },

  completedProgress: {
    backgroundColor: '#FFFFFF85',
  },

  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },

  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },

  backButton: {
    width: 54,
    height: 56,
    borderWidth: 1,
    borderColor: '#FFFFFF65',
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },

  nextButton: {
    flex: 1,
    minHeight: 56,
    borderRadius: 16,
    backgroundColor: '#E8D2A9',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    gap: 14,
  },

  nextText: {
    color: '#30251A',
    fontSize: 16,
    fontWeight: '700',
  },
});
