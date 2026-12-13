import fs from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// The site serves the repo's install.sh at /install.sh (curl -fsSL https://crdesk.dev/install.sh | sh),
// so there is one copy of the script.
const INSTALL = new URL('../install.sh', import.meta.url);
function installScript(): Plugin {
  return {
    name: 'install-script',
    configureServer(server) {
      server.middlewares.use('/install.sh', (_req, res) => {
        res.setHeader('content-type', 'text/plain; charset=utf-8');
        res.end(fs.readFileSync(INSTALL));
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'install.sh', source: fs.readFileSync(INSTALL) });
    },
  };
}

export default defineConfig({
  // Relative paths, so the build works at crdesk.dev/ and at a GitHub Pages project path alike.
  base: './',
  plugins: [react(), installScript()],
  build: {
    rollupOptions: {
      input: { index: 'index.html', terms: 'terms.html', privacy: 'privacy.html' },
    },
  },
});
