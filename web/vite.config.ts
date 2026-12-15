import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// During development /api is forwarded to the API (npm run dev in api/, port 3000).
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': { target: process.env.API_URL || 'http://localhost:3000', rewrite: (p) => p.replace(/^\/api/, '') } } },
});
