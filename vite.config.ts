import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const apiPort = process.env['PORT'] ?? '3000';

export default defineConfig({
  plugins: [react()],
  build: { sourcemap: false },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/trpc': `http://localhost:${apiPort}`,
      '^/api([/?]|$)': `http://localhost:${apiPort}`,
      '^/media([/?]|$)': `http://localhost:${apiPort}`,
    },
  },
});
