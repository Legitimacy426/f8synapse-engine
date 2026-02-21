import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/*.test.ts',
        'src/**/index.ts',
        'src/types/**',
        // Interface definitions (no executable code)
        'src/engine/interfaces/**',
        // Config utilities
        'src/config/**',
        'src/utils/config.ts',
        // Observability infrastructure not yet tested
        'src/observability/**',
        // Optional store adapters requiring external dependencies
        'src/persistence/ConvexExecutionStore.ts',
        'src/persistence/FileExecutionStore.ts',
        'src/persistence/SQLiteExecutionStore.ts',
        'src/persistence/RedisExecutionStore.ts',
        // Optional secret adapters requiring external dependencies
        'src/engine/adapters/secrets/ConvexSecretsAdapter.ts',
        'src/engine/adapters/secrets/FallbackSecretsAdapter.ts',
      ],
      reporter: ['text', 'json', 'html'],
      thresholds: {
        statements: 30,
        branches: 30,
        functions: 30,
        lines: 30,
      },
    },
  },
})
