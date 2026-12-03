import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base './' → aplikasi bisa jalan di GitHub Pages (https://user.github.io/nama-repo/) tanpa pengaturan tambahan
export default defineConfig({
  plugins: [react()],
  base: './',
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '1.0.0') },
  build: { chunkSizeWarningLimit: 1500 },
})
