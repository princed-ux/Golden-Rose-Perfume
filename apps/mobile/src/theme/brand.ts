
import { useEffect, useMemo } from 'react';
import { AppState, Platform, useColorScheme } from 'react-native';
import { useQuery } from '@tanstack/react-query';

import AsyncStorage from
  '@react-native-async-storage/async-storage';

import { create } from 'zustand';
import {
  persist,
  createJSONStorage,
} from 'zustand/middleware';

export const colors = {
  background: '#FAF8F4',
  surface: '#FFFFFF',
  cream: '#F3ECE1',
  champagne: '#E8D8BE',
  gold: '#A78248',
  goldDark: '#80602E',
  goldLight: '#CBB17E',
  black: '#191613',
  espresso: '#2D251E',
  text: '#29231E',
  secondary: '#766C60',
  muted: '#786C5F',
  border: '#E5DDD1',
  success: '#397452',
  danger: '#B54141',
  errorBackground: '#FFF1F0',
  white: '#FFFFFF',
} as const;

export type Palette = {
  [Key in keyof typeof colors]: string;
};

export type Season =
  | 'classic'
  | 'christmas'
  | 'easter';

export const palettes: Record<Season, Palette> = {
  classic: {
    ...colors,
  },

  christmas: {
    background: '#F2EBDD',
    surface: '#FFFCF6',
    cream: '#E2EBDC',
    champagne: '#F0DDB6',
    gold: '#AF8846',
    goldDark: '#23563E',
    goldLight: '#C6A15E',
    black: '#142B21',
    espresso: '#153F32',
    text: '#20362A',
    secondary: '#526457',
    muted: '#68776D',
    border: '#CBD8C6',
    success: '#276343',
    danger: '#A1263D',
    errorBackground: '#FCECEF',
    white: '#FFFFFF',
  },

  easter: {
    background: '#EEE7F6',
    surface: '#FFFCFF',
    cream: '#E3D8F1',
    champagne: '#ECDFF5',
    gold: '#9275B4',
    goldDark: '#62497F',
    goldLight: '#BCA5D6',
    black: '#2D223D',
    espresso: '#584477',
    text: '#342A40',
    secondary: '#665973',
    muted: '#746981',
    border: '#D9CCE9',
    success: '#397452',
    danger: '#A13F5C',
    errorBackground: '#FCEEF4',
    white: '#FFFFFF',
  },
};

const darkBase: Palette = {
  background: '#15110E',
  surface: '#211A16',
  cream: '#302620',
  champagne: '#4A392D',
  gold: '#D5B681',
  goldDark: '#E4C99B',
  goldLight: '#EBD6B3',
  black: '#100D0A',
  espresso: '#614826',
  text: '#F7EEE5',
  secondary: '#D4C3B3',
  muted: '#BBA898',
  border: '#624E40',
  success: '#A6D7B6',
  danger: '#FFB4B4',
  errorBackground: '#462629',
  white: '#FFFFFF',
};

const darkPalettes: Record<Season, Palette> = {
  classic: darkBase,
  christmas: {
    ...darkBase,
    background: '#101A15',
    surface: '#18251E',
    cream: '#24372B',
    champagne: '#424535',
    gold: '#DFBE7D',
    goldDark: '#F0D395',
    goldLight: '#F5E0B2',
    espresso: '#295441',
    text: '#F2F2E7',
    secondary: '#CBD8CC',
    muted: '#AABCAE',
    border: '#536B59',
    errorBackground: '#44252D',
  },
  easter: {
    ...darkBase,
    background: '#191421',
    surface: '#251D31',
    cream: '#362944',
    champagne: '#493657',
    gold: '#D3AFE8',
    goldDark: '#E5C9F4',
    goldLight: '#F2DCFC',
    espresso: '#61487C',
    text: '#F7EEF8',
    secondary: '#D8C7E0',
    muted: '#BFA8CA',
    border: '#675474',
    errorBackground: '#452738',
  },
};

/*
 * Decorative colors are separate from functional
 * colors such as success, error and WhatsApp.
 */
export const decorations = {
  classic: {
    gradient: [
      '#FAF8F4',
      '#FAF8F4',
      '#FAF8F4',
    ] as const,
    accent: '#A78248',
    secondary: '#CBB17E',
    foliage: '#80602E',
    tabBackground: '#FFFFFF',
    tabActive: '#80602E',
    tabInactive: '#766C60',
  },

  christmas: {
    gradient: [
      '#DDE9D9',
      '#F6EDDF',
      '#EED9DD',
    ] as const,
    accent: '#A1263D',
    secondary: '#C4A05A',
    foliage: '#21583E',
    tabBackground: '#153F32',
    tabActive: '#F4D797',
    tabInactive: '#DFE9E1',
  },

  easter: {
    gradient: [
      '#E1D5F1',
      '#FBF2E8',
      '#DCECDD',
    ] as const,
    accent: '#9275B4',
    secondary: '#D9A2B8',
    foliage: '#799D83',
    tabBackground: '#584477',
    tabActive: '#FFF0C7',
    tabInactive: '#EDE5F6',
  },
};

type Decorations = {
  gradient: readonly [string, string, string];
  accent: string;
  secondary: string;
  foliage: string;
  tabBackground: string;
  tabActive: string;
  tabInactive: string;
};

const darkDecorations: Record<Season, Decorations> = {
  classic: {
    gradient: ['#15110E', '#15110E', '#15110E'],
    accent: '#84663D',
    secondary: '#A38356',
    foliage: '#715936',
    tabBackground: '#211A16',
    tabActive: '#E4C99B',
    tabInactive: '#D4C3B3',
  },
  christmas: {
    gradient: ['#182820', '#191E17', '#281B1C'],
    accent: '#B45365',
    secondary: '#A68856',
    foliage: '#56775F',
    tabBackground: '#18251E',
    tabActive: '#F0D395',
    tabInactive: '#CBD8CC',
  },
  easter: {
    gradient: ['#271D35', '#211A29', '#19251F'],
    accent: '#9A73BB',
    secondary: '#AD7999',
    foliage: '#648371',
    tabBackground: '#251D31',
    tabActive: '#E5C9F4',
    tabInactive: '#D8C7E0',
  },
};

/*
 * Kept for compatibility with older components.
 * Do not expose seasonal labels to customers.
 */
export const seasonDetails = {
  classic: {
    label: '',
    headline: 'Explore fragrances',
    subtitle: 'Find your signature scent',
    accent: '#80602E',
    message: '',
  },

  christmas: {
    label: '',
    headline: 'Explore fragrances',
    subtitle: 'Find your signature scent',
    accent: '#A1263D',
    message: '',
  },

  easter: {
    label: '',
    headline: 'Explore fragrances',
    subtitle: 'Find your signature scent',
    accent: '#9275B4',
    message: '',
  },
} as const;

export function isSeason(
  value: unknown,
): value is Season {
  return (
    value === 'classic' ||
    value === 'christmas' ||
    value === 'easter'
  );
}

export const displayModes = ['light', 'dark', 'system'] as const;
export type DisplayMode = typeof displayModes[number];

function isDisplayMode(value: unknown): value is DisplayMode {
  return value === 'light' || value === 'dark' || value === 'system';
}

export const APPEARANCE_QUERY_KEY = ['customer-app-appearance'] as const;

export function readAppearanceRow(value: unknown) {
  if (!value || typeof value !== 'object' || !('theme' in value) || !isSeason(value.theme) ||
      !('updated_at' in value) || typeof value.updated_at !== 'string') return null;
  const updatedAt = Date.parse(value.updated_at);
  return Number.isFinite(updatedAt) ? { theme: value.theme, updatedAt } : null;
}

type AppearanceState = {
  updatedAt: number;
  displayMode: DisplayMode;
  setDisplayMode: (mode: DisplayMode) => void;
  theme: Season;
  setTheme: (theme: Season, updatedAt: number) => void;
};

export const useAppearance =
  create<AppearanceState>()(
    persist(
      (set, get) => ({
        theme: 'classic',
        updatedAt: 0,
        displayMode: 'system',
        setDisplayMode: mode => {
          if (isDisplayMode(mode)) set({ displayMode: mode });
        },

        setTheme: (theme, updatedAt) => {
          const state = get();
          if (isSeason(theme) && updatedAt >= state.updatedAt &&
              (theme !== state.theme || updatedAt !== state.updatedAt)) {
            set({ theme, updatedAt });
          }
        },
      }),

      {
        name: 'golden-rose-appearance-v1',

        storage: createJSONStorage(
          () => AsyncStorage,
        ),

        skipHydration: true,

        partialize: state => ({
          theme: state.theme,
          updatedAt: state.updatedAt,
          displayMode: state.displayMode,
        }),

        merge: (persisted, current) => {
          const saved =
            persisted as
              | Partial<AppearanceState>
              | undefined;

          return {
            ...current,
            updatedAt: isSeason(saved?.theme) && typeof saved.updatedAt === 'number' &&
              Number.isFinite(saved.updatedAt) && saved.updatedAt > 0 ? saved.updatedAt : current.updatedAt,
            displayMode: isDisplayMode(saved?.displayMode) ? saved.displayMode : current.displayMode,
            theme: isSeason(saved?.theme)
              ? saved.theme
              : current.theme,
          };
        },
      },
    ),
  );

export async function loadAppearance(
  signal?: AbortSignal,
) {
  const url =
    process.env.EXPO_PUBLIC_SUPABASE_URL;

  const key =
    process.env
      .EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (
    url !==
      'https://eixbmsethgrtezhdmgsh.supabase.co' ||
    !key?.startsWith('sb_publishable_')
  ) {
    throw new Error(
      'Appearance service is unavailable.',
    );
  }

  const controller = new AbortController();

  const cancel = () => controller.abort();

  if (signal?.aborted) {
    controller.abort();
  } else {
    signal?.addEventListener('abort', cancel);
  }

  const timeout = setTimeout(cancel, 12_000);

  try {
    const response = await fetch(
      `${url}/rest/v1/gr_customer_app_appearance` +
      '?select=theme,updated_at&id=eq.1',

      {
        method: 'GET',

        headers: {
          apikey: key,
          Accept: 'application/json',
        },

        signal: controller.signal,
      },
    );

    if (!response.ok) {
      throw new Error(
        'Unable to retrieve appearance.',
      );
    }

    const data: unknown =
      await response.json();

    const snapshot = Array.isArray(data) && data.length === 1 ? readAppearanceRow(data[0]) : null;
    if (!snapshot) throw new Error('Invalid appearance configuration.');
    return snapshot;
  } finally {
    clearTimeout(timeout);

    signal?.removeEventListener(
      'abort',
      cancel,
    );
  }
}

export function useAppearanceSync() {
  const setTheme = useAppearance(
    state => state.setTheme,
  );

  const query = useQuery({
    queryKey: APPEARANCE_QUERY_KEY,

    queryFn: ({ signal }) =>
      loadAppearance(signal),

    staleTime: 15_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    retry: 1,
  });

  useEffect(() => {
    if (query.data) setTheme(query.data.theme, query.data.updatedAt);
  }, [query.data, setTheme]);

  const refetch = query.refetch;

  useEffect(() => {
    if (Platform.OS === 'web') return;

    const subscription =
      AppState.addEventListener(
        'change',
        state => {
          if (state === 'active') {
            void refetch();
          }
        },
      );

    return () => subscription.remove();
  }, [refetch]);
}

export function useDarkAppearance() {
  const mode = useAppearance(state => state.displayMode);
  const system = useColorScheme();
  return mode === 'dark' || (mode === 'system' && system === 'dark');
}

export function usePalette(): Palette {
  const season = useAppearance(state => state.theme);
  return (useDarkAppearance() ? darkPalettes : palettes)[season];
}

export function useDecorations(): Decorations {
  const season = useAppearance(state => state.theme);
  return (useDarkAppearance() ? darkDecorations : decorations)[season];
}

export function useThemedStyles<
  T extends Record<string, object>,
>(base: T): T {
  const palette = usePalette();

  return useMemo(() => {
    const replacements =
      new Map<string, string>();

    for (
      const key of Object.keys(colors) as
        (keyof Palette)[]
    ) {
      if (key === 'white') continue;
      replacements.set(
        colors[key],
        palette[key],
      );
    }

    return Object.fromEntries(
      Object.entries(base).map(
        ([name, style]) => [
          name,

          Object.fromEntries(
            Object.entries(style).map(
              ([property, value]) => [
                property,

                property === 'color' && value === colors.white
                  ? colors.white
                  : typeof value === 'string' &&
                replacements.has(value)
                  ? replacements.get(value)
                  : value,
              ],
            ),
          ),
        ],
      ),
    ) as T;
  }, [base, palette]);
}

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  section: 40,
  large: 56,
} as const;

export const radius = {
  sm: 6,
  md: 12,
  lg: 18,
  xl: 26,
  full: 999,
} as const;

export const typography = {
  editorial: Platform.select({
    ios: 'Georgia',
    android: 'serif',
    web: 'Georgia, Times New Roman, serif',
    default: 'serif',
  }),

  body: Platform.select({
    ios: 'System',
    android: 'sans-serif',
    web: 'Arial, Helvetica, sans-serif',
    default: 'System',
  }),
};

export const layout = {
  maxWidth: 1080,
  screenPadding: 18,
  headerHeight: 64,
  bottomNavigationHeight: 76,
} as const;

export function formatPrice(
  amountMinor: number,
  currency = 'NGN',
): string {
  if (
    !Number.isSafeInteger(amountMinor) ||
    amountMinor < 0
  ) {
    return 'Price unavailable';
  }

  try {
    return new Intl.NumberFormat('en-NG', {
      style: 'currency',
      currency,

      minimumFractionDigits:
        amountMinor % 100 === 0 ? 0 : 2,

      maximumFractionDigits: 2,
    }).format(amountMinor / 100);
  } catch {
    return `${currency} ${(amountMinor / 100).toFixed(2)}`;
  }
}
