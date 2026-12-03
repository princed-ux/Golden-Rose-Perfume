import type { Href } from 'expo-router';

type Pathname = Exclude<Href, string>['pathname'];

// SDK 58 generates index suffixes in its types, but strips them from URL matching.
export const HOME_PATH = '/' as Pathname;
export const SHOP_PATH = '/shop' as Pathname;
