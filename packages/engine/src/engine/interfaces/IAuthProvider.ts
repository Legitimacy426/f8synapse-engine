/**
 * Auth provider port contract.
 * Resolves user identity and validates tenant membership.
 * Implementations are provided by the app layer (e.g., Clerk, Convex Auth).
 */
export interface IAuthProvider {
  /**
   * Resolves a user identifier from an authentication token.
   * @param token - The bearer or session token to validate
   * @returns Promise resolving to user ID string, or null if token is invalid or expired
   */
  getUserId(token: string): Promise<string | null>;

  /**
   * Checks whether the given user belongs to the specified tenant.
   * @param userId - The user identifier returned by getUserId
   * @param tenantId - The tenant identifier to check membership against
   * @returns Promise resolving to true if the user is a member of the tenant
   */
  validateTenant(userId: string, tenantId: string): Promise<boolean>;
}
