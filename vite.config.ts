import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Absolute site URL for canonical and social tags. Set SITE_URL in Vercel (e.g. https://junkjunkies.com);
// otherwise Vercel's production URL is used, and if neither exists the tags fall back to relative URLs.
const site = (process.env.SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '')

export default defineConfig({
  plugins: [react(), { name: 'site-url', transformIndexHtml: (html) => html.replaceAll('%SITE%', site) }],
})
