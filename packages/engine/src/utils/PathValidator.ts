/**
 * PathValidator - Secure file path validation and sanitization
 * 
 * Provides protection against:
 * - Path traversal attacks (../../etc/passwd)
 * - Absolute path injection
 * - Null byte injection
 * - Symbolic link attacks
 * 

 */

import * as path from 'path';
import { existsSync, lstatSync } from 'fs';

/**
 * Path validation configuration
 */
export interface PathValidatorConfig {
  /** Base directory that all paths must be contained within */
  baseDir: string;
  /** Whether to allow symbolic links */
  allowSymlinks?: boolean;
  /** Maximum path length */
  maxPathLength?: number;
  /** Allowed file extensions (empty = allow all) */
  allowedExtensions?: string[];
  /** Blocked filename patterns (regex) */
  blockedPatterns?: RegExp[];
}

/**
 * Result of path validation
 */
export interface PathValidationResult {
  /** Whether the path is valid */
  valid: boolean;
  /** Sanitized/normalized path (only if valid) */
  sanitizedPath?: string;
  /** Error message (only if invalid) */
  error?: string;
}

/**
 * Secure path validator class
 */
export class PathValidator {
  private readonly baseDir: string;
  private readonly allowSymlinks: boolean;
  private readonly maxPathLength: number;
  private readonly allowedExtensions: Set<string>;
  private readonly blockedPatterns: RegExp[];

  constructor(config: PathValidatorConfig) {
    // Normalize and resolve base directory
    this.baseDir = path.resolve(config.baseDir);
    this.allowSymlinks = config.allowSymlinks ?? false;
    this.maxPathLength = config.maxPathLength ?? 4096;
    this.allowedExtensions = new Set(config.allowedExtensions || []);
    this.blockedPatterns = config.blockedPatterns || [];

    // Verify base directory exists
    if (!existsSync(this.baseDir)) {
      throw new Error(`Base directory does not exist: ${this.baseDir}`);
    }
  }

  /**
   * Validates and sanitizes a file path
   * 
   * @param filePath - Path to validate (can be relative or absolute)
   * @param options - Additional validation options
   * @returns Validation result with sanitized path or error
   */
  validate(
    filePath: string,
    options: {
      /** Whether the file must exist */
      mustExist?: boolean;
      /** Whether the path must be a file (vs directory) */
      mustBeFile?: boolean;
      /** Whether the path must be a directory (vs file) */
      mustBeDirectory?: boolean;
    } = {}
  ): PathValidationResult {
    try {
      // Check for null bytes
      if (filePath.includes('\0')) {
        return {
          valid: false,
          error: 'Path contains null bytes',
        };
      }

      // Check path length
      if (filePath.length > this.maxPathLength) {
        return {
          valid: false,
          error: `Path length exceeds maximum of ${this.maxPathLength} characters`,
        };
      }

      // Sanitize and normalize the path
      const sanitized = this.sanitizePath(filePath);

      // Resolve to absolute path
      const absolutePath = path.resolve(this.baseDir, sanitized);

      // Check if path is within base directory (prevents traversal)
      if (!this.isWithinBaseDir(absolutePath)) {
        return {
          valid: false,
          error: 'Path is outside allowed base directory',
        };
      }

      // Check blocked patterns
      const filename = path.basename(absolutePath);
      for (const pattern of this.blockedPatterns) {
        if (pattern.test(filename)) {
          return {
            valid: false,
            error: `Filename matches blocked pattern: ${pattern}`,
          };
        }
      }

      // Check file extension if restrictions are in place
      if (this.allowedExtensions.size > 0) {
        const ext = path.extname(absolutePath).toLowerCase();
        if (!this.allowedExtensions.has(ext)) {
          return {
            valid: false,
            error: `File extension '${ext}' is not allowed`,
          };
        }
      }

      // Check existence if required
      if (options.mustExist && !existsSync(absolutePath)) {
        return {
          valid: false,
          error: 'Path does not exist',
        };
      }

      // If path exists, perform additional checks
      if (existsSync(absolutePath)) {
        const stats = lstatSync(absolutePath);

        // Check symlink policy
        if (stats.isSymbolicLink() && !this.allowSymlinks) {
          return {
            valid: false,
            error: 'Symbolic links are not allowed',
          };
        }

        // Check file vs directory requirements
        if (options.mustBeFile && !stats.isFile()) {
          return {
            valid: false,
            error: 'Path must be a file',
          };
        }

        if (options.mustBeDirectory && !stats.isDirectory()) {
          return {
            valid: false,
            error: 'Path must be a directory',
          };
        }
      }

      return {
        valid: true,
        sanitizedPath: absolutePath,
      };
    } catch (error) {
      return {
        valid: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Sanitizes a path by removing dangerous characters and patterns
   * 
   * @param filePath - Path to sanitize
   * @returns Sanitized path
   * @private
   */
  private sanitizePath(filePath: string): string {
    // Normalize path separators
    let sanitized = filePath.replace(/\\/g, '/');

    // Remove any leading slashes to prevent absolute path injection
    sanitized = sanitized.replace(/^\/+/, '');

    // Normalize the path (removes .., ., and redundant separators)
    sanitized = path.normalize(sanitized);

    return sanitized;
  }

  /**
   * Checks if a path is within the base directory
   * 
   * @param absolutePath - Absolute path to check
   * @returns True if path is within base directory
   * @private
   */
  private isWithinBaseDir(absolutePath: string): boolean {
    const relative = path.relative(this.baseDir, absolutePath);

    // If relative path starts with '..' or is absolute, it's outside base dir
    return (
      relative.length > 0 &&
      !relative.startsWith('..') &&
      !path.isAbsolute(relative)
    );
  }

  /**
   * Gets the base directory
   */
  getBaseDir(): string {
    return this.baseDir;
  }

  /**
   * Validates and returns a safe path, throwing on validation failure
   * 
   * @param filePath - Path to validate
   * @param options - Validation options
   * @returns Sanitized absolute path
   * @throws Error if validation fails
   */
  validateOrThrow(
    filePath: string,
    options?: {
      mustExist?: boolean;
      mustBeFile?: boolean;
      mustBeDirectory?: boolean;
    }
  ): string {
    const result = this.validate(filePath, options);
    if (!result.valid) {
      throw new Error(`Path validation failed: ${result.error}`);
    }
    return result.sanitizedPath!;
  }

  /**
   * Safely joins paths, ensuring result is within base directory
   * 
   * @param paths - Path segments to join
   * @returns Validation result with joined path
   */
  safeJoin(...paths: string[]): PathValidationResult {
    try {
      const joined = path.join(...paths);
      return this.validate(joined);
    } catch (error) {
      return {
        valid: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}

/**
 * Creates a path validator for a specific directory
 * 
 * @param baseDir - Base directory for validation
 * @param options - Additional configuration options
 * @returns PathValidator instance
 */
export function createPathValidator(
  baseDir: string,
  options?: Omit<PathValidatorConfig, 'baseDir'>
): PathValidator {
  return new PathValidator({
    baseDir,
    ...options,
  });
}

/**
 * Quick validation function for simple use cases
 * 
 * @param filePath - Path to validate
 * @param baseDir - Base directory to validate against
 * @returns True if path is safe
 */
export function isPathSafe(filePath: string, baseDir: string): boolean {
  try {
    const validator = new PathValidator({ baseDir });
    const result = validator.validate(filePath);
    return result.valid;
  } catch {
    return false;
  }
}

/**
 * Extracts a safe filename from a full path
 * 
 * @param filePath - Full file path
 * @returns Safe filename (basename only)
 */
export function safeBasename(filePath: string): string {
  // Remove any path separators and get just the filename
  const basename = path.basename(filePath);

  // Remove any null bytes
  return basename.replace(/\0/g, '');
}
