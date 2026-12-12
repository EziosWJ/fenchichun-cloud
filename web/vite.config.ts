import { createRequire } from 'node:module';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { defaultTheme } from './src/config/themePreference';

const { viteBranding } = createRequire(import.meta.url)('../branding/sync.cjs') as {
  viteBranding: (target: 'web') => Plugin;
};

function normalizeBasePath(value: string): string {
  const segment = value.trim().replace(/^\/+|\/+$/g, '');
  return segment ? '/' + segment + '/' : '/';
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const proxyTarget = env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:8100';
  return {
    base: normalizeBasePath(env.VITE_BASE_PATH || '/'),
    plugins: [
      viteBranding('web'),
      {
        name: 'inject-default-theme',
        enforce: 'pre',
        transformIndexHtml: (html) => html.replace('%APP_DEFAULT_THEME%', defaultTheme),
      },
      react(),
    ],
    server: {
      host: '0.0.0.0',
      proxy: {
        '/api': { target: proxyTarget, changeOrigin: true },
        '/ready': { target: proxyTarget, changeOrigin: true },
        '/health': { target: proxyTarget, changeOrigin: true },
      },
    },
    preview: { host: '0.0.0.0' },
  };
});
