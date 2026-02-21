import { BaseNode, NodeResult, NodeContext } from '@f8synapse/engine';

export interface SwitchNodeConfig {
    value: any;
    cases: Record<string, string>; // value -> nextNodeId
    default?: string; // default nextNodeId
}

export class SwitchNode implements BaseNode {
    type = 'switch';

    async execute(config: Record<string, any>, _context: NodeContext): Promise<NodeResult> {
        const typedConfig = config as SwitchNodeConfig;
        const { value, cases, default: defaultCase } = typedConfig;

        // Resolve value if it's a variable reference (simple check, ideally handled by engine variable resolution)
        // Assuming engine resolves variables in config before passing here, or we handle it.
        // For now, assume 'value' is the actual value to test.

        const stringValue = String(value);
        const nextNodeId = cases[stringValue] || defaultCase;

        return {
            success: true,
            next: nextNodeId,
            data: {
                matched: cases[stringValue] ? stringValue : 'default',
                value: value
            }
        };
    }
}
