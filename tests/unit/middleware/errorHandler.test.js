import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';
import jwt from '@fastify/jwt';

vi.mock('../../../src/config/posthog.js', () => ({
  default: { captureException: vi.fn() },
}));

const { default: posthog } = await import('../../../src/config/posthog.js');
const { errorHandler, notFoundHandler } = await import('../../../src/middleware/errorHandler.js');

describe('errorHandler', () => {
  const app = Fastify();

  beforeAll(async () => {
    await app.register(jwt, { secret: 'test-secret' });
    app.setErrorHandler(errorHandler);
    app.setNotFoundHandler(notFoundHandler);

    app.post('/echo', async (req) => req.body);
    app.get('/auth', async (req) => {
      await req.jwtVerify();
      return { ok: true };
    });
    app.get('/prisma-unique', async () => {
      const error = new Error('Unique constraint failed');
      error.code = 'P2002';
      throw error;
    });
    app.get('/service-404', async () => {
      const error = new Error('Academy tidak ditemukan');
      error.statusCode = 404;
      throw error;
    });
    app.get('/items/:id', async (req) => {
      req.user = { userId: 42, role: 'ADMIN' };
      throw new Error('Midtrans snap token request failed');
    });
    app.get('/explicit-503', async () => {
      const error = new Error('upstream secret detail');
      error.statusCode = 503;
      throw error;
    });

    await app.ready();
  });

  afterAll(() => app.close());
  beforeEach(() => posthog.captureException.mockClear());

  it.each([
    ['body over 1MB', { method: 'POST', url: '/echo', payload: { x: 'a'.repeat(1_100_000) } }, 413],
    ['unsupported content type', { method: 'POST', url: '/echo', payload: '<x/>', headers: { 'content-type': 'text/xml' } }, 415],
    ['invalid JWT', { method: 'GET', url: '/auth', headers: { authorization: 'Bearer nope' } }, 401],
    ['Prisma P2002', { method: 'GET', url: '/prisma-unique' }, 409],
    ['service statusCode 404', { method: 'GET', url: '/service-404' }, 404],
  ])('%s → %i, not reported to PostHog', async (_name, req, status) => {
    const res = await app.inject(req);
    expect(res.statusCode).toBe(status);
    expect(res.json().success).toBe(false);
    expect(posthog.captureException).not.toHaveBeenCalled();
  });

  it('error mentioning "token" is a 500, not a 401, and is reported with the route pattern', async () => {
    const res = await app.inject({ method: 'GET', url: '/items/7?debug=1' });

    expect(res.statusCode).toBe(500);
    expect(res.json().message).toBe('Internal Server Error');
    expect(posthog.captureException).toHaveBeenCalledOnce();
    const [error, distinctId, props] = posthog.captureException.mock.calls[0];
    expect(error.message).toBe('Midtrans snap token request failed');
    expect(distinctId).toBe('42');
    expect(props).toMatchObject({ path: '/items/:id', method: 'GET', status_code: 500, user_role: 'ADMIN' });
  });

  it('explicit 5xx statusCode keeps the status but hides the message', async () => {
    const res = await app.inject({ method: 'GET', url: '/explicit-503' });

    expect(res.statusCode).toBe(503);
    expect(res.json().message).toBe('Internal Server Error');
    expect(posthog.captureException).toHaveBeenCalledOnce();
  });
});
