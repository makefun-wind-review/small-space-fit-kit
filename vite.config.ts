import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const isSingleFile = process.env.SINGLEFILE === 'true';

export default defineConfig({
  base: './',
  plugins: isSingleFile ? [viteSingleFile()] : [],
  build: {
    target: 'es2020',
    assetsInlineLimit: 100000000,
    cssCodeSplit: !isSingleFile,
    rollupOptions: {
      output: isSingleFile
        ? { inlineDynamicImports: true }
        : undefined,
    },
  },
  test: {
    environment: 'node',
    include: ['src/tests/**/*.test.ts'],
  },
});
