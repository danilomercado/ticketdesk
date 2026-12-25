import { safeReturnUrl } from './return-url';

describe('safeReturnUrl', () => {
  for (const url of [
    null,
    '',
    'tickets',
    '//evil.com',
    '///evil.com',
    '/\\evil.com',
    '\\\\evil.com',
    'https://evil.com',
    'javascript:alert(1)',
    '/\t/evil.com',
    '/\n/evil.com',
    '/tickets\u0000',
    '/tickets\u007f',
    '/login',
    '/login?returnUrl=%2Ftickets',
    '/login/',
    '/login#x',
    '/login;a=1',
    '/%6Cogin',
    '/(login)',
    '/tickets(aux:x)',
    '/(aux:x)',
    '/tickets/(12//aux:x)',
    '/%',
  ]) {
    it(`rechaza ${JSON.stringify(url)}`, () => expect(safeReturnUrl(url)).toBeNull());
  }

  for (const url of ['/', '/tickets', '/tickets?view=overdue&systemId=2', '/loginx']) {
    it(`acepta ${url}`, () => expect(safeReturnUrl(url)).toBe(url));
  }
});
