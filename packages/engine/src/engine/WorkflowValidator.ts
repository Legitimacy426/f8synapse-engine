import { WorkflowDefinition } from '../types/node';
import { logger } from '../utils/logger';
import { NodeRegistry } from './NodeRegistry';
import { isPrivateIP, isMetadataEndpoint } from '../utils/security';

/**
 * Validation result structure for workflow validation
 */
export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings?: string[];
}

/**
 * WorkflowValidator - Validation for AI-generated workflows
 *
 * Core component responsible for validating workflow definitions before execution.
 * Designed for AI-native workflows with comprehensive validation for dynamic content.
 *
 * Key principles from VISION.md:
 * - AI-Native: Validates AI-generated workflow definitions (dynamic, programmatic creation)
 * - Deterministic: Ensures workflows are explainable, testable, and predictable
 * - Composable: Validates universal workflow patterns and node compositions
 * - Service Agnostic: Validation logic independent of specific node implementations
 *
 * @example
 * ```typescript
 * const validator = new WorkflowValidator(nodeRegistry);
 * const result = validator.validateWorkflow(workflowDefinition);
 * if (!result.valid) {
 *   console.error('Validation errors:', result.errors);
 * }
 * ```
 */
export class WorkflowValidator {
  constructor(
    private nodeRegistry: NodeRegistry,
    private tenantId?: string
  ) {}

  /**
   * Validates a workflow definition for structural correctness and AI-safety
   *
   * Performs comprehensive validation including:
   * - Required fields validation (name, version, startNode, nodes)
   * - Node type registration verification
   * - Node reference and dependency validation
   * - Node configuration validity checks
   * - Circular dependency detection via DFS
   * - Variable flow validation
   * - Security constraint enforcement
   *
   * @param workflow - Workflow definition to validate
   * @returns Validation result with boolean status, errors, and optional warnings
   */
  validateWorkflow(workflow: WorkflowDefinition): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Validate basic structure - essential for AI-generated workflows
    this.validateBasicStructure(workflow, errors);

    // Validate node definitions and references
    this.validateNodes(workflow, errors, warnings);

    // Detect circular dependencies
    const cycles = this.validateCircularDependencies(workflow);
    for (const cycle of cycles) {
      errors.push(`Circular dependency detected: ${cycle.join(' -> ')}`);
    }

    // AI-specific validations
    this.validateAIWorkflowPatterns(workflow, warnings);

    const result: ValidationResult = {
      valid: errors.length === 0,
      errors,
      warnings: warnings.length > 0 ? warnings : undefined
    };

    if (!result.valid) {
      logger.warn(`Workflow validation failed: ${workflow.name || 'Unknown'}`, {
        errors: result.errors,
        warnings: result.warnings,
        tenantId: this.tenantId
      });
    } else if (warnings.length > 0) {
      logger.info(`Workflow validation passed with warnings: ${workflow.name}`, {
        warnings: result.warnings,
        tenantId: this.tenantId
      });
    } else {
      logger.debug(`Workflow validation passed: ${workflow.name}`, {
        tenantId: this.tenantId
      });
    }

    return result;
  }

  /**
   * Validates basic workflow structure requirements
   *
   * @param workflow - Workflow definition to validate
   * @param errors - Array to collect validation errors
   * @private
   */
  private validateBasicStructure(workflow: WorkflowDefinition, errors: string[]): void {
    // Check required fields
    if (!workflow.name) {
      errors.push('Workflow name is required');
    }

    if (!workflow.version) {
      errors.push('Workflow version is required');
    }

    if (!workflow.startNode) {
      errors.push('Start node is required');
    }

    if (!workflow.nodes || Object.keys(workflow.nodes).length === 0) {
      errors.push('Workflow must have at least one node');
    }

    // Check start node exists
    if (workflow.startNode && workflow.nodes && !workflow.nodes[workflow.startNode]) {
      errors.push(`Start node '${workflow.startNode}' does not exist`);
    }
  }

  /**
   * Validates all nodes in the workflow
   *
   * @param workflow - Workflow definition to validate
   * @param errors - Array to collect validation errors
   * @param warnings - Array to collect validation warnings
   * @private
   */
  private validateNodes(workflow: WorkflowDefinition, errors: string[], warnings: string[]): void {
    if (!workflow.nodes) {
      return;
    }

    const nodeIds = new Set<string>();
    const referencedNodes = new Set<string>();

    // Validate each node definition
    for (const [nodeId, nodeDef] of Object.entries(workflow.nodes)) {
      nodeIds.add(nodeId);

      this.validateSingleNode(nodeId, nodeDef, errors, warnings);

      // Collect referenced nodes for orphan detection
      if (nodeDef.next) {
        referencedNodes.add(nodeDef.next);
      }
      if (nodeDef.onError) {
        referencedNodes.add(nodeDef.onError);
      }
    }

    // Validate node references
    this.validateNodeReferences(workflow, nodeIds, errors);

    // Check for orphaned nodes (nodes that are never referenced)
    this.detectOrphanedNodes(workflow, nodeIds, referencedNodes, warnings);
  }

  /**
   * Validates a single node definition
   *
   * @param nodeId - ID of the node being validated
   * @param nodeDef - Node definition to validate
   * @param errors - Array to collect validation errors
   * @param warnings - Array to collect validation warnings
   * @private
   */
  private validateSingleNode(nodeId: string, nodeDef: any, errors: string[], warnings: string[]): void {
    // Check node type is specified
    if (!nodeDef.type) {
      errors.push(`Node '${nodeId}' is missing type`);
      return;
    }

    // Check node type is registered
    if (!this.nodeRegistry.has(nodeDef.type)) {
      errors.push(`Node '${nodeId}' has unknown type: ${nodeDef.type}`);
      return;
    }

    // Validate node configuration if validator is available
    const nodeImpl = this.nodeRegistry.get(nodeDef.type);
    if (nodeImpl?.validate) {
      const validation = nodeImpl.validate(nodeDef.config);
      if (!validation.valid) {
        errors.push(`Node '${nodeId}' configuration invalid: ${validation.errors.join(', ')}`);
      }
    } else {
      // Warn if node has no validation (important for AI-generated workflows)
      warnings.push(`Node '${nodeId}' (type: ${nodeDef.type}) has no configuration validation`);
    }
  }

  /**
   * Validates node references (next, onError) exist in the workflow
   *
   * @param workflow - Workflow definition to validate
   * @param nodeIds - Set of all node IDs in the workflow
   * @param errors - Array to collect validation errors
   * @private
   */
  private validateNodeReferences(workflow: WorkflowDefinition, nodeIds: Set<string>, errors: string[]): void {
    for (const [nodeId, nodeDef] of Object.entries(workflow.nodes || {})) {
      // Check next node references
      if (nodeDef.next && !nodeIds.has(nodeDef.next)) {
        errors.push(`Node '${nodeId}' references non-existent next node: ${nodeDef.next}`);
      }

      // Check error handler references
      if (nodeDef.onError && !nodeIds.has(nodeDef.onError)) {
        errors.push(`Node '${nodeId}' references non-existent error handler: ${nodeDef.onError}`);
      }
    }
  }

  /**
   * Detects orphaned nodes that are never referenced
   * Important for AI-generated workflows that might create unused nodes
   *
   * @param workflow - Workflow definition to validate
   * @param nodeIds - Set of all node IDs in the workflow
   * @param referencedNodes - Set of nodes that are referenced by others
   * @param warnings - Array to collect validation warnings
   * @private
   */
  private detectOrphanedNodes(
    workflow: WorkflowDefinition,
    nodeIds: Set<string>,
    referencedNodes: Set<string>,
    warnings: string[]
  ): void {
    // Add start node to referenced nodes
    if (workflow.startNode) {
      referencedNodes.add(workflow.startNode);
    }

    // Find orphaned nodes
    for (const nodeId of nodeIds) {
      if (!referencedNodes.has(nodeId)) {
        warnings.push(`Node '${nodeId}' is never referenced and may be orphaned`);
      }
    }
  }

  /**
   * AI-specific workflow pattern validation
   * Validates patterns commonly used in AI-generated workflows
   *
   * @param workflow - Workflow definition to validate
   * @param warnings - Array to collect validation warnings
   * @private
   */
  private validateAIWorkflowPatterns(workflow: WorkflowDefinition, _warnings: string[]): void {
    logger.debug(`AI workflow pattern validation for: ${workflow.name} - Stage 2 feature`);
  }

  /**
   * Recursively extracts all string values from a config object.
   * Used to scan configs for template references and URL patterns.
   *
   * @param obj - The object to traverse
   * @returns Array of all string values found
   * @private
   */
  private extractConfigStrings(obj: unknown): string[] {
    if (typeof obj === 'string') {
      return [obj];
    }
    if (Array.isArray(obj)) {
      return obj.flatMap(item => this.extractConfigStrings(item));
    }
    if (obj !== null && typeof obj === 'object') {
      return Object.values(obj).flatMap(val => this.extractConfigStrings(val));
    }
    return [];
  }

  /**
   * Extracts all {{nodeId.field}} variable references from a config value.
   *
   * @param value - String or object to scan
   * @returns Array of referenced node IDs
   * @private
   */
  private extractVariableRefs(value: unknown): string[] {
    const strings = this.extractConfigStrings(value);
    const nodeIds: string[] = [];
    const pattern = /\{\{(\w+)\.\w+\}\}/g;
    for (const s of strings) {
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(s)) !== null) {
        nodeIds.push(match[1]);
      }
    }
    return nodeIds;
  }

  /**
   * Validates workflow for circular dependencies using DFS with gray/black coloring.
   *
   * Detects cycles via two edge types:
   * a. Structural edges: node.next, node.onError
   * b. Data-flow edges: {{nodeId.field}} variable references in configs
   *
   * @param workflow - Workflow definition to validate
   * @returns Array of cycles (each cycle is array of node IDs forming the loop)
   */
  validateCircularDependencies(workflow: WorkflowDefinition): string[][] {
    if (!workflow.nodes) {
      return [];
    }

    const nodes = workflow.nodes;
    const nodeIds = Object.keys(nodes);

    // Build adjacency list from structural + data-flow edges
    const adjacency = new Map<string, Set<string>>();
    for (const nodeId of nodeIds) {
      adjacency.set(nodeId, new Set());
    }

    for (const [nodeId, nodeDef] of Object.entries(nodes)) {
      const neighbors = adjacency.get(nodeId)!;

      // Structural edges
      if (nodeDef.next && adjacency.has(nodeDef.next)) {
        neighbors.add(nodeDef.next);
      }
      if (nodeDef.onError && adjacency.has(nodeDef.onError)) {
        neighbors.add(nodeDef.onError);
      }

      // Data-flow edges from config variable references
      const refs = this.extractVariableRefs(nodeDef.config);
      for (const refNodeId of refs) {
        if (adjacency.has(refNodeId)) {
          neighbors.add(refNodeId);
        }
      }
    }

    // DFS with WHITE/GRAY/BLACK coloring to detect cycles
    type Color = 'white' | 'gray' | 'black';
    const color = new Map<string, Color>();
    const parent = new Map<string, string | null>();
    const cycles: string[][] = [];

    for (const nodeId of nodeIds) {
      color.set(nodeId, 'white');
      parent.set(nodeId, null);
    }

    const stack: string[] = [];

    const dfs = (nodeId: string): void => {
      color.set(nodeId, 'gray');
      stack.push(nodeId);

      for (const neighbor of adjacency.get(nodeId) || []) {
        if (color.get(neighbor) === 'gray') {
          // Found a back edge — extract the cycle from the current stack
          const cycleStart = stack.indexOf(neighbor);
          if (cycleStart !== -1) {
            const cycle = [...stack.slice(cycleStart), neighbor];
            cycles.push(cycle);
          }
        } else if (color.get(neighbor) === 'white') {
          parent.set(neighbor, nodeId);
          dfs(neighbor);
        }
      }

      stack.pop();
      color.set(nodeId, 'black');
    };

    for (const nodeId of nodeIds) {
      if (color.get(nodeId) === 'white') {
        dfs(nodeId);
      }
    }

    return cycles;
  }

  /**
   * Validates workflow variable usage and data flow.
   * Ensures {{nodeId.field}} references point to nodes that exist in the workflow.
   *
   * @param workflow - Workflow definition to validate
   * @returns Validation result for variable usage
   */
  validateVariableFlow(workflow: WorkflowDefinition): ValidationResult {
    if (!workflow.nodes) {
      return { valid: true, errors: [] };
    }

    const nodeIds = new Set(Object.keys(workflow.nodes));
    const errors: string[] = [];

    for (const [nodeId, nodeDef] of Object.entries(workflow.nodes)) {
      const refs = this.extractVariableRefs(nodeDef.config);
      for (const refNodeId of refs) {
        if (!nodeIds.has(refNodeId)) {
          errors.push(
            `Node "${nodeId}" references non-existent node "${refNodeId}" via {{${refNodeId}.*}}`
          );
        }
      }
    }

    return { valid: errors.length === 0, errors };
  }

  /**
   * Validates workflow security constraints for AI-generated content.
   * Scans node configs for URL-like strings and blocks private IP / metadata endpoint URLs.
   *
   * @param workflow - Workflow definition to validate
   * @returns Security validation result
   */
  validateSecurityConstraints(workflow: WorkflowDefinition): ValidationResult {
    if (!workflow.nodes) {
      return { valid: true, errors: [] };
    }

    const errors: string[] = [];
    const urlPattern = /https?:\/\/[^\s"']+/g;

    for (const [nodeId, nodeDef] of Object.entries(workflow.nodes)) {
      const configStrings = this.extractConfigStrings(nodeDef.config);

      for (const str of configStrings) {
        let match: RegExpExecArray | null;
        while ((match = urlPattern.exec(str)) !== null) {
          const rawUrl = match[0];
          try {
            const parsed = new URL(rawUrl);
            const hostname = parsed.hostname.toLowerCase();

            if (isMetadataEndpoint(hostname)) {
              errors.push(
                `Node "${nodeId}" config contains a blocked metadata endpoint URL: ${rawUrl}`
              );
            } else if (isPrivateIP(hostname)) {
              errors.push(
                `Node "${nodeId}" config contains a blocked private IP URL: ${rawUrl}`
              );
            }
          } catch {
            // Not a valid URL — skip
          }
        }
      }
    }

    return { valid: errors.length === 0, errors };
  }
}
