import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const pkg = JSON.parse(readFileSync(join(__dirname, 'package.json'), 'utf-8'))

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // index.html uses %VITE_PROJECT_TITLE%; give it a default so the tab never shows the placeholder.
  if (!process.env.VITE_PROJECT_TITLE) process.env.VITE_PROJECT_TITLE = env.VITE_PROJECT_TITLE || 'Jira Stats'
  
  return {
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    plugins: [react()],
    build: {
      rollupOptions: {
        output: {
          // Large libraries in their own files: smaller downloads, and they stay cached across deployments.
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return undefined
            if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react'
            if (/[\\/]node_modules[\\/]recharts[\\/]/.test(id)) return 'recharts'
            if (/[\\/]node_modules[\\/]docx[\\/]/.test(id)) return 'docx'
            return 'vendor'
          },
        },
      },
    },
    server: {
      proxy: {
        '/api': {
          target: `http://localhost:${env.SERVER_PORT || 3001}`,
          changeOrigin: true,
        },
      },
    },
  }
})
