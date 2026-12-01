import { describe, expect, it } from 'vitest';
import Fastify from 'fastify';

// Mirrors the trustProxy value in src/server.js (that module starts the server on import).
async function ipSeenBy(remoteAddress, forwardedFor) {
  const app = Fastify({ trustProxy: 'loopback' });
  app.get('/ip', async (request) => ({ ip: request.ip }));
  const res = await app.inject({
    url: '/ip',
    remoteAddress,
    headers: { 'x-forwarded-for': forwardedFor },
  });
  await app.close();
  return res.json().ip;
}

describe("trustProxy: 'loopback'", () => {
  it('uses the client IP forwarded by nginx on the same host', async () => {
    expect(await ipSeenBy('127.0.0.1', '36.85.12.34')).toBe('36.85.12.34');
  });

  it('ignores X-Forwarded-For from a non-loopback peer, so the IP cannot be spoofed', async () => {
    expect(await ipSeenBy('203.0.113.9', '1.2.3.4')).toBe('203.0.113.9');
  });
});
