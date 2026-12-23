import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { TEAM } from './src/lib/brand.ts'

// "npm run dev" and "npm run build" make the chat website. The admin website is made from the same
// folder with "npm run dev:admin", or on Vercel by setting VITE_SITE to admin.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const backend = env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:3001'
  const isAdminSite = mode === 'admin' || env.VITE_SITE === 'admin'

  return {
    define: {
      __ADMIN_SITE__: JSON.stringify(isAdminSite),
      __APP_VERSION__: JSON.stringify(env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || 'local'),
    },
    plugins: [react(), {
      name: 'novachat-admin-page',
      transformIndexHtml: (html: string) => !isAdminSite ? html : html
        .replace(/<title>.*<\/title>/, `<title>${TEAM}</title>\n    <meta name="robots" content="noindex, nofollow" />`)
        .replace(/\s*<meta name="description"[^>]*>/, ''),
    }],
    server: {
      proxy: {
        '/api': { target: backend, changeOrigin: true },
        '/socket.io': { target: backend, changeOrigin: true, ws: true },
      },
    },
  }
})
