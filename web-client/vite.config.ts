import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// O front chama /api/...; o Vite repassa para a API Node (evita CORS em desenvolvimento)
const apiTarget = process.env.API_URL ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.PORT ?? 5173),
    strictPort: true,
    proxy: { '/api': { target: apiTarget, rewrite: (path) => path.replace(/^\/api/, '') } },
  },
});
