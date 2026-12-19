import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';

const entries = ['editor', 'core', 'export-map', 'topology', 'workflow', 'markers', 'meteorology'];
export default defineConfig({
  resolve: { alias: { '@': resolve(__dirname, 'src') } },
  build: {
    emptyOutDir: false,
    cssCodeSplit: true,
    minify: false,
    lib: {
      entry: Object.fromEntries(entries.map((key) => [key, resolve(__dirname, 'modules', key + '.ts')])),
      formats: ['es'],
      fileName: (_, key) => key + '.mjs',
    },
    rollupOptions: {
      external: (id) => /^ol(?:\/|$)/.test(id) || id === 'polygon-clipping',
      output: { assetFileNames: '[name][extname]' },
    },
  },
  plugins: [
    {
      name: 'module-contracts',
      generateBundle() {
        for (const key of entries)
          this.emitFile({
            type: 'asset',
            fileName: key + '.d.ts',
            source: readFileSync(resolve(__dirname, 'modules', key + '.d.ts'), 'utf8'),
          });
      },
    },
  ],
});
