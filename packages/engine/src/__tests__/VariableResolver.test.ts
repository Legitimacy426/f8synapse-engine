import { describe, it, expect } from 'vitest';
import { VariableResolver } from '../utils/VariableResolver';

describe('VariableResolver', () => {
  // ──────────────────────────────────────────────
  // 1. getNestedValue – basic access
  // ──────────────────────────────────────────────

  describe('getNestedValue basic access', () => {
    const resolver = new VariableResolver();

    it('should access a top-level key', () => {
      expect(resolver.getNestedValue({ name: 'Alice' }, 'name')).toBe('Alice');
    });

    it('should access deeply nested values (3+ levels)', () => {
      const obj = { a: { b: { c: { d: 'deep' } } } };
      expect(resolver.getNestedValue(obj, 'a.b.c.d')).toBe('deep');
    });

    it('should return null when obj is null', () => {
      expect(resolver.getNestedValue(null, 'foo')).toBeNull();
    });

    it('should return undefined when obj is undefined', () => {
      expect(resolver.getNestedValue(undefined, 'foo')).toBeUndefined();
    });

    it('should return the obj when path is empty', () => {
      const obj = { a: 1 };
      expect(resolver.getNestedValue(obj, '')).toEqual({ a: 1 });
    });

    it('should access an array element by numeric index', () => {
      const obj = { items: [10, 20, 30] };
      expect(resolver.getNestedValue(obj, 'items.1')).toBe(20);
    });

    it('should access .length on an array', () => {
      const obj = { items: [10, 20, 30] };
      expect(resolver.getNestedValue(obj, 'items.length')).toBe(3);
    });

    it('should return undefined for out-of-bounds array index', () => {
      const obj = { items: [10, 20] };
      expect(resolver.getNestedValue(obj, 'items.5')).toBeUndefined();
    });
  });

  // ──────────────────────────────────────────────
  // 2. Prototype pollution protection
  // ──────────────────────────────────────────────

  describe('prototype pollution protection', () => {
    const resolver = new VariableResolver();
    const obj = { a: 1 };

    it('should block __proto__', () => {
      expect(resolver.getNestedValue(obj, '__proto__')).toBeUndefined();
    });

    it('should block constructor', () => {
      expect(resolver.getNestedValue(obj, 'constructor')).toBeUndefined();
    });

    it('should block prototype', () => {
      expect(resolver.getNestedValue(obj, 'prototype')).toBeUndefined();
    });

    it('should block __defineGetter__', () => {
      expect(resolver.getNestedValue(obj, '__defineGetter__')).toBeUndefined();
    });

    it('should block __defineSetter__', () => {
      expect(resolver.getNestedValue(obj, '__defineSetter__')).toBeUndefined();
    });

    it('should block __lookupGetter__', () => {
      expect(resolver.getNestedValue(obj, '__lookupGetter__')).toBeUndefined();
    });

    it('should block __lookupSetter__', () => {
      expect(resolver.getNestedValue(obj, '__lookupSetter__')).toBeUndefined();
    });
  });

  // ──────────────────────────────────────────────
  // 3. Max depth enforcement
  // ──────────────────────────────────────────────

  describe('max depth enforcement', () => {
    const resolver = new VariableResolver(); // default maxDepth = 10

    it('should return undefined for a path with 11 segments', () => {
      // Build a deeply nested object with 11 levels
      const path = 'a.b.c.d.e.f.g.h.i.j.k';
      expect(path.split('.').length).toBe(11);

      let obj: any = { k: 'found' };
      for (const key of 'j.i.h.g.f.e.d.c.b.a'.split('.')) {
        obj = { [key]: obj };
      }

      expect(resolver.getNestedValue(obj, path)).toBeUndefined();
    });

    it('should resolve a path with exactly 10 segments', () => {
      const path = 'a.b.c.d.e.f.g.h.i.j';
      expect(path.split('.').length).toBe(10);

      let obj: any = { j: 'found' };
      for (const key of 'i.h.g.f.e.d.c.b.a'.split('.')) {
        obj = { [key]: obj };
      }

      expect(resolver.getNestedValue(obj, path)).toBe('found');
    });
  });

  // ──────────────────────────────────────────────
  // 4. throwOnBlocked mode
  // ──────────────────────────────────────────────

  describe('throwOnBlocked mode', () => {
    const resolver = new VariableResolver({ throwOnBlocked: true });

    it('should throw on blocked key access', () => {
      expect(() => resolver.getNestedValue({ a: 1 }, '__proto__')).toThrow(
        "Access to blocked key '__proto__' is not allowed"
      );
    });

    it('should throw on path exceeding max depth', () => {
      const path = 'a.b.c.d.e.f.g.h.i.j.k';
      expect(() => resolver.getNestedValue({}, path)).toThrow(
        'Path depth exceeds maximum allowed depth of 10'
      );
    });
  });

  // ──────────────────────────────────────────────
  // 5. additionalBlockedKeys
  // ──────────────────────────────────────────────

  describe('additionalBlockedKeys', () => {
    it('should block custom keys and return undefined', () => {
      const resolver = new VariableResolver({ additionalBlockedKeys: ['secret'] });
      const obj = { secret: 'password123', name: 'Alice' };

      expect(resolver.getNestedValue(obj, 'secret')).toBeUndefined();
      expect(resolver.getNestedValue(obj, 'name')).toBe('Alice');
    });
  });

  // ──────────────────────────────────────────────
  // 6. resolveValue (via VariableResolver instance)
  // ──────────────────────────────────────────────

  describe('resolveValue', () => {
    const resolver = new VariableResolver();

    it('should return native type for whole-string variable (object)', () => {
      const variables = { user: { id: 1, name: 'Alice' } };
      const result = resolver.resolveValue('{{user}}', variables, {});
      expect(result).toEqual({ id: 1, name: 'Alice' });
    });

    it('should return native type for whole-string variable (number)', () => {
      const variables = { count: 42 };
      const result = resolver.resolveValue('{{count}}', variables, {});
      expect(result).toBe(42);
    });

    it('should perform string interpolation for embedded variables', () => {
      const variables = { name: 'Alice' };
      const result = resolver.resolveValue('Hello {{name}}', variables, {});
      expect(result).toBe('Hello Alice');
    });

    it('should JSON.stringify objects in embedded context', () => {
      const variables = { user: { id: 1 } };
      const result = resolver.resolveValue('User: {{user}}', variables, {});
      expect(result).toBe('User: {"id":1}');
    });

    it('should resolve {{node.data}} to node result data', () => {
      const results = { myNode: { success: true, data: { value: 99 } } };
      const result = resolver.resolveValue('{{myNode.data}}', {}, results);
      expect(result).toEqual({ value: 99 });
    });

    it('should resolve {{node.output}} as an alias for .data (via getNestedValue on data)', () => {
      const results = { myNode: { success: true, data: { output: 'hello' } } };
      const result = resolver.resolveValue('{{myNode.output}}', {}, results);
      expect(result).toBe('hello');
    });

    it('should resolve {{node.success}} to boolean', () => {
      const results = { myNode: { success: true, data: {} } };
      const result = resolver.resolveValue('{{myNode.success}}', {}, results);
      expect(result).toBe(true);
    });

    it('should resolve {{node.error}} to error string', () => {
      const results = { myNode: { success: false, error: 'Something failed' } };
      const result = resolver.resolveValue('{{myNode.error}}', {}, results);
      expect(result).toBe('Something failed');
    });

    it('should return undefined for unknown whole-string variables', () => {
      const result = resolver.resolveValue('{{unknown}}', {}, {});
      expect(result).toBeUndefined();
    });

    it('should preserve unresolved variables in embedded strings', () => {
      const result = resolver.resolveValue('Hello {{unknown}}!', {}, {});
      expect(result).toBe('Hello {{unknown}}!');
    });

    it('should recursively resolve arrays', () => {
      const variables = { x: 10, y: 20 };
      const result = resolver.resolveValue(['{{x}}', '{{y}}', 'static'], variables, {});
      expect(result).toEqual([10, 20, 'static']);
    });

    it('should recursively resolve nested objects', () => {
      const variables = { greeting: 'Hello' };
      const result = resolver.resolveValue(
        { msg: '{{greeting}}', nested: { val: '{{greeting}}' } },
        variables,
        {}
      );
      expect(result).toEqual({ msg: 'Hello', nested: { val: 'Hello' } });
    });

    it('should pass through non-string/array/object values unchanged', () => {
      expect(resolver.resolveValue(42, {}, {})).toBe(42);
      expect(resolver.resolveValue(true, {}, {})).toBe(true);
      expect(resolver.resolveValue(null, {}, {})).toBeNull();
    });
  });
});
