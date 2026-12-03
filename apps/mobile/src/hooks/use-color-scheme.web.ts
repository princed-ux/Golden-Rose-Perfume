import { useSyncExternalStore } from 'react';
import { useColorScheme as useRNColorScheme } from 'react-native';

const subscribe = () => () => {};
const duringHydration = () => false;
const inBrowser = () => true;

export function useColorScheme() {
  const hasHydrated = useSyncExternalStore(subscribe, inBrowser, duringHydration);
  const colorScheme = useRNColorScheme();
  return hasHydrated ? colorScheme : 'light';
}
