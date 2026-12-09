import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/cli.ts', 'src/server.ts', 'src/guide.ts'],
  format: 'esm',
  outDir: 'dist',
  clean: false,
  deps: {
    neverBundle: ['open', 'get-port'],
  },
})
