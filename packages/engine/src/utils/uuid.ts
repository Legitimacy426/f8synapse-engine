import { randomUUID } from 'node:crypto';
import { UUID } from '../types/common';

/**
 * Generate a cryptographically secure UUID v4
 */
export function generateUUID(): UUID {
  return randomUUID() as UUID;
}

/**
 * Validate if a string is a valid UUID
 */
export function isValidUUID(uuid: string): boolean {
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  return uuidRegex.test(uuid);
}

/**
 * Generate a short UUID (8 characters)
 */
export function generateShortUUID(): string {
  return generateUUID().substring(0, 8);
}
