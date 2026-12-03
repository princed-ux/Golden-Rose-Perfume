
import { useEffect, useMemo } from 'react';
import { AppState, Platform } from 'react-native';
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
  muted: '#998E80',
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

type AppearanceState = {
  theme: Season;
  setTheme: (theme: Season) => void;
};

export const useAppearance =
  create<AppearanceState>()(
    persist(
      set => ({
        theme: 'classic',

        setTheme: theme => {
          if (isSeason(theme)) {
            set(state =>
              state.theme === theme
                ? state
                : { theme },
            );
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
        }),

        merge: (persisted, current) => {
          const saved =
            persisted as
              | Partial<AppearanceState>
              | undefined;

          return {
            ...current,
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
): Promise<Season> {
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
      '?select=theme&id=eq.1',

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

    if (
      !Array.isArray(data) ||
      data.length !== 1 ||
      !isSeason(data[0]?.theme)
    ) {
      throw new Error(
        'Invalid appearance configuration.',
      );
    }

    return data[0].theme;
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
    queryKey: ['customer-app-appearance'],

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
    if (isSeason(query.data)) {
      setTheme(query.data);
    }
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

export function usePalette(): Palette {
  const theme = useAppearance(
    state => state.theme,
  );

  return palettes[theme];
}

export function useDecorations() {
  const theme = useAppearance(
    state => state.theme,
  );

  return decorations[theme];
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

                typeof value === 'string' &&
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
