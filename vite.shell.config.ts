// Builds Electron's main and preload files, one at a time so that each is a single file:
// `--mode main` and `--mode preload`. Everything but Electron and Node is bundled in.
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { OTHER_ICON, WINDOWS_ICON } from './src/shell/icon-file.ts';

export default defineConfig(({ mode }) => ({
  // The window's icon, put beside main.cjs.
  plugins: mode !== 'main' ? [] : [{
    name: 'window-icon',
    generateBundle() {
      for (const fileName of [WINDOWS_ICON, OTHER_ICON]) {
        this.emitFile({ type: 'asset', fileName, source: readFileSync(new URL(`./src/shell/icon/${fileName}`, import.meta.url)) });
      }
    },
  }],
  build: {
    ssr: `src/shell/${mode}.ts`,
    outDir: 'dist/shell',
    emptyOutDir: mode === 'main',
    target: 'node22',
    rolldownOptions: {
      external: ['electron'],
      output: { format: 'cjs', entryFileNames: `${mode}.cjs` },
    },
  },
  ssr: { noExternal: true },
}));
