import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
      '/iptv': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
      '/channels': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
});
