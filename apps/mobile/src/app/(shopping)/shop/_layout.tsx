import { usePalette } from '../../../theme/brand';
import { Stack } from 'expo-router';

export const unstable_settings = { initialRouteName: 'index' };

export default function ShopLayout() {
  const palette = usePalette();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: palette.background } }} />;
}
