import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';

vi.mock('../../../src/config/posthog.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    default: { capture: vi.fn() },
    getPostHogRequestContext: actual.getPostHogRequestContext,
  };
});

const { default: posthog } = await import('../../../src/config/posthog.js');
const { default: posthogRequestEvent } = await import('../../../src/plugins/posthogRequestEvent.js');

describe('posthogRequestEvent', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const app = Fastify();

  beforeAll(async () => {
    process.env.NODE_ENV = 'production';
    await app.register(posthogRequestEvent);
    app.get('/academies/:slug', async (req) => {
      if (req.headers['x-test-user']) req.user = { userId: 5, role: 'USER' };
      return { ok: true };
    });
    await app.ready();
  });

  afterAll(async () => {
    process.env.NODE_ENV = originalNodeEnv;
    await app.close();
  });

  beforeEach(() => posthog.capture.mockClear());

  const lastProps = () => posthog.capture.mock.calls.at(-1)[0];

  it('uses the route pattern as path, not the raw URL', async () => {
    await app.inject({ method: 'GET', url: '/academies/data-science?ref=ig' });
    expect(lastProps().properties.path).toBe('/academies/:slug');
  });

  it('anonymous visitor without a frontend distinct id does not create a person profile', async () => {
    await app.inject({ method: 'GET', url: '/academies/x' });
    expect(lastProps().distinctId).toMatch(/^anon:/);
    expect(lastProps().properties.$process_person_profile).toBe(false);
  });

  it('authenticated or frontend-linked requests keep person processing', async () => {
    await app.inject({ method: 'GET', url: '/academies/x', headers: { 'x-test-user': '1' } });
    expect(lastProps().distinctId).toBe('5');
    expect(lastProps().properties).not.toHaveProperty('$process_person_profile');

    await app.inject({ method: 'GET', url: '/academies/x', headers: { 'x-posthog-distinct-id': 'fe-anon-1' } });
    expect(lastProps().distinctId).toBe('fe-anon-1');
    expect(lastProps().properties).not.toHaveProperty('$process_person_profile');
  });
});
