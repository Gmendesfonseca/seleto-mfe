export type Role = 'company' | 'candidate';

export interface Claims {
  sub: string;
  profileId: string | null;
  companyId: string | null;
  /** Expiry in seconds since the epoch, when the token carries one. */
  exp: number | null;
}

function base64UrlToText(value: string): string {
  const base64 = value.replaceAll('-', '+').replaceAll('_', '/');
  const binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

const text = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null;

/** Reads the claims of a JWT. The signature is not checked here; every API verifies it. */
export function decodeClaims(token: string): Claims | null {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const raw = JSON.parse(base64UrlToText(payload)) as Record<string, unknown>;
    const sub = text(raw.sub);
    if (!sub) return null;
    return {
      sub,
      profileId: text(raw.profileId),
      companyId: text(raw.companyId),
      exp: typeof raw.exp === 'number' ? raw.exp : null,
    };
  } catch {
    return null;
  }
}

/** The session a token belongs to (`sid`), when the token says so. */
export function sessionIdOf(token: string): string | null {
  try {
    return text(
      (JSON.parse(base64UrlToText(token.split('.')[1] ?? '')) as { sid?: unknown }).sid,
    );
  } catch {
    return null;
  }
}

/** A token with a companyId belongs to a company user; candidates carry a null companyId. */
export function roleOf(claims: Claims): Role {
  return claims.companyId ? 'company' : 'candidate';
}
