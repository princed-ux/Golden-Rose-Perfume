import {
  StyleSheet,
  View,
} from 'react-native';

import { Image } from 'expo-image';

import { usePalette } from '../theme/brand';

const AMARA_PORTRAIT = require(
  '../../assets/images/amara-avatar.png'
);

type AmaraAvatarProps = {
  size?: number;
};

export function AmaraAvatar({
  size = 48,
}: AmaraAvatarProps) {
  const palette = usePalette();

  return (
    <View
      style={[
        styles.container,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: palette.cream,
        },
      ]}
    >
      <Image
        source={AMARA_PORTRAIT}
        contentFit="contain"
        accessibilityLabel="Amara fragrance assistant"
        cachePolicy="memory-disk"
        transition={0}
        style={styles.image}
      />
    </View>
  );
}

export default AmaraAvatar;

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },

  image: {
    width: '100%',
    height: '100%',
  },
});