import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// During development /api and the uploaded photos (/uploads) are forwarded to the API (npm run dev in api/, port 3000).
const target = process.env.API_URL || 'http://localhost:3000';
const proxy = { '/api': { target, rewrite: (p: string) => p.replace(/^\/api/, '') }, '/uploads': { target } };
export default defineConfig({
  plugins: [react()],
  server: { host: true, port: 5174, strictPort: true, proxy },
  preview: { host: true, port: 5174, strictPort: true, proxy },
});
