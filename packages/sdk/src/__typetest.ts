// Type-level validation — not compiled into dist
import { createWorkflowEngine } from './index';
import type { EngineOptions, NodePlugin, WorkflowDefinition } from './index';

// Verify three-line usage compiles
const engine = createWorkflowEngine(
  { tenantId: 'test-tenant' },
  {}
);

// Verify registry access (SDK-04)
const plugin: NodePlugin = {
  type: 'custom_node',
  execute: async (_config: any, _context: any) => ({ success: true, data: {} }),
};
engine.registry.register(plugin);

// Verify types exist
type _Opts = EngineOptions;
type _Def = WorkflowDefinition;
