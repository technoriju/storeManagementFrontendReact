import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'path';

export default defineConfig({
  server: {
    host: true,
    port: 5173,
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'Store Management Billing',
        short_name: 'StoreApp',
        description: 'Store Management & Billing System',
        theme_color: '#2563eb',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'portrait',
        scope: '/',
        start_url: '/',
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png'
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png'
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,wasm}'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024
      }
    })
  ],
  resolve: {
    alias: {
      'react-native': 'react-native-web',
      'lucide-react-native': 'lucide-react',
      '@op-engineering/op-sqlite': path.resolve(__dirname, '__mocks__/op-sqlite.js'),
      'react-native-fs': path.resolve(__dirname, '__mocks__/react-native-fs.js'),
      '@env': path.resolve(__dirname, '__mocks__/@env.js'),
      'react-native-document-picker': path.resolve(__dirname, '__mocks__/react-native-document-picker.js'),
      '@react-native-community/netinfo': path.resolve(__dirname, '__mocks__/@react-native-community/netinfo.js'),
      'react-native-view-shot': path.resolve(__dirname, '__mocks__/react-native-view-shot.js'),
      'react-native-share': path.resolve(__dirname, '__mocks__/react-native-share.js'),
    },
    extensions: ['.web.mjs', '.mjs', '.web.js', '.js', '.web.mts', '.mts', '.web.ts', '.ts', '.web.jsx', '.jsx', '.web.tsx', '.tsx', '.json'],
  },
  define: {
    // Some React Native modules expect __DEV__ to be defined
    __DEV__: process.env.NODE_ENV !== 'production' || true,
    global: 'window',
  },
});
