import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  if (mode === 'production') {
    const apiBaseUrl = loadEnv(mode, process.cwd(), 'VITE_').VITE_API_BASE_URL?.trim();
    let apiUrl;

    try {
      apiUrl = new URL(apiBaseUrl);
    } catch {
      throw new Error(
        'Production builds require VITE_API_BASE_URL to be set to the HTTPS origin of the API backend.'
      );
    }

    const hostname = apiUrl.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (
      apiUrl.protocol !== 'https:' ||
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname === '::1' ||
      hostname === '0.0.0.0' ||
      hostname.startsWith('127.') ||
      apiUrl.pathname !== '/' ||
      apiUrl.search ||
      apiUrl.hash
    ) {
      throw new Error(
        'Production VITE_API_BASE_URL must be an HTTPS backend origin without a local host, path, query, or hash.'
      );
    }
  }

  return {
    plugins: [react()],
    build: {
      minify: 'esbuild',
      cssMinify: true,
      rollupOptions: {
        output: {
          entryFileNames: 'assets/app-bundle-[hash].js',
          chunkFileNames: 'assets/[name]-[hash].js',
          assetFileNames: (assetInfo) => {
            if (assetInfo.name && assetInfo.name.endsWith('.css')) {
              return 'assets/app-styles-[hash].css';
            }
            return 'assets/[name]-[hash][extname]';
          },
        },
      },
    },
  };
});
