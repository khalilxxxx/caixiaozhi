import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
const portOption = process.argv.find((arg) => arg.startsWith('--port='));
const portIndex = process.argv.indexOf('--port');
const port = portOption?.slice('--port='.length) ?? (portIndex >= 0 ? process.argv[portIndex + 1] : undefined);
const target = process.env.AGNO_PROXY_TARGET || (port === '5325' ? 'http://127.0.0.1:5326' : 'http://127.0.0.1:5191');

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react()],
  server: {
    host: '127.0.0.1', port: 5190, strictPort: true,
    proxy: { '/api/local': { target, changeOrigin: true, timeout: 240000 } },
  },
  build: {
    outDir: 'dist-agent',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        agent: fileURLToPath(new URL('./agent.html', import.meta.url)),
        hiklink: fileURLToPath(new URL('./hiklink.html', import.meta.url)),
        approvalAssistant: fileURLToPath(new URL('./approval-assistant.html', import.meta.url)),
      },
    },
  },
});
