import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/server.ts', 'src/guide.ts'],
  format: 'esm',
  outDir: 'dist',
  clean: false,
})
