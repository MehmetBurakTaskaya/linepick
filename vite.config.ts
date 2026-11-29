import { defineConfig } from 'vitest/config';

// The base path comes from the environment so the same build works under any repo name.
// The Pages workflow sets BASE_PATH; a relative base keeps local previews working anywhere.
export default defineConfig({
  base: process.env.BASE_PATH ?? './',
  build: { target: 'es2022' },
  worker: { format: 'es' },
  test: { include: ['tests/**/*.test.ts'] },
});
