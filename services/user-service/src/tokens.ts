import { createHash, randomBytes } from 'node:crypto';
import { exportJWK, importPKCS8, SignJWT, type JWK } from 'jose';
import { TOKEN_AUDIENCE, TOKEN_ISSUER } from '@modaragna/service-kit';
import type { Role } from '@modaragna/contracts';

export type Keys = { privateKey: CryptoKeyLike; publicKey: CryptoKeyLike; jwk: JWK };
type CryptoKeyLike = Awaited<ReturnType<typeof importPKCS8>>;

export async function loadKeys(pem: string): Promise<Keys> {
  const normalized = pem.includes('\\n') ? pem.replace(/\\n/g, '\n') : pem;
  const privateKey = await importPKCS8(normalized, 'EdDSA', { extractable: true });
  const full = await exportJWK(privateKey);
  // Publish only the public half.
  const jwk: JWK = { kty: full.kty, crv: full.crv, x: full.x, alg: 'EdDSA', use: 'sig', kid: kidOf(full.x!) };
  const { importJWK } = await import('jose');
  const publicKey = (await importJWK(jwk, 'EdDSA')) as CryptoKeyLike;
  return { privateKey, publicKey, jwk };
}

const kidOf = (x: string) => createHash('sha256').update(x).digest('base64url').slice(0, 16);

export function signAccessToken(
  keys: Keys,
  user: { id: string; role: Role; email: string; name: string },
  sessionId: string,
  minutes: number,
) {
  return new SignJWT({ role: user.role, sid: sessionId, email: user.email, name: user.name })
    .setProtectedHeader({ alg: 'EdDSA', kid: keys.jwk.kid })
    .setSubject(user.id)
    .setIssuer(TOKEN_ISSUER)
    .setAudience(TOKEN_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${minutes}m`)
    .sign(keys.privateKey);
}

export const newOpaqueToken = () => randomBytes(32).toString('base64url');
export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
