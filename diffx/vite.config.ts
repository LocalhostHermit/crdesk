import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  root: '.',
  // Every page loads its files from /assets/ at the root, so they're cached once for all CR pages
  // (a CR page lives at /r/<repo>/cr/<id>/).
  base: '/',
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  build: {
    outDir: 'dist/client',
    emptyOutDir: true,
    rollupOptions: {
      input: { index: 'index.html', home: 'home.html' },
    },
  },
  server: {
    proxy: {
      '/api': 'http://localhost:3433',
    },
  },
})
