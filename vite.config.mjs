import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 3000,
    strictPort: true, // Prevents Vite from automatically incrementing to 3001, 3002, etc. if port 3000 is occupied
    watch: {
      ignored: ['**/MYVIBE.md', '**/.vibe/**', '**/_bmad-output/**'],
    },
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
});
