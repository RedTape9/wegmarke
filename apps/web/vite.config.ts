import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/** Schreibt den Service Worker mit der genauen Dateiliste, damit die App offline startet. */
const offline = (): Plugin => ({
  name: 'offline', apply: 'build', enforce: 'post',
  generateBundle(_o, bundle) {
    const files = ['/', '/manifest.webmanifest', '/icon.svg', '/icon-192.png', ...Object.keys(bundle).filter(f => !f.endsWith('.map') && f !== 'index.html').map(f => `/${f}`)];
    const version = createHash('sha256').update(files.join()).update(JSON.stringify(Object.values(bundle).map(b => b.type === 'chunk' ? b.code.length : 0))).digest('hex').slice(0, 12);
    const source = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8').replace('__FILES__', JSON.stringify(files)).replace('__VERSION__', version);
    this.emitFile({ type: 'asset', fileName: 'sw.js', source });
  },
});

export default defineConfig({
  plugins: [react(), offline()],
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  server: { proxy: { '/api': 'http://localhost:3000' } },
});
