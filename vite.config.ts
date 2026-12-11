import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import { devApiPlugin } from './scripts/devApiPlugin'

const APP_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "connect-src 'self' https://archive.org https://*.archive.org",
  "worker-src 'self' blob:",
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ')

/**
 * The app shell CSP is injected as a meta tag for production builds only.
 * Keeping it out of the HTTP headers means /api/extensions/sandbox can send its
 * own, stricter, per-extension policy without the two policies intersecting.
 */
function appCspPlugin(): Plugin {
  return {
    name: 'reelforge-app-csp',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: APP_CSP },
          injectTo: 'head-prepend' as const,
        },
      ]
    },
  }
}

export default defineConfig({
  plugins: [react(), devApiPlugin(), appCspPlugin()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 3000,
    host: '0.0.0.0',
    // The cloud preview serves the app through its own hostname.
    allowedHosts: ['.freebuff.site', '.agent37.app'],
    headers: {
      'access-control-allow-origin': '*',
    },
  },
  build: {
    target: 'es2020',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom'],
          player: ['hls.js'],
        },
      },
    },
  },
})
