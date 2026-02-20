/**
 * Node Type Constants
 * 
 * Centralized constants for node types to avoid magic strings and tight coupling.
 * This helps maintain consistency and makes refactoring safer.
 */

/**
 * Standard node types supported by the workflow engine
 */
export const NodeTypes = {
  // AI/ML Nodes
  AI_COMPLETION: 'ai_completion',
  LANGCHAIN: 'langchain',

  // HTTP/Network Nodes
  HTTP_REQUEST: 'http_request',

  // Logic/Control Flow Nodes
  CONDITIONAL: 'conditional',
  ASSERT: 'assert',

  // Data Processing Nodes
  TRANSFORM: 'transform',
  FILTER: 'filter',
  MAP: 'map',

  // File Operations
  FILE_READ: 'file_read',
  FILE_WRITE: 'file_write',

  // Utility Nodes
  DELAY: 'delay',
  LOG: 'log',
  SET_VARIABLE: 'set_variable',
} as const;



/**
 * Type-safe node type values
 */
export type NodeType = typeof NodeTypes[keyof typeof NodeTypes];

/**
 * Node capability flags for metadata-driven behavior
 * Instead of checking specific node types, check capabilities
 */
export const NodeCapabilities = {
  /** Node makes external API calls */
  EXTERNAL_API: 'external_api',
  /** Node uses AI/ML services */
  AI_SERVICE: 'ai_service',
  /** Node performs file system operations */
  FILE_SYSTEM: 'file_system',

  /** Node is pure/deterministic (no side effects) */
  PURE: 'pure',
} as const;

export type NodeCapability = typeof NodeCapabilities[keyof typeof NodeCapabilities];

/**
 * Node type metadata for capability-based behavior
 * Use this instead of hardcoded type checks
 */
export const NODE_TYPE_METADATA: Record<string, {
  capabilities: NodeCapability[];
  requiresCircuitBreaker: boolean;
  isExternalService: boolean;
}> = {
  [NodeTypes.AI_COMPLETION]: {
    capabilities: [NodeCapabilities.AI_SERVICE, NodeCapabilities.EXTERNAL_API],
    requiresCircuitBreaker: true,
    isExternalService: true,
  },
  [NodeTypes.LANGCHAIN]: {
    capabilities: [NodeCapabilities.AI_SERVICE, NodeCapabilities.EXTERNAL_API],
    requiresCircuitBreaker: true,
    isExternalService: true,
  },
  [NodeTypes.HTTP_REQUEST]: {
    capabilities: [NodeCapabilities.EXTERNAL_API],
    requiresCircuitBreaker: true,
    isExternalService: true,
  },
  [NodeTypes.FILE_READ]: {
    capabilities: [NodeCapabilities.FILE_SYSTEM],
    requiresCircuitBreaker: true,
    isExternalService: false,
  },
  [NodeTypes.FILE_WRITE]: {
    capabilities: [NodeCapabilities.FILE_SYSTEM],
    requiresCircuitBreaker: true,
    isExternalService: false,
  },

  [NodeTypes.CONDITIONAL]: {
    capabilities: [NodeCapabilities.PURE],
    requiresCircuitBreaker: false,
    isExternalService: false,
  },
  [NodeTypes.ASSERT]: {
    capabilities: [NodeCapabilities.PURE],
    requiresCircuitBreaker: false,
    isExternalService: false,
  },
  [NodeTypes.TRANSFORM]: {
    capabilities: [NodeCapabilities.PURE],
    requiresCircuitBreaker: false,
    isExternalService: false,
  },
  [NodeTypes.FILTER]: {
    capabilities: [NodeCapabilities.PURE],
    requiresCircuitBreaker: false,
    isExternalService: false,
  },
  [NodeTypes.MAP]: {
    capabilities: [NodeCapabilities.PURE],
    requiresCircuitBreaker: false,
    isExternalService: false,
  },
  [NodeTypes.DELAY]: {
    capabilities: [NodeCapabilities.PURE],
    requiresCircuitBreaker: false,
    isExternalService: false,
  },
  [NodeTypes.LOG]: {
    capabilities: [NodeCapabilities.PURE],
    requiresCircuitBreaker: false,
    isExternalService: false,
  },
  [NodeTypes.SET_VARIABLE]: {
    capabilities: [NodeCapabilities.PURE],
    requiresCircuitBreaker: false,
    isExternalService: false,
  },
};

/**
 * Utility function to check if a node type has a specific capability
 */
export function hasNodeCapability(nodeType: string, capability: NodeCapability): boolean {
  const metadata = NODE_TYPE_METADATA[nodeType];
  return metadata ? metadata.capabilities.includes(capability) : false;
}

/**
 * Utility function to check if a node type requires circuit breaker protection
 */
export function requiresCircuitBreaker(nodeType: string): boolean {
  const metadata = NODE_TYPE_METADATA[nodeType];
  return metadata ? metadata.requiresCircuitBreaker : false;
}

/**
 * Utility function to check if a node type is an external service
 */
export function isExternalService(nodeType: string): boolean {
  const metadata = NODE_TYPE_METADATA[nodeType];
  return metadata ? metadata.isExternalService : false;
}

/**
 * Utility function to check if a node type is an AI node
 */
export function isAINode(nodeType: string): boolean {
  return hasNodeCapability(nodeType, NodeCapabilities.AI_SERVICE);
}
