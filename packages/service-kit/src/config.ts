import { z } from 'zod';

const base = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  /** Either one URL, or a template with {schema} so each service connects with its own role. */
  DATABASE_URL: z.string().min(1).optional(),
  DATABASE_URL_TEMPLATE: z.string().includes('{schema}').optional(),
  INTERNAL_SERVICE_SECRET: z.string().min(32, 'INTERNAL_SERVICE_SECRET must be at least 32 characters'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  PUBLIC_APP_URL: z.string().url().default('http://localhost:3000'),
});

export type BaseConfig = z.infer<typeof base> & { PORT: number };

/** Reads and validates environment variables at start-up; a service refuses to start when one is missing. */
export function loadConfig<T extends z.ZodRawShape>(defaultPort: number, extra?: T): BaseConfig & z.infer<z.ZodObject<T>> {
  const schema = extra ? base.extend(extra) : base;
  const parsed = schema
    .refine((e: { DATABASE_URL?: string; DATABASE_URL_TEMPLATE?: string }) => !!(e.DATABASE_URL || e.DATABASE_URL_TEMPLATE), {
      message: 'Set DATABASE_URL or DATABASE_URL_TEMPLATE',
      path: ['DATABASE_URL'],
    })
    .safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const port = Number(process.env.PORT ?? defaultPort);
  return { ...(parsed.data as object), PORT: port } as BaseConfig & z.infer<z.ZodObject<T>>;
}
