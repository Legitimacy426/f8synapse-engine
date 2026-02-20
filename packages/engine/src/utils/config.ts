import { Environment, Configuration } from '../types/common';

/**
 * Configuration manager for the application
 */
export class ConfigManager {
  private static instance: ConfigManager;
  private config: Configuration = {};
  private environment: Environment = 'development';

  private constructor() {
    this.loadEnvironmentConfig();
  }

  static getInstance(): ConfigManager {
    if (!ConfigManager.instance) {
      ConfigManager.instance = new ConfigManager();
    }
    return ConfigManager.instance;
  }

  private loadEnvironmentConfig(): void {
    // Load from environment variables
    this.environment = (process.env.NODE_ENV as Environment) || 'development';
    
    // Set default configuration based on environment
    this.config = {
      environment: this.environment,
      debug: this.environment === 'development',
      port: parseInt(process.env.PORT || '3000'),
      logLevel: process.env.LOG_LEVEL || 'info',
      ...this.config
    };
  }

  get<T = any>(key: string, defaultValue?: T): T | undefined {
    const value = this.getNestedValue(this.config, key);
    return value !== undefined ? value : defaultValue;
  }

  set(key: string, value: any): void {
    this.setNestedValue(this.config, key, value);
  }

  has(key: string): boolean {
    return this.getNestedValue(this.config, key) !== undefined;
  }

  getAll(): Configuration {
    return { ...this.config };
  }

  merge(newConfig: Configuration): void {
    this.config = { ...this.config, ...newConfig };
  }

  getEnvironment(): Environment {
    return this.environment;
  }

  isDevelopment(): boolean {
    return this.environment === 'development';
  }

  isProduction(): boolean {
    return this.environment === 'production';
  }

  private getNestedValue(obj: any, path: string): any {
    return path.split('.').reduce((current, key) => current?.[key], obj);
  }

  private setNestedValue(obj: any, path: string, value: any): void {
    const keys = path.split('.');
    const lastKey = keys.pop();
    const target = keys.reduce((current, key) => {
      if (!(key in current)) current[key] = {};
      return current[key];
    }, obj);
    
    if (lastKey) {
      target[lastKey] = value;
    }
  }
}

// Export singleton instance
export const config: ConfigManager = ConfigManager.getInstance();

/**
 * Load configuration from file
 */
export function loadConfigFromFile(filePath: string): Configuration {
  try {
    // This would typically use fs.readFileSync in a Node.js environment
    // For now, return empty config as placeholder
    return {};
  } catch (error) {
    console.warn(`Failed to load config from ${filePath}:`, error);
    return {};
  }
}

/**
 * Validate required configuration keys
 */
export function validateRequiredConfig(requiredKeys: string[]): string[] {
  const missing: string[] = [];
  
  for (const key of requiredKeys) {
    if (!config.has(key)) {
      missing.push(key);
    }
  }
  
  return missing;
}
