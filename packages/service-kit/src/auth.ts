import { createRemoteJWKSet, jwtVerify, SignJWT, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import type { Role } from '@modaragna/contracts';

/** A key accepted by jose's jwtVerify (public CryptoKey, KeyObject or secret). */
export type VerifyKey = Exclude<Parameters<typeof jwtVerify>[1], (...args: never[]) => unknown>;

export type Principal = {
  userId: string;
  role: Role;
  sessionId: string;
  email: string;
  name: string;
};

export const ACCESS_COOKIE = 'mod_at';
export const REFRESH_COOKIE = 'mod_rt';
export const TOKEN_ISSUER = 'modaragna-user-service';
export const TOKEN_AUDIENCE = 'modaragna';

let jwks: JWTVerifyGetKey | null = null;
let jwksUrl = '';

/** Verifies an access token issued by the User Service, using its published public key. */
export async function verifyAccessToken(token: string, userServiceUrl: string, localKey?: VerifyKey): Promise<Principal> {
  let payload: JWTPayload;
  if (localKey) {
    ({ payload } = await jwtVerify(token, localKey, { issuer: TOKEN_ISSUER, audience: TOKEN_AUDIENCE }));
  } else {
    const url = `${userServiceUrl}/.well-known/jwks.json`;
    if (!jwks || jwksUrl !== url) {
      jwks = createRemoteJWKSet(new URL(url), { cooldownDuration: 30_000, cacheMaxAge: 10 * 60_000 });
      jwksUrl = url;
    }
    ({ payload } = await jwtVerify(token, jwks, { issuer: TOKEN_ISSUER, audience: TOKEN_AUDIENCE }));
  }
  return {
    userId: String(payload.sub),
    role: payload.role as Role,
    sessionId: String(payload.sid),
    email: String(payload.email ?? ''),
    name: String(payload.name ?? ''),
  };
}

/* ---------- service-to-service tokens ---------- */
const enc = new TextEncoder();

export async function signServiceToken(service: string, secret: string): Promise<string> {
  return new SignJWT({ svc: service })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('2m')
    .setAudience('modaragna-internal')
    .sign(enc.encode(secret));
}

export async function verifyServiceToken(token: string, secret: string): Promise<string> {
  const { payload } = await jwtVerify(token, enc.encode(secret), { audience: 'modaragna-internal' });
  return String(payload.svc);
}
