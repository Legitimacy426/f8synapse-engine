import { describe, it, expect, beforeAll } from 'vitest';
import { generateKeyPair, exportPKCS8, exportSPKI } from 'jose';
import type { AgentCard } from '@a2a-js/sdk';
import { signAgentCard, verifyAgentCard } from '../AgentCardSigner';

// Minimal valid AgentCard for tests
const testCard: AgentCard = {
  name: 'test-agent',
  description: 'Test agent for signing',
  protocolVersion: '0.3.0',
  version: '0.1.0',
  url: 'http://localhost:4000/a2a/jsonrpc',
  preferredTransport: 'JSONRPC',
  capabilities: { streaming: false, pushNotifications: false },
  defaultInputModes: ['text'],
  defaultOutputModes: ['text'],
  skills: [],
};

let privateKeyPem: string;
let publicKeyPem: string;

beforeAll(async () => {
  // extractable: true is required for exportPKCS8/exportSPKI (Web Crypto API)
  const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true });
  privateKeyPem = await exportPKCS8(privateKey);
  publicKeyPem = await exportSPKI(publicKey);
});

describe('signAgentCard', () => {
  it('returns card with non-empty signatures array', async () => {
    const signed = await signAgentCard(testCard, privateKeyPem, 'key-1');
    expect(signed.signatures).toBeDefined();
    expect(Array.isArray(signed.signatures)).toBe(true);
    expect(signed.signatures!.length).toBeGreaterThanOrEqual(1);
  });

  it('signature has protected and signature fields', async () => {
    const signed = await signAgentCard(testCard, privateKeyPem, 'key-1');
    const sig = signed.signatures![0];
    expect(typeof sig.protected).toBe('string');
    expect(sig.protected.length).toBeGreaterThan(0);
    expect(typeof sig.signature).toBe('string');
    expect(sig.signature.length).toBeGreaterThan(0);
  });

  it('strips existing signatures before canonicalization', async () => {
    // Sign once to get a card with signatures
    const firstSigned = await signAgentCard(testCard, privateKeyPem, 'key-1');
    // Sign again — should produce a valid signature (no circular dependency)
    const secondSigned = await signAgentCard(firstSigned, privateKeyPem, 'key-2');
    // The second card should have 2 signatures (existing + new)
    expect(secondSigned.signatures!.length).toBe(2);
    // Verify with public key — should still work (stripping is done before signing)
    const valid = await verifyAgentCard(secondSigned, publicKeyPem);
    expect(valid).toBe(true);
  });
});

describe('verifyAgentCard', () => {
  it('returns true for validly signed card', async () => {
    const signed = await signAgentCard(testCard, privateKeyPem, 'key-1');
    const result = await verifyAgentCard(signed, publicKeyPem);
    expect(result).toBe(true);
  });

  it('returns false for unsigned card (no signatures field)', async () => {
    const result = await verifyAgentCard(testCard, publicKeyPem);
    expect(result).toBe(false);
  });

  it('returns false for card with empty signatures array', async () => {
    const cardWithEmpty: AgentCard = { ...testCard, signatures: [] };
    const result = await verifyAgentCard(cardWithEmpty, publicKeyPem);
    expect(result).toBe(false);
  });

  it('returns false for tampered card', async () => {
    const signed = await signAgentCard(testCard, privateKeyPem, 'key-1');
    // Tamper: change the name after signing
    const tampered: AgentCard = { ...signed, name: 'evil-agent' };
    const result = await verifyAgentCard(tampered, publicKeyPem);
    expect(result).toBe(false);
  });
});

describe('JCS canonicalization', () => {
  it('canonicalization ensures key order independence', async () => {
    // Create two objects with same data but different key insertion order
    const card1: AgentCard = {
      name: 'test-agent',
      description: 'Test agent for signing',
      url: 'http://localhost:4000/a2a/jsonrpc',
      protocolVersion: '0.3.0',
      version: '0.1.0',
      preferredTransport: 'JSONRPC',
      capabilities: { streaming: false, pushNotifications: false },
      defaultInputModes: ['text'],
      defaultOutputModes: ['text'],
      skills: [],
    };

    // Different key insertion order using Object.assign
    const card2: AgentCard = Object.assign(
      {},
      {
        url: 'http://localhost:4000/a2a/jsonrpc',
        version: '0.1.0',
        name: 'test-agent',
        skills: [],
        defaultOutputModes: ['text'],
        defaultInputModes: ['text'],
        capabilities: { pushNotifications: false, streaming: false },
        preferredTransport: 'JSONRPC' as const,
        description: 'Test agent for signing',
        protocolVersion: '0.3.0',
      },
    );

    // Sign card1 and verify card2 (same data, different key order) — both should work
    const signed1 = await signAgentCard(card1, privateKeyPem, 'key-1');
    const signed2 = await signAgentCard(card2, privateKeyPem, 'key-1');

    // Both should be verifiable
    const valid1 = await verifyAgentCard(signed1, publicKeyPem);
    const valid2 = await verifyAgentCard(signed2, publicKeyPem);
    expect(valid1).toBe(true);
    expect(valid2).toBe(true);

    // Cross-verify: sign card1, then manually put its signature on card2 and verify
    // If JCS works correctly, same canonical form => same signature verifies both
    const crossVerify: AgentCard = { ...card2, signatures: signed1.signatures };
    const crossResult = await verifyAgentCard(crossVerify, publicKeyPem);
    expect(crossResult).toBe(true);
  });
});
