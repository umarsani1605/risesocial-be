import fp from 'fastify-plugin';
import posthog, { getPostHogRequestContext } from '../config/posthog.js';

async function posthogRequestEvent(fastify) {
  fastify.addHook('onResponse', async (request, reply) => {
    if (process.env.NODE_ENV !== 'production') return;

    const status = reply.statusCode;
    const duration_ms = Math.round(reply.elapsedTime ?? 0);
    const context = getPostHogRequestContext(request);
    const distinctId = request.user?.userId
      ? String(request.user.userId)
      : context.distinctId ?? `anon:${request.ip}`;

    posthog.capture({
      distinctId,
      event: 'api.request',
      properties: {
        method: request.method,
        path: request.routeOptions?.url ?? request.url.split('?')[0],
        status_code: status,
        duration_ms,
        user_id: request.user?.userId ?? null,
        user_role: request.user?.role ?? null,
        is_error: status >= 500,
        slow_request: duration_ms > 1000,
        request_id: request.id,
        app_env: process.env.NODE_ENV,
        posthog_distinct_id: context.distinctId ?? null,
        posthog_session_id: context.sessionId ?? null,
        // anon:<ip> fallback must not create a person profile per IP
        ...(!request.user?.userId && !context.distinctId ? { $process_person_profile: false } : {}),
      },
    });
  });
}

// fp: without it the onResponse hook stays encapsulated in this plugin and never runs for app routes
export default fp(posthogRequestEvent, { name: 'posthog-request-event', fastify: '5.x' });
