import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src/ui',
  base: './',
  // A file that is not there is a 404 from `vite preview`, not the page again.
  appType: 'mpa',
  build: {
    outDir: '../../dist/ui',
    emptyOutDir: true,
    // The content security policy allows the app's own files only, not data: fonts.
    assetsInlineLimit: 0,
  },
});
