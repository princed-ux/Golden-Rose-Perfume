import type {
  ConfigContext,
  ExpoConfig,
} from "expo/config";

export default function configure(
  { config }: ConfigContext,
): ExpoConfig {
  const googleServicesFile =
    process.env.GOOGLE_SERVICES_JSON?.trim() ||
    "./google-services.json";

  return {
    ...config,

    name:
      config.name || "Golden Rose Perfume",

    slug:
      config.slug || "golden-rose-customer",

    android: {
      ...config.android,

      package:
        "com.goldenroseperfume.customer",

      googleServicesFile,
    },

    ios: {
      ...config.ios,

      bundleIdentifier:
        "com.goldenroseperfume.customer",

      supportsTablet: true,
    },
  };
}