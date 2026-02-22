import { FlattenedSign, flattenedVerify, importPKCS8, importSPKI } from 'jose';
import canonicalize from 'canonicalize';
import type { AgentCard } from '@a2a-js/sdk';

/**
 * Signs an AgentCard using ES256 (ECDSA P-256) JWS with JCS canonicalization.
 *
 * Per A2A v0.3 spec, signatures attach to the `AgentCard.signatures[]` array.
 * JCS (RFC 8785) canonicalization is applied before signing to ensure key ordering
 * differences across implementations don't break verification.
 *
 * Any existing signatures are stripped before canonicalization to avoid circular
 * dependency (the signature itself must not be included in the signed content).
 *
 * @param card - The AgentCard to sign
 * @param privateKeyPem - PKCS#8 PEM-encoded ES256 private key
 * @param keyId - Key identifier placed in the JWS protected header (kid)
 * @returns A new AgentCard with the JWS signature appended to signatures[]
 */
export async function signAgentCard(
  card: AgentCard,
  privateKeyPem: string,
  keyId: string,
): Promise<AgentCard> {
  // Strip existing signatures before canonicalization (avoid circular dependency)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { signatures: _existing, ...cardWithoutSigs } = card as AgentCard & {
    signatures?: unknown;
  };

  const canonicalJson = canonicalize(cardWithoutSigs);
  if (!canonicalJson) throw new Error('Failed to canonicalize AgentCard');

  const privateKey = await importPKCS8(privateKeyPem, 'ES256');
  const payload = new TextEncoder().encode(canonicalJson);

  const jws = await new FlattenedSign(payload)
    .setProtectedHeader({ alg: 'ES256', kid: keyId })
    .sign(privateKey);

  return {
    ...card,
    signatures: [
      ...(card.signatures ?? []),
      { protected: jws.protected!, signature: jws.signature },
    ],
  };
}

/**
 * Verifies an AgentCard's JWS signature using ES256.
 *
 * Canonicalizes the card content (excluding signatures) via JCS (RFC 8785)
 * and checks each entry in signatures[] against the provided public key.
 * Returns true if any signature is valid.
 *
 * @param card - The signed AgentCard to verify
 * @param publicKeyPem - SPKI PEM-encoded ES256 public key
 * @returns true if at least one valid signature found, false otherwise
 */
export async function verifyAgentCard(
  card: AgentCard,
  publicKeyPem: string,
): Promise<boolean> {
  if (!card.signatures?.length) return false;

  const { signatures, ...cardWithoutSigs } = card as AgentCard & {
    signatures?: unknown;
  };
  const canonicalJson = canonicalize(cardWithoutSigs as Record<string, unknown>);
  if (!canonicalJson) return false;

  const publicKey = await importSPKI(publicKeyPem, 'ES256');
  // jose's flattenedVerify requires payload as a base64url string (same encoding
  // that FlattenedSign produces). Reconstruct from canonical JSON.
  const payloadB64url = Buffer.from(canonicalJson).toString('base64url');

  for (const sig of signatures as Array<{ protected: string; signature: string }>) {
    try {
      await flattenedVerify(
        {
          protected: sig.protected,
          signature: sig.signature,
          payload: payloadB64url,
        },
        publicKey,
      );
      return true;
    } catch {
      // Signature didn't match — try next one
    }
  }
  return false;
}
