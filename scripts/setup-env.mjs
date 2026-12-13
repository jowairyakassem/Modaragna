#!/usr/bin/env node
// Creates a local .env with fresh secrets. Never commit the result.
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const target = process.argv[2] ?? '.env';
if (existsSync(target) && !process.argv.includes('--force')) {
  console.log(`${target} already exists. Use --force to overwrite.`);
  process.exit(0);
}
const { privateKey } = generateKeyPairSync('ed25519');
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString().trim().replace(/\n/g, '\\n');
const dbPassword = randomBytes(18).toString('base64url');
const template = readFileSync(new URL('../.env.example', import.meta.url), 'utf8');
const out = template
  .replace(/^JWT_PRIVATE_KEY=.*$/m, `JWT_PRIVATE_KEY="${pem}"`)
  .replace(/^INTERNAL_SERVICE_SECRET=.*$/m, `INTERNAL_SERVICE_SECRET=${randomBytes(32).toString('hex')}`)
  .replace(/^SERVICE_DB_PASSWORD=.*$/m, `SERVICE_DB_PASSWORD=${dbPassword}`)
  .replace(/^(DATABASE_URL_TEMPLATE=.*:)change-me@/m, `$1${dbPassword}@`)
  .replace(/^POSTGRES_PASSWORD=.*$/m, `POSTGRES_PASSWORD=${randomBytes(18).toString('base64url')}`);
writeFileSync(target, out, { mode: 0o600 });
console.log(`Wrote ${target}`);
