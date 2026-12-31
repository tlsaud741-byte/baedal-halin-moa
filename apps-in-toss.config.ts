import { readFileSync } from 'node:fs';
import { defineConfig } from '@apps-in-toss/web-framework/config';

const identityPath = new URL('./app.identity.json', import.meta.url);
const identity = JSON.parse(readFileSync(identityPath, 'utf8')) as {
  appName: string;
};

export default defineConfig({
  appName: identity.appName,
  webView: {
    bounces: true,
    pullToRefreshEnabled: false,
    overScrollMode: 'never',
  },
  navigationBar: {
    withBackButton: true,
    withHomeButton: false,
    withTitle: true,
    theme: 'light',
  },
  permissions: [],
  webBundleDir: 'dist',
});
