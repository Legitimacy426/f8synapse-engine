import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  outDir: 'dist',
  // Mark optional peer deps as external — consumers install these if needed
  external: ['ioredis', 'sqlite3'],
  publint: true,
})
