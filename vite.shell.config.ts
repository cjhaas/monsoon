// Builds Electron's main and preload files, one at a time so that each is a single file:
// `--mode main` and `--mode preload`. Everything but Electron and Node is bundled in.
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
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
