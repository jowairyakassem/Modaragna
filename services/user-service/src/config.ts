import { z } from 'zod';
import { loadConfig } from '@modaragna/service-kit';

export const config = () =>
  loadConfig(4001, {
    /** Ed25519 private key (PKCS#8 PEM) used to sign access tokens. */
    JWT_PRIVATE_KEY: z.string().min(40),
    ACCESS_TOKEN_MINUTES: z.coerce.number().int().min(1).max(60).default(10),
    COOKIE_SECURE: z.enum(['true', 'false']).default('false'),
    SIS_SYNC_MINUTES: z.coerce.number().int().min(1).default(15),
  });
export type UserConfig = ReturnType<typeof config>;
