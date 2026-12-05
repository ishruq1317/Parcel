import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

/**
 * Content Security Policy as a meta tag, so it works on any static host.
 * It allows only Supabase, the tile provider and the geocoder (plus analytics when a key is set).
 * Note: `frame-ancestors` cannot be set from a meta tag; vercel.json sends it as a header.
 */
function csp(env: Record<string, string>): Plugin {
  const supabase = env.VITE_SUPABASE_URL ? new URL(env.VITE_SUPABASE_URL).origin : ''
  const realtime = supabase.replace(/^http/, 'ws')
  const tiles = env.VITE_MAPTILER_KEY ? 'https://api.maptiler.com' : 'https://tiles.openfreemap.org'
  const analytics = env.VITE_PLAUSIBLE_DOMAIN ? 'https://plausible.io' : ''
  const policy = [
    `default-src 'self'`,
    `script-src 'self' ${analytics}`,
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: blob: ${supabase}`,
    `font-src 'self'`,
    `connect-src 'self' ${supabase} ${realtime} ${tiles} https://photon.komoot.io ${analytics}`,
    `worker-src 'self' blob:`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
  ]
    .map((d) => d.replace(/\s+/g, ' ').trim())
    .join('; ')
  return {
    name: 'parcela-csp',
    apply: 'build',
    transformIndexHtml: (html) => html.replace('<!--csp-->', `<meta http-equiv="Content-Security-Policy" content="${policy}" />`),
  }
}

export default defineConfig(({ mode }) => ({
  // Change this (and nothing else in the app) to host under a sub-path such as /parcela/.
  base: process.env.BASE_PATH || '/',
  plugins: [react(), tailwindcss(), csp(loadEnv(mode, process.cwd(), 'VITE_'))],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { include: ['src/**/*.test.ts'] },
}))
