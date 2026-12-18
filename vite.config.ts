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
      rolldownOptions: {
        output: {
          // Large libraries in their own files: smaller downloads, and they stay cached across deployments.
          codeSplitting: {
            groups: [
              { name: 'react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 4 },
              { name: 'recharts', test: /[\\/]node_modules[\\/]recharts[\\/]/, priority: 3 },
              { name: 'docx', test: /[\\/]node_modules[\\/]docx[\\/]/, priority: 2 },
              { name: 'vendor', test: /[\\/]node_modules[\\/]/, priority: 1 },
            ],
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
