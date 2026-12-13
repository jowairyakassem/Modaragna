/** Deterministic 64-dimension unit vectors standing in for face embeddings. */
export const SIGNATURE_DIM = 64;

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}
function gaussian(r: () => number) {
  const u = Math.max(r(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}
const normalize = (v: number[]) => {
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
};
export function seedOf(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function signatureFor(studentNumber: string): number[] {
  const r = rng(seedOf(studentNumber));
  return normalize(Array.from({ length: SIGNATURE_DIM }, () => gaussian(r)));
}

/** What a camera "sees": the person's signature plus capture noise (lighting, angle). */
export function observed(signature: number[], noise: number, seed: number): number[] {
  const r = rng(seed);
  return normalize(signature.map((x) => x + gaussian(r) * noise));
}

export function randomSignature(seed: number): number[] {
  const r = rng(seed);
  return normalize(Array.from({ length: SIGNATURE_DIM }, () => gaussian(r)));
}

export function avatarSvg(name: string, studentNumber: string): string {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
  const hue = seedOf(studentNumber) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="hsl(${hue} 30% 88%)"/><circle cx="48" cy="38" r="18" fill="hsl(${hue} 25% 62%)"/><rect x="20" y="62" width="56" height="34" rx="17" fill="hsl(${hue} 25% 62%)"/><text x="48" y="44" text-anchor="middle" font-family="Arial" font-size="14" font-weight="700" fill="#fff">${initials.replace(/[<&>]/g, '')}</text></svg>`;
}
