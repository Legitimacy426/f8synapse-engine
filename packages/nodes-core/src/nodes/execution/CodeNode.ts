import { BaseNode, NodeResult, NodeContext } from '@f8synapse/engine';
import vm from 'vm';
import { logger } from '@f8synapse/engine';

export interface CodeNodeConfig {
    code: string;
    timeout?: number;
    memoryLimitMb?: number;
}

export class CodeNode implements BaseNode {
    type = 'code';

    async execute(config: Record<string, any>, context: NodeContext): Promise<NodeResult> {
        const typedConfig = config as CodeNodeConfig;

        try {
            return await this.executeWithIsolatedVm(typedConfig, context);
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const isImportError =
                message.includes('Cannot find module') ||
                message.includes('ERR_MODULE_NOT_FOUND') ||
                message.includes('is not a function') ||
                message.includes('Cannot find package');

            if (isImportError) {
                logger.warn('isolated-vm not available, falling back to vm module', {
                    error: message,
                });
                return this.executeWithVm(typedConfig, context);
            }

            return { success: false, error: message };
        }
    }

    private async executeWithIsolatedVm(
        typedConfig: CodeNodeConfig,
        context: NodeContext,
    ): Promise<NodeResult> {
        const ivm = await import('isolated-vm');
        const isolate = new ivm.Isolate({ memoryLimit: typedConfig.memoryLimitMb || 128 });

        try {
            const ivmContext = await isolate.createContext();

            const jail = ivmContext.global;
            await jail.set('input', new ivm.ExternalCopy(context.variables).copyInto());
            await jail.set(
                'results',
                new ivm.ExternalCopy(context.previousResults).copyInto(),
            );

            const code = `
        (function() {
          ${typedConfig.code}
        })()
      `;

            const script = await isolate.compileScript(code);
            const result = await script.run(ivmContext, {
                timeout: typedConfig.timeout || 10000,
                copy: true,
            });

            return { success: true, data: result };
        } catch (error) {
            return {
                success: false,
                error: error instanceof Error ? error.message : String(error),
            };
        } finally {
            isolate.dispose();
        }
    }

    private executeWithVm(
        typedConfig: CodeNodeConfig,
        context: NodeContext,
    ): NodeResult {
        const sandbox = {
            input: context.variables,
            results: context.previousResults,
            console: {
                log: (...args: any[]) => logger.debug('CodeNode log:', { args }),
                error: (...args: any[]) => logger.error('CodeNode error:', { args }),
            },
            process: undefined,
            require: undefined,
            module: undefined,
            exports: undefined,
            __dirname: undefined,
            __filename: undefined,
        };

        const vmContext = vm.createContext(sandbox);

        const code = `
      (function() {
        ${typedConfig.code}
      })()
    `;

        try {
            const result = vm.runInContext(code, vmContext, {
                timeout: typedConfig.timeout || 10000,
                displayErrors: true,
            });

            return { success: true, data: result };
        } catch (error) {
            return {
                success: false,
                error: error instanceof Error ? error.message : String(error),
            };
        }
    }
}
