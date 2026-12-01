// Loaded with `node --import ./src/instrumentation.js` (see `npm start`) so pino is patched
// before Fastify imports it. Sends a copy of every pino log to PostHog Logs over OTLP.
// Production-only, like the rest of PostHog (src/config/posthog.js); stdout logging is unchanged.
import 'dotenv/config';
import { register } from 'node:module';

const token = process.env.POSTHOG_API_KEY;

if (process.env.NODE_ENV === 'production' && token) {
  // ESM: without this loader hook, `import pino` inside Fastify is not patched
  register('@opentelemetry/instrumentation/hook.mjs', import.meta.url);

  const { NodeSDK } = await import('@opentelemetry/sdk-node');
  const { OTLPLogExporter } = await import('@opentelemetry/exporter-logs-otlp-http');
  const { BatchLogRecordProcessor } = await import('@opentelemetry/sdk-logs');
  const { resourceFromAttributes } = await import('@opentelemetry/resources');
  const { PinoInstrumentation } = await import('@opentelemetry/instrumentation-pino');

  const host = (process.env.POSTHOG_HOST || 'https://us.i.posthog.com').replace(/\/$/, '');

  const sdk = new NodeSDK({
    resource: resourceFromAttributes({
      'service.name': 'rise-social-backend',
      'deployment.environment': process.env.NODE_ENV,
    }),
    logRecordProcessors: [
      // sdk-logs 3.x takes an options object; PostHog's docs still show the old positional form
      new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({
          url: `${host}/i/v1/logs`,
          headers: { Authorization: `Bearer ${token}` },
        }),
      }),
    ],
    instrumentations: [new PinoInstrumentation()],
  });

  sdk.start();

  // server.js owns process exit; start flushing the last log batch as soon as shutdown begins.
  // shortcut: races process.exit in gracefulShutdown, so the final batch can be lost; expose sdk.shutdown to server.js if that matters.
  process.once('SIGTERM', () => sdk.shutdown());
  process.once('SIGINT', () => sdk.shutdown());
}
