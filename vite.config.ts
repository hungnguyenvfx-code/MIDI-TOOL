import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command }) => ({
  base: command === 'build' ? './' : '/',
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: false,
    watch: { ignored: ['**/.installer-build/**', '**/MIDI Tool - Windows Installer/**'] }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
}));
