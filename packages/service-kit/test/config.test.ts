import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { loadConfig } from '../src/config.js';

const saved = { ...process.env };
const SECRET = 'x'.repeat(32);
function setEnv(vars: Record<string, string | undefined>) {
  for (const k of ['DATABASE_URL', 'DATABASE_URL_TEMPLATE', 'INTERNAL_SERVICE_SECRET', 'PORT', 'LOG_LEVEL', 'EXTRA_LIMIT']) delete process.env[k];
  Object.assign(process.env, vars);
}
afterEach(() => {
  process.env = { ...saved };
});

describe('loadConfig', () => {
  it('accepts a database template and fills defaults', () => {
    setEnv({ DATABASE_URL_TEMPLATE: 'postgres://{schema}_svc:pw@db/modaragna', INTERNAL_SERVICE_SECRET: SECRET });
    const c = loadConfig(4001);
    expect(c.PORT).toBe(4001);
    expect(c.LOG_LEVEL).toBe('info');
  });

  it('lets PORT override the default port', () => {
    setEnv({ DATABASE_URL: 'postgres://u:p@db/x', INTERNAL_SERVICE_SECRET: SECRET, PORT: '5000' });
    expect(loadConfig(4001).PORT).toBe(5000);
  });

  it('refuses to start without a database setting', () => {
    setEnv({ INTERNAL_SERVICE_SECRET: SECRET });
    expect(() => loadConfig(4001)).toThrow(/DATABASE_URL or DATABASE_URL_TEMPLATE/);
  });

  it('refuses a short internal secret', () => {
    setEnv({ DATABASE_URL: 'postgres://u:p@db/x', INTERNAL_SERVICE_SECRET: 'short' });
    expect(() => loadConfig(4001)).toThrow(/at least 32 characters/);
  });

  it('refuses a template without the {schema} placeholder', () => {
    setEnv({ DATABASE_URL_TEMPLATE: 'postgres://u:p@db/x', INTERNAL_SERVICE_SECRET: SECRET });
    expect(() => loadConfig(4001)).toThrow(/DATABASE_URL_TEMPLATE/);
  });

  it('validates and coerces service-specific settings', () => {
    setEnv({ DATABASE_URL: 'postgres://u:p@db/x', INTERNAL_SERVICE_SECRET: SECRET, EXTRA_LIMIT: '12' });
    expect(loadConfig(4001, { EXTRA_LIMIT: z.coerce.number().int().max(20) }).EXTRA_LIMIT).toBe(12);
    process.env.EXTRA_LIMIT = '99';
    expect(() => loadConfig(4001, { EXTRA_LIMIT: z.coerce.number().int().max(20) })).toThrow(/EXTRA_LIMIT/);
  });
});
