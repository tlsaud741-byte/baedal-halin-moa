/// <reference types="vite/client" />

declare const __APP_IDENTITY__: {
  displayName: string;
  englishName: string;
  appName: string;
  subtitle: string;
  primaryColor: string;
  remoteDataUrl: string;
  ads: {
    enabled: boolean;
    interstitialCooldownMinutes: number;
    unitIds: {
      bannerHome: string;
      bannerCompare: string;
      bannerDetail: string;
      interstitialDetailReturn: string;
    };
  };
};
