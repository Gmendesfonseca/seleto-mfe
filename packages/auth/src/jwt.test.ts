import { describe, expect, it } from 'vitest';
import { fixtureToken } from './fixtures';
import { decodeClaims, roleOf } from './jwt';

describe('decodeClaims', () => {
  it('reads sub, profileId, companyId and exp', () => {
    const claims = decodeClaims(fixtureToken({ sub: 'u', profileId: 'p', companyId: 'c' }));
    expect(claims).toMatchObject({ sub: 'u', profileId: 'p', companyId: 'c' });
    expect(claims?.exp).toBeGreaterThan(Date.now() / 1000);
  });

  it('treats a null or empty companyId as absent', () => {
    expect(decodeClaims(fixtureToken({ sub: 'u', companyId: null }))?.companyId).toBeNull();
    expect(decodeClaims(fixtureToken({ sub: 'u', companyId: '' }))?.companyId).toBeNull();
  });

  it.each(['', 'not-a-jwt', 'a.%%%.c', `a.${btoa('{}')}.c`])('rejects %j', (token) => {
    expect(decodeClaims(token)).toBeNull();
  });

  it('maps the role from companyId', () => {
    expect(roleOf(decodeClaims(fixtureToken({ sub: 'u', companyId: 'c' }))!)).toBe('company');
    expect(roleOf(decodeClaims(fixtureToken({ sub: 'u', companyId: null }))!)).toBe('candidate');
  });
});
