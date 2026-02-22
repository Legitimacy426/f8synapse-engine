import { NodeRegistry, type INodeImplementation } from '@f8synapse/engine';

// Import all core nodes (non-AI)
import { HttpRequestNode } from './nodes/data/HttpRequestNode';
import { DataTransformNode } from './nodes/data/DataTransformNode';
import { ConditionalNode } from './nodes/logic/ConditionalNode';
import { LoopNode } from './nodes/logic/LoopNode';
import { SwitchNode } from './nodes/logic/SwitchNode';
import { ParallelNode } from './nodes/logic/ParallelNode';
import { TextProcessNode } from './nodes/utility/TextProcessNode';
import { TemplateRenderNode } from './nodes/utility/TemplateRenderNode';
import { WaitNode } from './nodes/utility/WaitNode';
import { AssertNode } from './nodes/utility/AssertNode';
import { SetNode } from './nodes/utility/SetNode';
import { LogNode } from './nodes/utility/LogNode';
import { EndNode } from './nodes/utility/EndNode';
import { CodeNode } from './nodes/execution/CodeNode';
import { SubworkflowNode } from './nodes/workflow/SubworkflowNode';
import { WaitForApprovalNode } from './nodes/workflow/WaitForApprovalNode';
import { QueuePublishNode } from './nodes/integration/QueuePublishNode';
import { QueueConsumeNode } from './nodes/integration/QueueConsumeNode';

type NodeFactory = () => INodeImplementation;

const coreNodeFactories = new Map<string, NodeFactory>([
  // Data nodes
  ['http_request', (): INodeImplementation => new HttpRequestNode() as INodeImplementation],
  ['data_transform', (): INodeImplementation => new DataTransformNode() as INodeImplementation],

  // Logic nodes
  ['conditional', (): INodeImplementation => new ConditionalNode() as INodeImplementation],
  ['loop', (): INodeImplementation => new LoopNode() as INodeImplementation],
  ['switch', (): INodeImplementation => new SwitchNode() as INodeImplementation],
  ['parallel', (): INodeImplementation => new ParallelNode() as INodeImplementation],

  // Utility nodes
  ['text_process', (): INodeImplementation => new TextProcessNode() as INodeImplementation],
  ['template_render', (): INodeImplementation => new TemplateRenderNode() as INodeImplementation],
  ['wait', (): INodeImplementation => new WaitNode() as INodeImplementation],
  ['assert', (): INodeImplementation => new AssertNode() as INodeImplementation],
  ['set', (): INodeImplementation => new SetNode() as INodeImplementation],
  ['log', (): INodeImplementation => new LogNode() as INodeImplementation],
  ['end', (): INodeImplementation => new EndNode() as INodeImplementation],

  // Execution nodes
  ['code', (): INodeImplementation => new CodeNode() as INodeImplementation],
  ['subworkflow', (): INodeImplementation => new SubworkflowNode() as INodeImplementation],
  ['wait_for_approval', (): INodeImplementation => new WaitForApprovalNode() as INodeImplementation],

  // Integration nodes
  ['queue_publish', (): INodeImplementation => new QueuePublishNode() as INodeImplementation],
  ['queue_consume', (): INodeImplementation => new QueueConsumeNode() as INodeImplementation],
]);

/**
 * Creates a NodeRegistry populated with all core (non-AI) node types.
 * Moved from engine factory — nodes-core owns the non-AI node catalog.
 */
export function createConfiguredNodeRegistry(): NodeRegistry {
  const registry = new NodeRegistry();
  coreNodeFactories.forEach((factory, type) => registry.registerByType(type, factory()));
  return registry;
}

// Re-export individual nodes for selective imports
export { HttpRequestNode } from './nodes/data/HttpRequestNode';
export { DataTransformNode } from './nodes/data/DataTransformNode';
export { ConditionalNode } from './nodes/logic/ConditionalNode';
export { LoopNode } from './nodes/logic/LoopNode';
export { SwitchNode } from './nodes/logic/SwitchNode';
export { ParallelNode } from './nodes/logic/ParallelNode';
export { TextProcessNode } from './nodes/utility/TextProcessNode';
export { TemplateRenderNode } from './nodes/utility/TemplateRenderNode';
export { WaitNode } from './nodes/utility/WaitNode';
export { AssertNode } from './nodes/utility/AssertNode';
export { SetNode } from './nodes/utility/SetNode';
export { LogNode } from './nodes/utility/LogNode';
export { EndNode } from './nodes/utility/EndNode';
export { CodeNode } from './nodes/execution/CodeNode';
export { SubworkflowNode } from './nodes/workflow/SubworkflowNode';
export { WaitForApprovalNode } from './nodes/workflow/WaitForApprovalNode';
export type { WaitForApprovalConfig } from './nodes/workflow/WaitForApprovalNode';
export { QueuePublishNode } from './nodes/integration/QueuePublishNode';
export { QueueConsumeNode } from './nodes/integration/QueueConsumeNode';

// Triggers
export { NodeCronScheduler } from './triggers/NodeCronScheduler';
export { WebhookTriggerServer } from './triggers/WebhookTriggerServer';
export type { WebhookTriggerOptions } from './triggers/WebhookTriggerServer';
