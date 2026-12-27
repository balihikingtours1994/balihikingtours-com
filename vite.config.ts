import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';

/**
 * Inlines the compiled entry stylesheet directly into dist/index.html so
 * initial page loads have ZERO render-blocking external CSS requests and
 * ZERO flash of unstyled content (works identically on Express & Cloudflare Workers).
 */
function inlineEntryCssPlugin(): Plugin {
  return {
    name: 'inline-entry-css',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const htmlAsset = bundle['index.html'];
      if (!htmlAsset || htmlAsset.type !== 'asset' || typeof htmlAsset.source !== 'string') {
        return;
      }

      let html = htmlAsset.source;
      const inlinedKeys: string[] = [];

      html = html.replace(
        /<link\s+[^>]*rel=["']stylesheet["'][^>]*href=["']\/?(assets\/[^"']+\.css)["'][^>]*\/?>/gi,
        (fullTag, cssFileName: string) => {
          const cssAsset = bundle[cssFileName];
          if (!cssAsset || cssAsset.type !== 'asset') {
            return fullTag;
          }
          const rawCss =
            typeof cssAsset.source === 'string'
              ? cssAsset.source
              : Buffer.from(cssAsset.source).toString('utf-8');
          const safeCss = rawCss.replace(/<\/style/gi, '<\\/style');
          inlinedKeys.push(cssFileName);
          return `<style id="app-styles">${safeCss}</style>`;
        }
      );

      if (inlinedKeys.length > 0) {
        htmlAsset.source = html;
        for (const key of inlinedKeys) {
          delete bundle[key];
        }
      }
    },
  };
}

export default defineConfig(() => {
  return {
    envPrefix: ['VITE_', 'NEXT_PUBLIC_'],
    plugins: [react(), tailwindcss(), inlineEntryCssPlugin()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    build: {
      sourcemap: false,
      target: 'es2020',
      minify: 'esbuild',
      cssMinify: true,
      chunkSizeWarningLimit: 1600,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('/node_modules/')) return undefined;
            if (
              id.includes('/node_modules/motion/') ||
              id.includes('/node_modules/framer-motion/') ||
              id.includes('/node_modules/motion-dom/') ||
              id.includes('/node_modules/motion-utils/')
            ) {
              return 'vendor-motion';
            }
            if (
              id.includes('/node_modules/react/') ||
              id.includes('/node_modules/react-dom/') ||
              id.includes('/node_modules/react-router/') ||
              id.includes('/node_modules/react-router-dom/') ||
              id.includes('/node_modules/scheduler/')
            ) {
              return 'vendor-react';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
