import { WorkflowDefinition } from '../types/node';
import { logger } from '../utils/logger';
import { NodeRegistry } from './NodeRegistry';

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
   * - Circular dependency detection (future enhancement)
   * - AI-generated workflow safety checks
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

    // Future: AI-specific validations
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
   * @alpha This is for Stage 2 AI-assisted planning features
   */
  private validateAIWorkflowPatterns(workflow: WorkflowDefinition, _warnings: string[]): void {
    // Future: Validate common AI workflow patterns
    // - Data flow patterns (extract -> transform -> load)
    // - Error handling completeness
    // - Variable naming conventions
    // - Circular dependency detection
    // - Resource usage patterns

    // Placeholder for AI-specific validations
    logger.debug(`AI workflow pattern validation for: ${workflow.name} - Stage 2 feature`);
  }

  /**
   * Future: Validates workflow for circular dependencies
   * Critical for AI-generated workflows that might create cycles
   * 
   * @param workflow - Workflow definition to validate
   * @returns Array of circular dependency paths found
   * @alpha This is a placeholder for Stage 2 AI-assisted planning features
   */
  validateCircularDependencies(workflow: WorkflowDefinition): string[][] {
    // Placeholder for circular dependency detection
    // Will use graph traversal to detect cycles in node references
    logger.debug(`Circular dependency validation for: ${workflow.name} - Stage 2 feature`);
    return [];
  }

  /**
   * Future: Validates workflow variable usage and data flow
   * Ensures variables are defined before use and data flows correctly
   * 
   * @param workflow - Workflow definition to validate
   * @returns Validation result for variable usage
   * @alpha This is a placeholder for Stage 2 AI-assisted planning features
   */
  validateVariableFlow(workflow: WorkflowDefinition): ValidationResult {
    // Placeholder for variable flow validation
    // Will analyze variable definitions, usage, and data dependencies
    logger.debug(`Variable flow validation for: ${workflow.name} - Stage 2 feature`);
    return { valid: true, errors: [] };
  }

  /**
   * Future: Validates workflow security constraints for AI-generated content
   * Ensures AI-generated workflows don't violate security policies
   * 
   * @param workflow - Workflow definition to validate
   * @returns Security validation result
   * @alpha This is a placeholder for Stage 2 AI-assisted planning features
   */
  validateSecurityConstraints(workflow: WorkflowDefinition): ValidationResult {
    // Placeholder for security validation
    // Will validate file access, network requests, resource limits, etc.
    logger.debug(`Security constraint validation for: ${workflow.name} - Stage 2 feature`);
    return { valid: true, errors: [] };
  }
}
