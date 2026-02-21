import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import security from 'eslint-plugin-security';

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  security.configs.recommended,
  {
    // Downgrade pre-existing noise from base configs to warnings so they don't
    // block builds. These will be addressed as a separate cleanup effort.
    files: ['packages/*/src/**/*.ts'],
    rules: {
      // Base JS rules that produce too much pre-existing noise — warn only
      'no-empty': 'warn',
      'no-case-declarations': 'warn',
      'prefer-const': 'warn',
      'no-useless-escape': 'warn',
      // TypeScript-eslint rules that produce pre-existing noise
      'preserve-caught-error': 'off',
    },
  },
  {
    files: ['packages/*/src/**/*.ts'],
    rules: {
      // Security rules — these are build-breaking blockers
      'no-eval': 'error',
      'no-new-func': 'error',
      'no-implied-eval': 'error',
      'security/detect-eval-with-expression': 'error',
      'security/detect-non-literal-regexp': 'warn',
      'security/detect-unsafe-regex': 'warn',
      'security/detect-buffer-noassert': 'error',
      'security/detect-child-process': 'warn',
      'security/detect-no-csrf-before-method-override': 'error',

      // TypeScript rules — gradually tighten
      '@typescript-eslint/no-explicit-any': 'warn', // warn for now, error in Phase 2
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],

      // Custom rule for Math.random UUID detection
      'no-restricted-syntax': ['error', {
        selector: 'CallExpression[callee.object.name="Math"][callee.property.name="random"]',
        message: 'Math.random() is not cryptographically secure. Use crypto.randomUUID() for IDs.'
      }],
    },
  },
  {
    // Allow isolated-vm usage in CodeNode and AgentNode (they ARE the sandbox)
    files: ['packages/nodes-core/src/nodes/execution/CodeNode.ts', 'packages/nodes-ai/src/nodes/ai/AgentNode.ts'],
    rules: {
      'security/detect-child-process': 'off',
    },
  },
  {
    ignores: ['**/dist/**', '**/node_modules/**', '**/*.test.ts', '**/*.spec.ts'],
  }
);
