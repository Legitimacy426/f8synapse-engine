// Basic validation utilities for the workflow system

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings?: string[];
}

export function validateObject(
  obj: any,
  requiredFields: string[]
): ValidationResult {
  const errors: string[] = [];
  
  if (!obj || typeof obj !== 'object') {
    errors.push('Object is required');
    return { valid: false, errors };
  }

  requiredFields.forEach(field => {
    if (!(field in obj)) {
      errors.push(`Missing required field: ${field}`);
    }
  });

  return {
    valid: errors.length === 0,
    errors
  };
}

export function validateArray(
  arr: any,
  minLength?: number,
  maxLength?: number
): ValidationResult {
  const errors: string[] = [];
  
  if (!Array.isArray(arr)) {
    errors.push('Value must be an array');
    return { valid: false, errors };
  }

  if (minLength !== undefined && arr.length < minLength) {
    errors.push(`Array must have at least ${minLength} items`);
  }

  if (maxLength !== undefined && arr.length > maxLength) {
    errors.push(`Array must have at most ${maxLength} items`);
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

export function validateString(
  str: any,
  minLength?: number,
  maxLength?: number
): ValidationResult {
  const errors: string[] = [];
  
  if (typeof str !== 'string') {
    errors.push('Value must be a string');
    return { valid: false, errors };
  }

  if (minLength !== undefined && str.length < minLength) {
    errors.push(`String must be at least ${minLength} characters long`);
  }

  if (maxLength !== undefined && str.length > maxLength) {
    errors.push(`String must be at most ${maxLength} characters long`);
  }

  return {
    valid: errors.length === 0,
    errors
  };
}
