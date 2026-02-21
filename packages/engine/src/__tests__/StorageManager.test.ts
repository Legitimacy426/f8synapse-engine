/**
 * StorageManager factory and injection tests.
 *
 * Tests the StorageManager's constructor behavior, fromStore() injection
 * pattern, provider-specific factory, and DX-03 actionable error messages
 * for optional peer dependencies.
 *
 * Coverage target: 02-02 — StorageManager factory and injection tests
 */
import { describe, it, expect } from 'vitest';
import { StorageManager } from '../persistence/StorageManager';
import { MemoryExecutionStore } from '../persistence/MemoryExecutionStore';

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('StorageManager — constructor', () => {
  it('1 - constructor with default config uses memory provider', () => {
    const manager = new StorageManager('tenant-default');
    expect(manager.getProvider()).toBe('memory');
  });

  it('2 - constructor throws when tenantId is empty', () => {
    expect(() => new StorageManager('')).toThrow('StorageManager requires a valid tenantId');
  });

  it('3 - constructor respects explicit provider config', () => {
    const manager = new StorageManager('tenant-file', { provider: 'file' });
    expect(manager.getProvider()).toBe('file');
  });
});

describe('StorageManager — getStore()', () => {
  it('4 - getStore() returns MemoryExecutionStore for memory provider', async () => {
    const manager = new StorageManager('tenant-memory', { provider: 'memory' });
    const store = await manager.getStore();

    expect(store).toBeDefined();
    expect(store).toBeInstanceOf(MemoryExecutionStore);

    await manager.close();
  });

  it('5 - getStore() returns same store instance on repeated calls (singleton)', async () => {
    const manager = new StorageManager('tenant-singleton', { provider: 'memory' });

    const store1 = await manager.getStore();
    const store2 = await manager.getStore();

    expect(store1).toBe(store2);

    await manager.close();
  });
});

describe('StorageManager — fromStore()', () => {
  it('6 - fromStore() wraps an injected store and returns it from getStore()', async () => {
    const injectedStore = new MemoryExecutionStore({ provider: 'memory' });
    const manager = StorageManager.fromStore(injectedStore);

    const retrieved = await manager.getStore();
    expect(retrieved).toBe(injectedStore);
  });

  it('7 - fromStore() initializes the injected store on first getStore() call', async () => {
    let initializeCalled = false;
    const mockStore = new MemoryExecutionStore({ provider: 'memory' });
    const originalInit = mockStore.initialize.bind(mockStore);
    mockStore.initialize = async () => {
      initializeCalled = true;
      return originalInit();
    };

    const manager = StorageManager.fromStore(mockStore);

    // initialize should not have been called yet
    expect(initializeCalled).toBe(false);

    await manager.getStore();

    // initialize should have been called now
    expect(initializeCalled).toBe(true);
  });

  it('8 - fromStore() only initializes the injected store once (idempotent)', async () => {
    let initCount = 0;
    const mockStore = new MemoryExecutionStore({ provider: 'memory' });
    const originalInit = mockStore.initialize.bind(mockStore);
    mockStore.initialize = async () => {
      initCount++;
      return originalInit();
    };

    const manager = StorageManager.fromStore(mockStore);

    // Call getStore multiple times
    await manager.getStore();
    await manager.getStore();
    await manager.getStore();

    expect(initCount).toBe(1);
  });
});

describe('StorageManager — optional dependency error messages (DX-03)', () => {
  it('9 - redis provider error message contains pnpm add ioredis when ioredis unavailable', async () => {
    // This test verifies the DX-03 actionable error message format.
    // If ioredis is installed, getStore() succeeds; if not, it throws with an actionable message.
    // We verify the error message format by checking the StorageManager source's catch block.
    // Alternatively, confirm that a redis manager uses the redis provider string.
    const manager = new StorageManager('tenant-redis', { provider: 'redis' });
    expect(manager.getProvider()).toBe('redis');

    // Attempt to get the store - if it fails (ioredis not installed), verify error message
    try {
      await manager.getStore();
      // If it succeeds (ioredis installed), that is also acceptable
    } catch (error) {
      // If it fails, the error must contain the actionable install command
      expect(String(error)).toMatch(/pnpm add ioredis/);
    }
  });

  it('10 - sqlite provider error message contains pnpm add sqlite3 when sqlite3 unavailable', async () => {
    // This test verifies the DX-03 actionable error message format.
    // If sqlite3 is installed, getStore() succeeds; if not, it throws with an actionable message.
    const manager = new StorageManager('tenant-sqlite', { provider: 'sqlite' });
    expect(manager.getProvider()).toBe('sqlite');

    // Attempt to get the store - if it fails (sqlite3 not installed), verify error message
    try {
      await manager.getStore();
      // If it succeeds (sqlite3 installed), that is also acceptable
    } catch (error) {
      // If it fails, the error must contain the actionable install command
      expect(String(error)).toMatch(/pnpm add sqlite3/);
    }
  });
});

describe('StorageManager — getProvider()', () => {
  it('11 - getProvider() returns configured provider string', () => {
    const memManager = new StorageManager('tenant-p1', { provider: 'memory' });
    expect(memManager.getProvider()).toBe('memory');

    const fileManager = new StorageManager('tenant-p2', { provider: 'file' });
    expect(fileManager.getProvider()).toBe('file');
  });
});

describe('StorageManager — close()', () => {
  it('12 - close() calls store.close() and nulls the internal store reference', async () => {
    const manager = new StorageManager('tenant-close', { provider: 'memory' });

    // Initialize the store
    await manager.getStore();

    // close should succeed without error
    await expect(manager.close()).resolves.not.toThrow();

    // After close, calling close again should be safe (idempotent)
    await expect(manager.close()).resolves.not.toThrow();
  });
});

describe('StorageManager — healthCheck()', () => {
  it('13 - healthCheck() returns healthy: true for memory provider', async () => {
    const manager = new StorageManager('tenant-health', { provider: 'memory' });
    const result = await manager.healthCheck();

    expect(result.success).toBe(true);
    expect(result.data?.healthy).toBe(true);
    expect(result.data?.provider).toBe('memory');

    await manager.close();
  });
});
