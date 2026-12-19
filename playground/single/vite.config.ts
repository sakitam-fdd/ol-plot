import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  base: './',
  publicDir: 'public',
  define: {
    'process.env': {
      NODE_ENV: mode,
    },
  },
  resolve: {
    dedupe: ['ol'],
  },
  optimizeDeps: {
    include: [],
    exclude: ['ol-plot'],
  },
}));
