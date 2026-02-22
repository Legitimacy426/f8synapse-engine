/**
 * OtlpExporter - OpenTelemetry OTLP Tracing Initialization Helper
 *
 * Provides a convenience function for consumers to initialize OTLP trace export
 * without depending on OTel SDK packages at engine import time.
 *
 * All OTel SDK packages are loaded via dynamic import() so the engine does NOT
 * fail at startup when OTel peer dependencies are absent — only when
 * initializeOtlpTracing() is explicitly called.
 *
 * Usage:
 *   import { initializeOtlpTracing } from '@f8synapse/engine';
 *   const sdk = await initializeOtlpTracing({
 *     endpoint: 'https://api.honeycomb.io',
 *     serviceName: 'my-app',
 *     environment: 'production',
 *     headers: { 'x-honeycomb-team': process.env.HONEYCOMB_API_KEY! },
 *   });
 *   // ... run your app ...
 *   await sdk.shutdown();
 */

/**
 * Configuration for OTLP trace export.
 */
export interface OtlpTracingConfig {
  /** OTLP collector endpoint (e.g. https://api.honeycomb.io or http://localhost:4318) */
  endpoint: string;
  /** Service name as it will appear in your tracing backend */
  serviceName: string;
  /** Deployment environment (e.g. 'production', 'staging', 'development') */
  environment?: string;
  /** Additional HTTP headers (e.g. API keys for Honeycomb/Grafana Cloud) */
  headers?: Record<string, string>;
}

/**
 * Initialize OpenTelemetry OTLP tracing for the current process.
 *
 * This function dynamically imports the OTel SDK packages so that the engine
 * package itself does not fail to load when those peer dependencies are absent.
 *
 * @param config - OTLP exporter configuration
 * @returns The initialized NodeSDK instance. Call sdk.shutdown() on process exit.
 * @throws Error if any required OTel peer dependency is not installed
 */
export async function initializeOtlpTracing(config: OtlpTracingConfig): Promise<{ shutdown(): Promise<void> }> {
  let NodeSDK: any;
  let OTLPTraceExporter: any;
  let resourceModule: any;
  let semConvModule: any;

  try {
    const sdkModule = await import('@opentelemetry/sdk-node');
    NodeSDK = sdkModule.NodeSDK;
  } catch {
    throw new Error(
      'Missing peer dependency @opentelemetry/sdk-node. ' +
      'Install it with: npm install @opentelemetry/sdk-node'
    );
  }

  try {
    const exporterModule = await import('@opentelemetry/exporter-trace-otlp-proto');
    OTLPTraceExporter = exporterModule.OTLPTraceExporter;
  } catch {
    throw new Error(
      'Missing peer dependency @opentelemetry/exporter-trace-otlp-proto. ' +
      'Install it with: npm install @opentelemetry/exporter-trace-otlp-proto'
    );
  }

  try {
    resourceModule = await import('@opentelemetry/resources');
  } catch {
    throw new Error(
      'Missing peer dependency @opentelemetry/resources. ' +
      'Install it with: npm install @opentelemetry/resources'
    );
  }

  try {
    semConvModule = await import('@opentelemetry/semantic-conventions');
  } catch {
    throw new Error(
      'Missing peer dependency @opentelemetry/semantic-conventions. ' +
      'Install it with: npm install @opentelemetry/semantic-conventions'
    );
  }

  const { Resource } = resourceModule;
  const { ATTR_SERVICE_NAME, ATTR_DEPLOYMENT_ENVIRONMENT_NAME } = semConvModule;

  // Build resource attributes using semantic convention constants where available,
  // falling back to string literals for attributes not yet stable in all semconv versions.
  const resourceAttributes: Record<string, string> = {
    [ATTR_SERVICE_NAME ?? 'service.name']: config.serviceName,
  };

  if (config.environment) {
    // ATTR_DEPLOYMENT_ENVIRONMENT_NAME is the stable semconv key (1.28+)
    const envKey = ATTR_DEPLOYMENT_ENVIRONMENT_NAME ?? 'deployment.environment';
    resourceAttributes[envKey] = config.environment;
  }

  const traceExporter = new OTLPTraceExporter({
    url: config.endpoint,
    headers: config.headers ?? {},
  });

  const sdk = new NodeSDK({
    traceExporter,
    resource: new Resource(resourceAttributes),
  });

  sdk.start();

  return sdk;
}
