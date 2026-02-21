# Coding Conventions

**Analysis Date:** 2026-02-21

## Naming Patterns

**Files:**
- TypeScript/JavaScript: `camelCase.ts` for utilities and components (e.g., `logger.ts`, `uuid.ts`, `VariableResolver.ts`)
- Classes and main implementations: `PascalCase.ts` (e.g., `WorkflowEngine.ts`, `CircuitBreaker.ts`, `ConditionalNode.ts`)
- Test files: `ComponentName.test.ts` or `ComponentName.spec.ts` using test directory pattern

**Functions:**
- camelCase for all function names, including exported functions
- Private methods: prefix with underscore or use private modifier (e.g., `private sanitizeContext()`)
- Factory functions: descriptive camelCase like `createWorkflowEngine()`, `makePolicy()`
- Utility functions: action-based names (e.g., `generateUUID()`, `validateObject()`, `analyzeExecutionErrors()`)

**Variables:**
- camelCase for all variable declarations (local, module-level, parameters)
- Constants: UPPER_SNAKE_CASE only for truly immutable module-level constants
- Type predicates: use `is` prefix for boolean-returning functions (e.g., `isValidUUID()`)
- Callback/handler parameters: explicit naming (e.g., `onError`, `cleanupFn`, `randomSpy`)

**Types:**
- Interfaces: PascalCase prefixed with `I` for explicit abstractions (e.g., `INodeImplementation`, `ILogSink`, `IAuthProvider`)
- Type aliases: PascalCase (e.g., `UUID`, `LogLevel`, `ErrorCategory`)
- Generic types: single-letter uppercase (e.g., `T`, `K`, `V`)
- Zod schemas: descriptive PascalCase with `Schema` suffix (e.g., `LlmConfigSchema`)

## Code Style

**Formatting:**
- Tool: Prettier 3.8.0
- Run command: `pnpm format` (root workspace) or `prettier --write "**/*.{ts,tsx,js,jsx,json,md}"`
- Configuration: Implicit defaults from root `package.json` (no `.prettierrc` file in repo)
- Line length: Default Prettier line width (80 characters)

**Linting:**
- No ESLint configured in repo
- Type safety enforced by TypeScript compiler with strict mode enabled
- `pnpm type-check` runs `tsc --noEmit` across all packages

**Indentation:**
- 2 spaces (enforced by Prettier)
- Never tabs

## Import Organization

**Order:**
1. External third-party packages (`import X from 'package'`)
2. Internal workspace packages (`import X from '@f8synapse/engine'`)
3. Type imports (`import type X from ...`)
4. Local relative imports (`import X from './utils'`)

**Path Aliases:**
- No path aliases configured in `tsconfig.json`
- Use relative paths or full package imports via `@f8synapse/*` workspace packages
- Workspace references use `workspace:*` in `package.json`

**Named vs Default Exports:**
- Prefer named exports for utilities and reusable functions
- Default exports acceptable for main class implementations or singleton instances
- Singleton logger exported both ways: `export const logger` and `export default _default`

## Error Handling

**Patterns:**
- Error categorization via `ErrorHandler.categorizeError()` for intelligent retry decisions
- Return objects with `{ success: boolean; error?: string; ... }` for explicit error signaling
- Try-catch blocks around async operations with typed error handling
- Error context preservation in logs using `errorWithContext()` method
- Graceful degradation: non-critical errors logged as warnings, execution continues

**Custom Error Classes:**
- `WorkflowError` used for workflow-specific failures
- HTTP status codes checked for categorization (`400→PERMANENT`, `401→AUTH`, `503→RESOURCE`)
- Error message pattern matching for categorization (regex-based)

**Error Recovery:**
- Circuit breaker pattern for fault isolation (`CircuitBreaker` class)
- Exponential backoff with jitter for retries (`calculateRetryDelay()`)
- Timeout handling with cleanup callbacks (`TimeoutHandler.executeWithTimeout()`)

## Logging

**Framework:** Native console with structured wrapping via custom `Logger` class (not a third-party library)

**Pattern:**
```typescript
// Basic logging with optional context
logger.info('Message', { key: 'value' });

// Workflow events
logger.workflowEvent('started', { workflowId, executionId, tenantId });

// Node execution events
logger.nodeEvent('executed', { nodeId, nodeType, executionId, duration });

// Error logging with full context
logger.errorWithContext('Operation failed', error, { executionId, nodeId });
```

**Structured Log Entry Fields:**
- `level`: 'debug' | 'info' | 'warn' | 'error'
- `message`: Human-readable description
- `timestamp`: Unix milliseconds
- `correlationId`: UUID for request tracing across logs
- `service`: Fixed as 'workflow-engine'
- `component`: Auto-determined (e.g., 'node-execution', 'workflow-orchestrator')
- `operation`: Auto-determined operation type
- `context`: Arbitrary context object with sanitization (circular refs removed, functions excluded)
- `version`: npm package version
- `environment`: NODE_ENV value

**Log Levels:**
- `debug`: Low-level development information
- `info`: General informational messages (most common)
- `warn`: Warning messages (recoverable issues)
- `error`: Error messages (failures)

**Output Format:**
- Development: Human-readable format with correlation ID and context
- Production: JSON format for log aggregation systems

**Correlation IDs:**
- Use `logger.generateCorrelationId(executionId)` to create and store IDs
- Automatically included in all logs within same execution context
- Enables tracing related operations across workflow execution

## Comments

**When to Comment:**
- Complex business logic that cannot be expressed clearly in code
- Non-obvious algorithm implementations (e.g., condition evaluation precedence)
- Workarounds for known issues or platform limitations
- Section markers for large logical blocks (using `// ───` patterns in test files)

**When NOT to Comment:**
- Self-documenting code that is clear from reading the function name and logic
- Type annotations that already explain what a variable holds
- Obvious control flow (if/else, loops)

**JSDoc/TSDoc:**
- Document public APIs with JSDoc comments before export
- Include: `@param`, `@returns`, `@throws` (if applicable), `@example` blocks
- Document interfaces and type definitions with inline comments explaining purpose
- Class-level JSDoc for major architectural components

**Examples:**
```typescript
/**
 * Generate a UUID v4
 */
export function generateUUID(): UUID {
  // ...
}

/**
 * Enhanced Logger with Correlation IDs and Structured Logging
 *
 * Features:
 * - Correlation IDs for request tracing
 * - Structured context with tenant, execution, and node information
 * - JSON formatting for better observability integration
 */
export class Logger {
  // ...
}

/**
 * Set correlation ID for the current execution context
 * This allows tracking of related log entries across the system
 */
setCorrelationId(correlationId: string, executionContext?: string): void {
  // ...
}
```

## Function Design

**Size:**
- Target functions under 50 lines
- Break complex logic into smaller private methods (e.g., `evaluateCondition()` → `replaceVariables()` → `parseValue()`)
- Large classes broken into focused methods with single responsibility

**Parameters:**
- Prefer typed parameters over `any`
- Destructuring for object parameters when multiple fields used
- Optional parameters use `?:` syntax with clear defaults
- Function overloads acceptable for multiple call signatures (e.g., `execute()` with optional `config`)

**Return Values:**
- Explicit return types on all public functions
- Return objects for multiple values (avoid tuple inference)
- Use `Promise<T>` for async functions with clear type parameter
- Null/undefined handling consistent: prefer `undefined` for missing values, `null` for explicit empty states

**Example Pattern:**
```typescript
async execute(
  config: Record<string, any>,
  context: NodeContext,
  tenantContext?: TenantContext
): Promise<NodeResult> {
  // Validate
  const validation = ConfigSchema.safeParse(config);
  if (!validation.success) {
    return { success: false, error: `Invalid: ${validation.error.message}` };
  }

  try {
    // Execute
    // ...
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
```

## Module Design

**Exports:**
- Public API clearly defined via explicit exports in `index.ts` files
- Barrel exports used at package root (`packages/*/src/index.ts`)
- Re-export pattern: `export { Component } from './Component'`
- Type exports: `export type { Interface } from './types'`

**Barrel Files:**
- Located at `src/index.ts` for each package
- Organize by logical grouping (core, types, adapters, utilities)
- Include both value and type exports clearly separated

**Example from `packages/engine/src/index.ts`:**
```typescript
// Engine core
export { WorkflowEngine } from './engine/WorkflowEngine';
export { createWorkflowEngine } from './engine/factory';

// Engine types
export type { WorkflowDefinition, WorkflowExecution } from './types/node';

// Utilities
export { logger, Logger } from './utils/logger';
```

## Validation

**Zod Library:**
- Use Zod for runtime schema validation (e.g., `LlmConfigSchema`)
- Pattern: `z.object({ field: z.string(), ... })`
- Call `safeParse()` for error handling, return validation errors in response
- Type inference via `z.infer<typeof Schema>`

**Manual Validation:**
- Implement `validate()` method on node classes
- Return `{ valid: boolean; errors: string[] }`
- Check required fields first, then type constraints

## TypeScript Configuration

**tsconfig.json (Root):**
- `target: ES2022`
- `strict: true` (all strict flags enabled)
- `module: ESNext` with `moduleResolution: bundler`
- `skipLibCheck: true`
- `declaration: true` and `declarationMap: true` for type exports
- `noEmit: true` (type checking only, build via tsdown)

**Compiler Behavior:**
- Each package uses root `tsconfig.json` without overrides
- Type checking via `tsc --noEmit`
- Build output via `tsdown` (not tsc)

---

*Convention analysis: 2026-02-21*
