/**
 * VariableResolver - Secure variable resolution for workflows
 * 
 * Provides safe variable resolution with protection against:
 * - Prototype pollution attacks
 * - Excessive depth traversal
 * - Access to dangerous properties
 * 
 * Fixes security issues identified in ExecutionOrchestrator.ts
 */

/**
 * Dangerous keys that should never be accessible via variable resolution
 */
const DANGEROUS_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
  '__defineGetter__',
  '__defineSetter__',
  '__lookupGetter__',
  '__lookupSetter__',
]);

/**
 * Maximum depth for nested object traversal to prevent DoS
 */
const MAX_TRAVERSAL_DEPTH = 10;

/**
 * Configuration for variable resolution
 */
export interface VariableResolverConfig {
  /** Maximum depth for nested property access */
  maxDepth?: number;
  /** Custom list of blocked keys (in addition to defaults) */
  additionalBlockedKeys?: string[];
  /** Whether to throw on blocked key access (default: return undefined) */
  throwOnBlocked?: boolean;
}

/**
 * Secure variable resolver class
 */
export class VariableResolver {
  private readonly maxDepth: number;
  private readonly blockedKeys: Set<string>;
  private readonly throwOnBlocked: boolean;

  constructor(config: VariableResolverConfig = {}) {
    this.maxDepth = config.maxDepth ?? MAX_TRAVERSAL_DEPTH;
    this.throwOnBlocked = config.throwOnBlocked ?? false;
    
    // Combine default dangerous keys with any additional ones
    this.blockedKeys = new Set([
      ...DANGEROUS_KEYS,
      ...(config.additionalBlockedKeys || []),
    ]);
  }

  /**
   * Safely retrieves a nested value from an object using dot notation
   * 
   * @param obj - Object to traverse
   * @param path - Dot-separated path (e.g., "user.profile.email")
   * @returns Value at the specified path, or undefined if not found or blocked
   * @throws Error if throwOnBlocked is true and a blocked key is accessed
   */
  getNestedValue(obj: any, path: string): any {
    if (!path || obj === null || obj === undefined) {
      return obj;
    }

    // Validate path doesn't contain blocked keys
    const keys = path.split('.');
    for (const key of keys) {
      if (this.blockedKeys.has(key)) {
        if (this.throwOnBlocked) {
          throw new Error(`Access to blocked key '${key}' is not allowed`);
        }
        return undefined;
      }
    }

    // Validate depth
    if (keys.length > this.maxDepth) {
      if (this.throwOnBlocked) {
        throw new Error(`Path depth exceeds maximum allowed depth of ${this.maxDepth}`);
      }
      return undefined;
    }

    // Safely traverse the object
    let current = obj;
    for (const key of keys) {
      // Additional safety check at each level
      if (current === null || current === undefined) {
        return undefined;
      }

      // Special handling for array properties like 'length'
      if (Array.isArray(current)) {
        if (key === 'length') {
          return current.length;
        }
        // Allow numeric index access on arrays
        const numIndex = parseInt(key, 10);
        if (!isNaN(numIndex) && numIndex >= 0 && numIndex < current.length) {
          current = current[numIndex];
          continue;
        }
      }

      // Only access own properties, not inherited ones
      if (typeof current === 'object' && !Object.prototype.hasOwnProperty.call(current, key)) {
        return undefined;
      }

      current = current[key];
    }

    return current;
  }

  /**
   * Resolves variables in a configuration object
   * 
   * @param config - Configuration with variable placeholders
   * @param variables - Available workflow variables
   * @param results - Results from previously executed nodes
   * @returns Resolved configuration with variables substituted
   */
  resolveVariables(
    config: Record<string, any>,
    variables: Record<string, any>,
    results: Record<string, any>
  ): Record<string, any> {
    const resolved: Record<string, any> = {};

    for (const [key, value] of Object.entries(config)) {
      resolved[key] = this.resolveValue(value, variables, results);
    }

    return resolved;
  }

  /**
   * Resolves a single value that may contain variable placeholders
   * 
   * @param value - Value that may contain variable placeholders
   * @param variables - Available workflow variables
   * @param results - Results from previously executed nodes
   * @returns Resolved value with variables substituted
   */
  resolveValue(value: any, variables: Record<string, any>, results: Record<string, any>): any {
    if (typeof value === 'string') {
      // Check if the entire string is just a single variable reference
      const singleVarMatch = value.match(/^\{\{([^}]+)\}\}$/);
      if (singleVarMatch) {
        return this.resolveSingleVariable(singleVarMatch[1].trim(), variables, results);
      }

      // Replace variable references in string (for partial replacements)
      return value.replace(/\{\{([^}]+)\}\}/g, (match, varName) => {
        const resolved = this.resolveSingleVariable(varName.trim(), variables, results);
        if (resolved === undefined) {
          return match; // Return original if not found
        }
        // Convert to string for partial replacement
        return typeof resolved === 'object' ? JSON.stringify(resolved) : String(resolved);
      });
    } else if (Array.isArray(value)) {
      return value.map(item => this.resolveValue(item, variables, results));
    } else if (typeof value === 'object' && value !== null) {
      const resolved: Record<string, any> = {};
      for (const [k, v] of Object.entries(value)) {
        resolved[k] = this.resolveValue(v, variables, results);
      }
      return resolved;
    }

    return value;
  }

  /**
   * Resolves a single variable reference
   * 
   * @param varName - Variable name or path
   * @param variables - Available workflow variables
   * @param results - Results from previously executed nodes
   * @returns Resolved value or undefined if not found
   * @private
   */
  private resolveSingleVariable(
    varName: string,
    variables: Record<string, any>,
    results: Record<string, any>
  ): any {
    // Check if it's a result reference (e.g., "node_id.data")
    if (varName.includes('.')) {
      const [firstPart, ...pathParts] = varName.split('.');
      const path = pathParts.join('.');

      // Try to resolve from results first
      if (results[firstPart]) {
        const nodeResult = results[firstPart];
        
        // Handle special result properties
        if (path === 'data' && nodeResult.data !== undefined) {
          // Check for HTTP-like result structure
          if (this.isHttpRequestResult(nodeResult.data)) {
            return nodeResult.data.data;
          }
          return nodeResult.data;
        }
        if (path === 'success') {
          return nodeResult.success;
        }
        if (path === 'error') {
          return nodeResult.error;
        }

        // Handle nested paths in result data
        if (nodeResult.data && path.startsWith('data.')) {
          const nestedPath = path.replace('data.', '');
          return this.getNestedValue(nodeResult.data, nestedPath);
        }

        // Handle direct path in result data
        return this.getNestedValue(nodeResult.data, path);
      }

      // Try to resolve from variables with nested path
      return this.getNestedValue(variables, varName);
    }

    // Check if it's a direct node reference
    if (results[varName]) {
      const nodeResult = results[varName];
      // For successful node results, return the data directly
      if (nodeResult.success && nodeResult.data !== undefined) {
        return nodeResult.data;
      }
      // For failed results, return the whole result object
      return nodeResult;
    }

    // Check variables
    if (variables[varName] !== undefined) {
      return variables[varName];
    }

    return undefined;
  }

  /**
   * Checks if a result object has the structure of an HTTP request response
   * 
   * @param resultData - The result data to check
   * @returns True if this looks like an HTTP request result
   * @private
   */
  private isHttpRequestResult(resultData: any): boolean {
    return (
      typeof resultData === 'object' &&
      resultData !== null &&
      'status' in resultData &&
      'statusText' in resultData &&
      'headers' in resultData &&
      'data' in resultData &&
      typeof resultData.status === 'number'
    );
  }

  /**
   * Validates that a path is safe to access
   * 
   * @param path - Path to validate
   * @returns True if the path is safe
   */
  isPathSafe(path: string): boolean {
    const keys = path.split('.');
    
    // Check for blocked keys
    for (const key of keys) {
      if (this.blockedKeys.has(key)) {
        return false;
      }
    }

    // Check depth
    if (keys.length > this.maxDepth) {
      return false;
    }

    return true;
  }
}

/**
 * Default instance with standard configuration
 */
export const defaultVariableResolver: VariableResolver = new VariableResolver();

/**
 * Convenience function for safe nested value access
 */
export function getNestedValue(obj: any, path: string): any {
  return defaultVariableResolver.getNestedValue(obj, path);
}

/**
 * Convenience function for variable resolution
 */
export function resolveVariables(
  config: Record<string, any>,
  variables: Record<string, any>,
  results: Record<string, any>
): Record<string, any> {
  return defaultVariableResolver.resolveVariables(config, variables, results);
}
