import { defineConfig } from 'vite';

// GitHub Pages serves a project site under /<repo>/. BASE overrides it (e.g. BASE=/ for a custom domain).
export default defineConfig(({ command, isPreview }) => ({
  base: process.env.BASE ?? (command === 'build' || isPreview ? '/swell/' : '/'),
  build: { target: 'es2022', cssCodeSplit: false, sourcemap: false },
  worker: { format: 'es' },
  test: { include: ['tests/**/*.test.ts'] },
}));
