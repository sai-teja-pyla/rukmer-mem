import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const LEGAL_REWRITES = {
  '/support': '/support.html',
  '/privacy': '/privacy.html',
  '/terms': '/terms.html',
}

function rewriteLegalPages(req, _res, next) {
  const path = req.url?.split('?')[0]
  const rewritten = path && LEGAL_REWRITES[path]
  if (rewritten) {
    req.url = rewritten + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '')
  }
  next()
}

function legalPagesPlugin() {
  return {
    name: 'legal-pages',
    configureServer(server) {
      server.middlewares.use(rewriteLegalPages)
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewriteLegalPages)
    },
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), legalPagesPlugin()],
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:5001',
        changeOrigin: true,
        secure: false,
      },
      '/health': {
        target: 'http://localhost:5001',
        changeOrigin: true,
        secure: false,
      },
      '/v3': {
        target: 'http://localhost:5001',
        changeOrigin: true,
        secure: false,
      },
      '/v4': {
        target: 'http://localhost:5001',
        changeOrigin: true,
        secure: false,
      },
      '/v1': {
        target: 'http://localhost:5001',
        changeOrigin: true,
        secure: false,
      },
      '/mcp': {
        target: 'http://localhost:5001',
        changeOrigin: true,
        secure: false,
      },
      '/oauth': {
        target: 'http://localhost:5001',
        changeOrigin: true,
        secure: false,
      },
      '/.well-known': {
        target: 'http://localhost:5001',
        changeOrigin: true,
        secure: false,
      },
      // This creates a "fake" local folder that actually points to Anthropic
      '/anthropic-api': {
        target: 'https://api.anthropic.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/anthropic-api/, ''),
        secure: false,
      }
    }
  }
})