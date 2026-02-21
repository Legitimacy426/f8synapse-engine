/**
 * V1 workflow schema detection and migration error utilities.
 *
 * V1 workflows used an array-based nodes structure without an explicit start node.
 * V2 workflows use a Record-based nodes structure with an explicit start node.
 *
 * This utility provides clear error messages for developers who attempt to run
 * V1 workflows, helping them understand the migration path.
 */

/**
 * Detects whether the given input is a V1 workflow definition.
 *
 * V1 indicators:
 * - `nodes` is an Array (V1) rather than a Record<string, NodeDefinition> (V2)
 * - `version` field is missing or equals 1
 * - `start` field is absent (V2 requires it)
 *
 * @param input - Unknown input to check
 * @returns true if the input appears to be a V1 workflow
 */
export function detectV1Workflow(input: unknown): boolean {
  if (typeof input !== 'object' || input === null) {
    return false;
  }

  const workflow = input as Record<string, unknown>;

  // Primary indicator: nodes is an Array in V1, Record in V2
  const hasArrayNodes = Array.isArray(workflow.nodes);

  // Version indicator: missing or === 1 suggests V1
  const hasV1Version = workflow.version === undefined || workflow.version === 1 || workflow.version === '1';

  // V2 requires an explicit start node — its absence suggests V1
  const missingStart = workflow.start === undefined;

  // A workflow is V1 if nodes is an array, OR if version is 1/missing AND start is absent
  return hasArrayNodes || (hasV1Version && missingStart);
}

/**
 * Error thrown when a V1 workflow is submitted to the V2 engine.
 *
 * Provides both human-readable diff-style output and machine-readable
 * JSON Patch operations so tooling can auto-convert V1 to V2.
 */
export class V1MigrationError extends Error {
  /**
   * Diff-style human-readable explanation of V1 vs V2 differences.
   * Shows exactly what needs to change.
   */
  readonly humanReadable: string;

  /**
   * RFC 6902 JSON Patch operations describing the required conversion.
   * Machine-readable so tooling can auto-apply the migration.
   */
  readonly jsonPatch: object[];

  /**
   * Step-by-step migration guide for manual conversion.
   */
  readonly migrationGuide: string;

  constructor(detectedWorkflow?: Record<string, unknown>) {
    const firstNodeId = V1MigrationError.extractFirstNodeId(detectedWorkflow);

    const humanReadable = [
      'V1 (your workflow):',
      '  - nodes: Array<NodeDefinition>     // ordered array',
      '  - version: 1 (or omitted)',
      '  - start: (not present)',
      '',
      'V2 (required format):',
      '  + nodes: Record<string, NodeDefinition>  // keyed by node ID',
      '  + version: 2',
      `  + start: "${firstNodeId || 'nodeId'}"   // explicit start node`,
    ].join('\n');

    const jsonPatch: object[] = [
      { op: 'replace', path: '/version', value: 2 },
      {
        op: 'replace',
        path: '/nodes',
        value: 'Convert Array to Record<nodeId, NodeDefinition> — use each node\'s "id" field as the key',
      },
      {
        op: 'add',
        path: '/start',
        value: firstNodeId || 'First node ID from the array',
      },
    ];

    const migrationGuide = [
      'To migrate your V1 workflow to V2:',
      '',
      '1. Add "version": 2 to your workflow definition.',
      '',
      '2. Convert "nodes" from an array to a Record keyed by node ID:',
      '   Before (V1):',
      '     "nodes": [',
      '       { "id": "step1", "type": "log", ... },',
      '       { "id": "step2", "type": "http", ... }',
      '     ]',
      '   After (V2):',
      '     "nodes": {',
      '       "step1": { "id": "step1", "type": "log", ... },',
      '       "step2": { "id": "step2", "type": "http", ... }',
      '     }',
      '',
      '3. Add "start": "<firstNodeId>" to specify the entry point:',
      `   "start": "${firstNodeId || 'step1'}"`,
      '',
      'Full V2 schema reference: https://docs.f8synapse.dev/workflow-schema-v2',
    ].join('\n');

    super(
      `V1 workflow schemas are no longer supported. This engine requires V2 format.\n\n${humanReadable}\n\nMigration guide:\n${migrationGuide}`
    );

    this.name = 'V1MigrationError';
    this.humanReadable = humanReadable;
    this.jsonPatch = jsonPatch;
    this.migrationGuide = migrationGuide;
  }

  /**
   * Extracts the first node ID from a V1 workflow's nodes array, if available.
   * Used to populate the "start" suggestion in error messages.
   */
  private static extractFirstNodeId(workflow?: Record<string, unknown>): string | null {
    if (!workflow || !Array.isArray(workflow.nodes) || workflow.nodes.length === 0) {
      return null;
    }
    const firstNode = workflow.nodes[0];
    if (typeof firstNode === 'object' && firstNode !== null && 'id' in firstNode) {
      return String((firstNode as Record<string, unknown>).id);
    }
    return null;
  }
}

/**
 * Checks whether the input is a V1 workflow and throws a V1MigrationError if so.
 *
 * Call this at the top of any method that accepts workflow definitions to
 * provide clear error messages before any other processing occurs.
 *
 * @param input - Workflow definition to check
 * @throws V1MigrationError if input appears to be a V1 workflow
 */
export function throwIfV1(input: unknown): void {
  if (detectV1Workflow(input)) {
    const workflow =
      typeof input === 'object' && input !== null
        ? (input as Record<string, unknown>)
        : undefined;
    throw new V1MigrationError(workflow);
  }
}
