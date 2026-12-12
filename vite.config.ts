import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { ytMidiDevServerPlugin } from './server/ytMidiVitePlugin.mjs';

export default defineConfig({
  plugins: [react(), ytMidiDevServerPlugin()],
  base: './',
  server: {
    proxy: {
      '/api/yt-midi': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
  },
});
