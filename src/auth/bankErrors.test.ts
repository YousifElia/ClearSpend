/**
 * What the person is told when the server's `plaid` function refuses or fails a request
 * (src/auth/supabaseAccount.ts). The function's own answers are checked on the local stack in
 * src/integration/plaid.integration.ts.
 */
import { describe, expect, it } from 'vitest';
import { bankErrorFrom } from './supabaseAccount';

describe('bank connection errors', () => {
  it('says how long to wait when the server’s rate limit is reached', () => {
    expect(bankErrorFrom({ error: 'rate_limited', retryAfterSeconds: 42 })).toMatchObject({
      kind: 'rate-limited',
      message: 'That’s a lot of bank requests in a short time. Try again in a minute.',
    });
    expect(bankErrorFrom({ error: 'rate_limited', retryAfterSeconds: 3000 }).message).toBe('That’s a lot of bank requests in a short time. Try again in 50 minutes.');
    expect(bankErrorFrom({ error: 'rate_limited' }).message).toMatch(/Try again in a minute\.$/);
  });

  it('passes on the bank service’s own message, and keeps everything else plain', () => {
    expect(bankErrorFrom({ error: 'plaid', message: 'The institution is down.' })).toMatchObject({ kind: 'bank', message: 'The institution is down.' });
    expect(bankErrorFrom({ error: 'not_configured' }).kind).toBe('not-configured');
    expect(bankErrorFrom({ error: 'server' })).toMatchObject({ kind: 'other', message: 'Something went wrong with the bank connection. Try again in a moment.' });
    expect(bankErrorFrom(null).kind).toBe('other');
  });
});
