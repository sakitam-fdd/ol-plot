import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from '@rsbuild/core';
import { pluginVue } from '@rsbuild/plugin-vue';

export default defineConfig({
  plugins: [pluginVue()],
  resolve: {
    dedupe: ['ol'],
    alias: {
      ol: fileURLToPath(new URL('./node_modules/ol', import.meta.url)),
    },
  },
  source: {
    entry: {
      index: './src/index.ts',
    },
  },
  html: {
    template: './index.html',
    tags: [
      {
        tag: 'link',
        attrs: {
          rel: 'icon',
          type: 'image/svg+xml',
          href: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%232563eb'/%3E%3Cpath d='M7 22l7-12 4 6 3-4 4 10H7z' fill='%23fff'/%3E%3C/svg%3E",
        },
      },
    ],
  },
  output: {
    assetPrefix: process.env.STUDIO_BASE || './',
  },
  server: {
    port: 4518,
  },
});
