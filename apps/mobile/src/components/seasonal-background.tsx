
import {
  memo,
  useEffect,
  useId,
  useState,
} from 'react';

import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';

import {
  LinearGradient,
} from 'expo-linear-gradient';

import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  Line,
  Path,
  Pattern,
  Rect,
} from 'react-native-svg';

import {
  useAppearance,
  useDarkAppearance,
  useDecorations,
} from '../theme/brand';

/* =====================================================
   ACCESSIBLE MOTION PREFERENCE
===================================================== */

function useMotionAllowed() {
  const [allowed, setAllowed] =
    useState(false);

  useEffect(() => {
    let active = true;

    if (
      Platform.OS === 'web' &&
      typeof window !== 'undefined'
    ) {
      if (
        typeof window.matchMedia !==
        'function'
      ) {
        return;
      }

      const media = window.matchMedia(
        '(prefers-reduced-motion: reduce)',
      );

      const update = () => {
        if (active) {
          setAllowed(!media.matches);
        }
      };

      update();

      media.addEventListener(
        'change',
        update,
      );

      return () => {
        active = false;

        media.removeEventListener(
          'change',
          update,
        );
      };
    }

    if (Platform.OS === 'web') return;

    let preferenceChanged = false;

    const subscription =
      AccessibilityInfo.addEventListener(
        'reduceMotionChanged',
        reduced => {
          preferenceChanged = true;

          if (active) {
            setAllowed(!reduced);
          }
        },
      );

    void AccessibilityInfo
      .isReduceMotionEnabled()
      .then(reduced => {
        if (active && !preferenceChanged) {
          setAllowed(!reduced);
        }
      })
      .catch(() => {
        // Prefer a static background on failure.
      });

    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  return allowed;
}

/* =====================================================
   CHRISTMAS VECTOR ELEMENTS
===================================================== */

function Snowflake({
  x,
  y,
  size,
  color,
  opacity = 1,
}: {
  x: number;
  y: number;
  size: number;
  color: string;
  opacity?: number;
}) {
  return (
    <G
      transform={
        `translate(${x} ${y}) scale(${size / 40})`
      }
      opacity={opacity}
    >
      {[0, 60, 120].map(angle => (
        <G
          key={angle}
          transform={`rotate(${angle})`}
          stroke={color}
          strokeWidth={1.3}
          strokeLinecap="round"
          fill="none"
        >
          <Line
            x1={-17}
            y1={0}
            x2={17}
            y2={0}
          />

          <Path d="M-12 -5 L-7 0 L-12 5" />
          <Path d="M12 -5 L7 0 L12 5" />
        </G>
      ))}
    </G>
  );
}

function Ornament({
  x,
  y,
  radius,
  color,
  gold,
}: {
  x: number;
  y: number;
  radius: number;
  color: string;
  gold: string;
}) {
  return (
    <G>
      <Line
        x1={x}
        y1={0}
        x2={x}
        y2={y - radius - 4}
        stroke={gold}
        strokeWidth={1}
        opacity={0.7}
      />

      <Rect
        x={x - 3}
        y={y - radius - 4}
        width={6}
        height={5}
        rx={1}
        fill={gold}
      />

      <Circle
        cx={x}
        cy={y}
        r={radius}
        fill={color}
        opacity={0.88}
      />

      <Path
        d={
          `M${x - radius * 0.8} ${y - 2}` +
          ` Q${x} ${y + radius * 0.65}` +
          ` ${x + radius * 0.8} ${y - 2}`
        }
        stroke={gold}
        strokeWidth={1.2}
        fill="none"
        opacity={0.75}
      />

      <Ellipse
        cx={x - radius * 0.3}
        cy={y - radius * 0.35}
        rx={radius * 0.18}
        ry={radius * 0.3}
        fill="#FFFFFF"
        opacity={0.2}
      />
    </G>
  );
}

function PineBranch({
  x,
  y,
  rotation = 0,
  color,
  scale = 1,
}: {
  x: number;
  y: number;
  rotation?: number;
  color: string;
  scale?: number;
}) {
  return (
    <G
      transform={
        `translate(${x} ${y}) ` +
        `rotate(${rotation}) scale(${scale})`
      }
      fill="none"
      stroke={color}
      strokeLinecap="round"
    >
      <Path
        d="M0 0 Q36 10 92 59"
        strokeWidth={2}
      />

      {Array.from(
        { length: 11 },
        (_, index) => {
          const px = index * 7.7;

          const py =
            index * 2.4 +
            index * index * 0.3;

          return (
            <G
              key={index}
              strokeWidth={1.6}
            >
              <Path
                d={`M${px} ${py} l-6 -20`}
              />

              <Path
                d={`M${px} ${py} l22 -9`}
              />
            </G>
          );
        },
      )}
    </G>
  );
}

/* =====================================================
   EASTER VECTOR ELEMENTS
===================================================== */

function Flower({
  x,
  y,
  color,
  center,
  scale = 1,
}: {
  x: number;
  y: number;
  color: string;
  center: string;
  scale?: number;
}) {
  return (
    <G
      transform={
        `translate(${x} ${y}) scale(${scale})`
      }
    >
      {[0, 72, 144, 216, 288].map(angle => (
        <Ellipse
          key={angle}
          cx={0}
          cy={-8}
          rx={5}
          ry={8}
          fill={color}
          transform={`rotate(${angle})`}
        />
      ))}

      <Circle
        cx={0}
        cy={0}
        r={4.5}
        fill={center}
      />
    </G>
  );
}

/* =====================================================
   CHRISTMAS BACKGROUND PATTERN
===================================================== */

function ChristmasPattern({
  patternId,
}: {
  patternId: string;
}) {
  const theme = useDecorations();

  return (
    <Svg
      width="100%"
      height="100%"
      style={styles.absoluteFill}
    >
      <Defs>
        <Pattern
          id={patternId}
          width={126}
          height={126}
          patternUnits="userSpaceOnUse"
        >
          <Snowflake
            x={24}
            y={27}
            size={29}
            color={theme.foliage}
            opacity={0.09}
          />

          <Snowflake
            x={92}
            y={85}
            size={38}
            color={theme.secondary}
            opacity={0.17}
          />

          <Circle
            cx={94}
            cy={21}
            r={2}
            fill={theme.accent}
            opacity={0.13}
          />

          <Circle
            cx={41}
            cy={105}
            r={2.5}
            fill={theme.secondary}
            opacity={0.19}
          />
        </Pattern>
      </Defs>

      <Rect
        width="100%"
        height="100%"
        fill={`url(#${patternId})`}
      />
    </Svg>
  );
}

/* =====================================================
   CHRISTMAS CORNER DECORATIONS
===================================================== */

function ChristmasCorners({
  compact,
}: {
  compact: boolean;
}) {
  const theme = useDecorations();

  return (
    <>
      {['left', 'right'].map(side => {
        const mirrored = side === 'right';

        return (
          <View
            key={side}

            style={[
              mirrored
                ? styles.topRight
                : styles.topLeft,

              compact &&
                styles.compactCorner,
            ]}
          >
            <Svg
              width="100%"
              height="100%"
              viewBox="0 0 160 140"
            >
              <G
                transform={
                  mirrored
                    ? 'translate(160 0) scale(-1 1)'
                    : 'translate(0 0)'
                }
              >
                <G opacity={0.38}>
                  <PineBranch
                    x={-12}
                    y={-5}
                    color={theme.foliage}
                    scale={1.25}
                  />

                  <PineBranch
                    x={-10}
                    y={16}
                    rotation={18}
                    color={theme.foliage}
                    scale={0.9}
                  />
                </G>

                <Ornament
                  x={20}
                  y={76}
                  radius={11}
                  color={
                    mirrored
                      ? theme.secondary
                      : theme.accent
                  }
                  gold={theme.secondary}
                />

                <Ornament
                  x={53}
                  y={47}
                  radius={8}
                  color={
                    mirrored
                      ? theme.accent
                      : theme.secondary
                  }
                  gold={theme.secondary}
                />
              </G>
            </Svg>
          </View>
        );
      })}

      <View style={styles.bottomLeft}>
        <Svg
          width="100%"
          height="100%"
          viewBox="0 0 160 140"
        >
          <G opacity={0.3}>
            <PineBranch
              x={0}
              y={140}
              rotation={-87}
              color={theme.foliage}
              scale={1.4}
            />

            <PineBranch
              x={0}
              y={140}
              rotation={-50}
              color={theme.foliage}
              scale={1.15}
            />
          </G>

          <Circle
            cx={16}
            cy={103}
            r={5}
            fill={theme.accent}
            opacity={0.55}
          />

          <Circle
            cx={27}
            cy={111}
            r={4}
            fill={theme.accent}
            opacity={0.45}
          />
        </Svg>
      </View>
    </>
  );
}

/* =====================================================
   EASTER BACKGROUND PATTERN
===================================================== */

function EasterPattern({
  patternId,
}: {
  patternId: string;
}) {
  const theme = useDecorations();

  return (
    <Svg
      width="100%"
      height="100%"
      style={styles.absoluteFill}
    >
      <Defs>
        <Pattern
          id={patternId}
          width={145}
          height={145}
          patternUnits="userSpaceOnUse"
        >
          <G opacity={0.13}>
            <Flower
              x={25}
              y={30}
              color={theme.accent}
              center="#C39A62"
              scale={0.8}
            />

            <Flower
              x={105}
              y={102}
              color={theme.secondary}
              center="#C39A62"
              scale={0.9}
            />

            <Path
              d="M68 50 Q91 39 86 64 Q75 71 68 50Z"
              fill={theme.foliage}
            />
          </G>

          <Circle
            cx={35}
            cy={115}
            r={2.5}
            fill={theme.accent}
            opacity={0.15}
          />
        </Pattern>
      </Defs>

      <Rect
        width="100%"
        height="100%"
        fill={`url(#${patternId})`}
      />
    </Svg>
  );
}

/* =====================================================
   EASTER CORNER DECORATIONS
===================================================== */

function EasterCorners({
  compact,
}: {
  compact: boolean;
}) {
  const theme = useDecorations();

  return (
    <>
      <View
        style={[
          styles.topRight,
          compact && styles.compactCorner,
        ]}
      >
        <Svg
          width="100%"
          height="100%"
          viewBox="0 0 160 140"
        >
          <G opacity={0.65}>
            <Path
              d="M160 0 Q130 54 101 102"
              fill="none"
              stroke={theme.foliage}
              strokeWidth={1.6}
            />

            <Path
              d="M145 25 Q110 10 124 42 Q140 48 145 25Z"
              fill={theme.foliage}
            />

            <Path
              d="M124 60 Q150 40 147 75 Q135 88 124 60Z"
              fill={theme.foliage}
            />

            <Flower
              x={132}
              y={23}
              color={theme.accent}
              center="#C6A467"
              scale={1.1}
            />

            <Flower
              x={103}
              y={70}
              color={theme.secondary}
              center="#C6A467"
              scale={0.9}
            />
          </G>
        </Svg>
      </View>

      <View style={styles.bottomLeft}>
        <Svg
          width="100%"
          height="100%"
          viewBox="0 0 160 140"
        >
          <G opacity={0.55}>
            <Ellipse
              cx={24}
              cy={108}
              rx={14}
              ry={22}
              fill={theme.accent}
              transform="rotate(-20 24 108)"
            />

            <Ellipse
              cx={53}
              cy={116}
              rx={14}
              ry={22}
              fill={theme.secondary}
              transform="rotate(17 53 116)"
            />

            <Path
              d="M0 137 Q32 112 88 140"
              stroke={theme.foliage}
              strokeWidth={5}
              fill="none"
            />

            <Flower
              x={13}
              y={80}
              color={theme.secondary}
              center="#C39A62"
              scale={0.8}
            />
          </G>
        </Svg>
      </View>
    </>
  );
}

/* =====================================================
   SEASONAL BACKGROUND WITH GENTLE MOTION
===================================================== */

export const SeasonalBackground = memo(
  function SeasonalBackground() {
    const season = useAppearance(
      state => state.theme,
    );

    const theme = useDecorations();
    const isDark = useDarkAppearance();

    const { width } =
      useWindowDimensions();

    const motionAllowed =
      useMotionAllowed();

    const [progress] = useState(() => new Animated.Value(1));

    const rawId = useId();

    const patternId =
      `gr-season-${rawId.replace(
        /[^a-zA-Z0-9_-]/g,
        '',
      )}`;

    useEffect(() => {
      progress.stopAnimation();

      if (
        season === 'classic' ||
        !motionAllowed
      ) {
        progress.setValue(1);
        return;
      }

      progress.setValue(0);

      const animation = Animated.timing(
        progress,

        {
          toValue: 1,
          duration: 1100,

          easing: Easing.out(
            Easing.cubic,
          ),

          useNativeDriver:
            Platform.OS !== 'web',

          isInteraction: false,
        },
      );

      animation.start();

      return () => animation.stop();
    }, [
      season,
      motionAllowed,
      progress,
    ]);

    if (season === 'classic') {
      return null;
    }

    const compact = width < 420;

    return (
      <View
        pointerEvents="none"
        accessible={false}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"

        style={styles.background}
      >
        <LinearGradient
          colors={theme.gradient}
          locations={[0, 0.52, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.absoluteFill}
        />

        {season === 'christmas' ? (
          <ChristmasPattern
            patternId={patternId}
          />
        ) : (
          <EasterPattern
            patternId={patternId}
          />
        )}

        <Animated.View
          style={[
            styles.absoluteFill,

            {
              opacity: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [0.12, isDark ? 0.38 : 0.64],
              }),

              transform: [
                {
                  translateY:
                    progress.interpolate({
                      inputRange: [0, 1],
                      outputRange: [-8, 0],
                    }),
                },
              ],
            },
          ]}
        >
          {season === 'christmas' ? (
            <ChristmasCorners
              compact={compact}
            />
          ) : (
            <EasterCorners
              compact={compact}
            />
          )}
        </Animated.View>

        {/* Softens the upper background
            without blurring text or icons. */}

        <LinearGradient
          colors={isDark
            ? ['rgba(12,10,14,0.36)', 'rgba(12,10,14,0.14)', 'rgba(12,10,14,0)']
            : ['rgba(255,252,247,0.42)', 'rgba(255,252,247,0.16)', 'rgba(255,252,247,0)']}
          locations={[0, 0.48, 1]}
          style={styles.headerSoftening}
        />
      </View>
    );
  },
);

/* =====================================================
   RESPONSIVE CROSS-PLATFORM POSITIONING
===================================================== */

const styles = StyleSheet.create({
  absoluteFill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },

  background: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    overflow: 'hidden',
  },

  headerSoftening: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 145,
  },

  topLeft: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 165,
    height: 140,
  },

  topRight: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 165,
    height: 140,
  },

  compactCorner: {
    width: 88,
    height: 95,
  },

  bottomLeft: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    width: 150,
    height: 140,
  },
});
