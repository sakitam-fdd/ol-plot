import { defineConfig } from '@rsbuild/core';
import { pluginVue } from '@rsbuild/plugin-vue';

export default defineConfig({
  plugins: [pluginVue()],
  source: {
    entry: {
      index: './src/index.ts',
    },
  },
  html: {
    template: './index.html',
  },
  output: {
    assetPrefix: './',
  },
  server: {
    port: 4518,
  },
});
