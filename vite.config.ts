import { readFileSync } from 'node:fs';
import { defineConfig, type PluginOption } from 'vite';
import react from '@vitejs/plugin-react';
import aitDevtools from '@apps-in-toss/devtools/unplugin';

interface RawIdentity {
  displayName: string;
  englishName: string;
  appName: string;
  subtitle: string;
  primaryColor: string;
  remoteDataUrl: string;
  ads: {
    enabled: boolean;
    interstitialCooldownMinutes: number;
    testIds: {
      bannerHome: string;
      bannerCompare: string;
      bannerDetail: string;
      interstitialDetailReturn: string;
    };
    productionIds: {
      bannerHome: string;
      bannerCompare: string;
      bannerDetail: string;
      interstitialDetailReturn: string;
    };
  };
}

const rawIdentity = JSON.parse(
  readFileSync(new URL('./app.identity.json', import.meta.url), 'utf8'),
) as RawIdentity;

function htmlTitlePlugin(): PluginOption {
  return {
    name: 'inject-app-display-name',
    transformIndexHtml(html) {
      return html.replace(/%APP_DISPLAY_NAME%/g, rawIdentity.displayName);
    },
  };
}

export default defineConfig(({ command }) => {
  const isDevServer = command === 'serve';
  const activeAdIds = isDevServer ? rawIdentity.ads.testIds : rawIdentity.ads.productionIds;

  const runtimeIdentity = {
    displayName: rawIdentity.displayName,
    englishName: rawIdentity.englishName,
    appName: rawIdentity.appName,
    subtitle: rawIdentity.subtitle,
    primaryColor: rawIdentity.primaryColor,
    remoteDataUrl: rawIdentity.remoteDataUrl,
    ads: {
      enabled: rawIdentity.ads.enabled,
      interstitialCooldownMinutes: rawIdentity.ads.interstitialCooldownMinutes,
      unitIds: activeAdIds,
    },
  };

  const plugins: PluginOption[] = [react(), htmlTitlePlugin()];

  // 개발 서버에서만 토스 브라우저 시험 도구를 켭니다. 출시 번들에는 절대 들어가지 않습니다.
  if (isDevServer) {
    plugins.unshift(aitDevtools.vite());
  }

  return {
    plugins,
    define: {
      __APP_IDENTITY__: JSON.stringify(runtimeIdentity),
    },
    server: {
      port: 3000,
      host: true,
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      target: 'es2020',
      sourcemap: false,
    },
  };
});
