import type {
  ConfigContext,
  ExpoConfig,
} from 'expo/config';

/* =====================================================
   GOLDEN ROSE — APPLICATION CONFIGURATION

   Preserve:
   - Existing application identity
   - Android Firebase push configuration
   - iOS bundle identifier
   - iPad compatibility
   - Existing Expo plugins
   - EAS project configuration

   Add:
   - Customer-selected payment receipt images
   - Explicit photo-library usage description
   - No camera or microphone access
===================================================== */

export default function configure(
  { config }: ConfigContext,
): ExpoConfig {
  const googleServicesFile =
    process.env.GOOGLE_SERVICES_JSON?.trim() ||
    './google-services.json';

  const existingPlugins =
    (config.plugins ?? []).filter(
      plugin => {
        const name =
          Array.isArray(plugin)
            ? plugin[0]
            : plugin;

        return name !==
          'expo-image-picker';
      },
    );

  const plugins:
    NonNullable<ExpoConfig['plugins']> = [
      ...existingPlugins,

      [
        'expo-image-picker',

        {
          photosPermission:
            'Golden Rose uses photos you select to attach bank-transfer receipts to your private order conversation.',

          cameraPermission: false,

          microphonePermission: false,
        },
      ],
    ];

  return {
    ...config,

    name:
      config.name ||
      'Golden Rose Perfume',

    slug:
      config.slug ||
      'golden-rose-customer',

    android: {
      ...config.android,

      package:
        'com.goldenroseperfume.customer',

      googleServicesFile,
    },

    ios: {
      ...config.ios,

      bundleIdentifier:
        'com.goldenroseperfume.customer',

      supportsTablet: true,
    },

    plugins,
  };
}