import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import { TOKEN_AUDIENCE, TOKEN_ISSUER } from './auth.js';
import type { Role } from '@modaragna/contracts';

/** Test helper: a key pair and a signer for user access tokens. */
export async function testKeys() {
  const { publicKey, privateKey } = await generateKeyPair('EdDSA', { extractable: true });
  const sign = (sub: string, role: Role, extra: Record<string, unknown> = {}) =>
    new SignJWT({ role, sid: crypto.randomUUID(), email: `${sub}@test.edu`, name: sub, ...extra })
      .setProtectedHeader({ alg: 'EdDSA' })
      .setSubject(sub)
      .setIssuer(TOKEN_ISSUER)
      .setAudience(TOKEN_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(privateKey);
  return { publicKey, privateKey, jwk: await exportJWK(publicKey), sign };
}
