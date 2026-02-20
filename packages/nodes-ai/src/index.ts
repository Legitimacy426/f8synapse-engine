import { NodeRegistry, type INodeImplementation } from '@f8synapse/engine';

// AI nodes
import { AiCompletionNode } from './nodes/ai/AiCompletionNode';
import { LangChainNode } from './nodes/ai/LangChainNode';
import { LlmNode } from './nodes/ai/LlmNode';
import { AgentNode } from './nodes/ai/AgentNode';
import { VectorSearchNode } from './nodes/ai/VectorSearchNode';

type NodeFactory = () => INodeImplementation;

const aiNodeFactories = new Map<string, NodeFactory>([
  ['ai_completion', (): INodeImplementation => new AiCompletionNode() as INodeImplementation],
  ['langchain', (): INodeImplementation => new LangChainNode() as INodeImplementation],
  ['llm', (): INodeImplementation => new LlmNode() as INodeImplementation],
  ['agent', (): INodeImplementation => new AgentNode() as INodeImplementation],
  ['vector_search', (): INodeImplementation => new VectorSearchNode() as INodeImplementation],
]);

/**
 * Registers all AI node types into an existing registry.
 */
export function registerAiNodes(registry: NodeRegistry): NodeRegistry {
  aiNodeFactories.forEach((factory, type) => registry.registerByType(type, factory()));
  return registry;
}

/**
 * Creates a new registry populated with all AI node types.
 */
export function createConfiguredAiNodeRegistry(): NodeRegistry {
  return registerAiNodes(new NodeRegistry());
}

// Re-export individual nodes
export { AiCompletionNode } from './nodes/ai/AiCompletionNode';
export { LangChainNode } from './nodes/ai/LangChainNode';
export { LlmNode } from './nodes/ai/LlmNode';
export { AgentNode } from './nodes/ai/AgentNode';
export { VectorSearchNode } from './nodes/ai/VectorSearchNode';
