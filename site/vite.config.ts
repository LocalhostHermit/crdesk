import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Relative paths, so the build works at crdesk.dev/ and at a GitHub Pages project path alike.
  base: './',
  plugins: [react()],
  build: {
    rollupOptions: {
      input: { index: 'index.html' },
    },
  },
});
