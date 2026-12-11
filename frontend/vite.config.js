import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Relative base so the build works at any path (GitHub Pages serves the site
// from /<repo>/). Routing is hash-based, so no server rewrites are needed.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { port: 5173 },
})
