import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import process from 'node:process'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const configuredBasePath = process.env.BASE_PATH || env.BASE_PATH || '/revolution_events'
  const proxyBasePath = configuredBasePath === '/' ? '' : configuredBasePath.replace(/\/+$/, '')

  return {
    base: process.env.VITE_BASE_PATH || env.VITE_BASE_PATH || `${proxyBasePath || ''}/`,
    plugins: [react()],
    server: {
      allowedHosts: ['thirstiest-divina-noncentrally.ngrok-free.dev', 'unboring-evelia-topologic.ngrok-free.dev'],
      proxy: {
        [`${proxyBasePath}/api`]: {
          target: 'http://127.0.0.1:8000',
          rewrite: (requestPath) => proxyBasePath
            ? requestPath.slice(proxyBasePath.length)
            : requestPath,
        },
      },
    },
  }
})