import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// The desktop app: the replay screen as a plain single-page build that Tauri bundles. No server, no router.
export default defineConfig({
  root: fileURLToPath(new URL('./desktop', import.meta.url)),
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  plugins: [tailwindcss(), viteReact()],
  define: { 'import.meta.env.VITE_DESKTOP': JSON.stringify('true') },
  // relative asset URLs: Tauri serves the build from its own scheme, not from a domain root
  base: './',
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  build: { outDir: '../dist-desktop', emptyOutDir: true, target: 'safari15' },
})
