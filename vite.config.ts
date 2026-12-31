import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeManifestIcons: false,
      manifest: {
        name: 'MindTray',
        short_name: 'MindTray',
        description:
          'Calm, local-first personal and household working-memory companion.',
        theme_color: '#F8F4EE',
        background_color: '#F8F4EE',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          {
            src: '/manifest-icons/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/manifest-icons/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/manifest-icons/maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // Never fall back to index.html for API requests or WebSocket upgrades.
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            // Same-origin /api/* (WebSocket handshakes and private .ics proxy)
            urlPattern: /^\/api\//,
            handler: 'NetworkOnly',
          },
          {
            // Cross-origin Worker /api/* paths (e.g. VITE_API_BASE_URL)
            urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
  ],
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
        ws: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
  },
})
