import AsyncStorage from '@react-native-async-storage/async-storage';

const ENTRY_KEY = 'golden-rose-customer-entry-v2';
const LEGACY_KEY = 'golden-rose-onboarding-v1';
let seen = false;

export async function restoreCustomerIntroduction() {
  const entries = await AsyncStorage.multiGet([ENTRY_KEY, LEGACY_KEY]);
  const [, entry] = entries[0];
  seen ||= entry === 'complete' || entry === 'introduced' || entries[1][1] === 'complete';
}

export function hasSeenCustomerIntroduction() {
  return seen;
}

export async function finishCustomerIntroduction() {
  seen = true;
  await AsyncStorage.setItem(ENTRY_KEY, 'complete').catch(() => {});
}
