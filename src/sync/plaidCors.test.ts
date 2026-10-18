/**
 * Which sites may call the `plaid` function from a browser (supabase/functions/_shared/cors.ts).
 * The function itself is checked against these rules on the local stack in
 * src/integration/plaid.integration.ts.
 */
import { describe, expect, it } from 'vitest';
import { corsHeaders, originAllowed, originPolicy } from '../../supabase/functions/_shared/cors';

describe('plaid function origins', () => {
  it('allows only local development pages when nothing is configured and the keys are Sandbox keys', () => {
    const policy = originPolicy(undefined, 'sandbox');
    for (const origin of ['http://localhost:5175', 'http://127.0.0.1:5173', 'http://[::1]:4174', 'http://localhost']) expect(originAllowed(origin, policy), origin).toBe(true);
    for (const origin of ['https://evil.example', 'http://localhost.evil.example', 'https://localhost:5175', 'http://192.168.1.20:5173', 'null', 'file://']) {
      expect(originAllowed(origin, policy), origin).toBe(false);
    }
  });

  it('allows no site at all with production keys until the deployment names its own', () => {
    const policy = originPolicy('', 'production');
    expect(originAllowed('http://localhost:5175', policy)).toBe(false);
    expect(originAllowed('https://clearspend.example.com', policy)).toBe(false);
  });

  it('allows exactly the configured origins, and nothing that only looks like them', () => {
    const policy = originPolicy(' https://ClearSpend.example.com/ , https://www.clearspend.example.com', 'production');
    expect(originAllowed('https://clearspend.example.com', policy)).toBe(true);
    expect(originAllowed('https://www.clearspend.example.com', policy)).toBe(true);
    for (const origin of ['http://clearspend.example.com', 'https://clearspend.example.com.evil.test', 'https://evil.clearspend.example.com', 'https://clearspend.example.com:8443', 'http://localhost:5175']) {
      expect(originAllowed(origin, policy), origin).toBe(false);
    }
  });

  it('replaces the local default once anything is configured, and never opens up to every site', () => {
    expect(originAllowed('http://localhost:5175', originPolicy('https://clearspend.example.com', 'sandbox'))).toBe(false);
    expect(originAllowed('http://localhost:5175', originPolicy('https://clearspend.example.com,http://localhost:5175', 'sandbox'))).toBe(true);
    for (const value of ['*', 'null', 'ftp://files.example.com', 'not a url', 'https://user:pw@clearspend.example.com']) {
      const policy = originPolicy(value, 'sandbox');
      expect(policy.origins.size, value).toBe(0);
      expect(originAllowed('https://evil.example', policy)).toBe(false);
      expect(originAllowed('http://localhost:5175', policy)).toBe(false);
    }
  });

  it('names the allowed origin in the response, never "*", and nothing for other sites', () => {
    const policy = originPolicy('https://clearspend.example.com', 'production');
    expect(corsHeaders('https://clearspend.example.com', policy)).toMatchObject({ 'Access-Control-Allow-Origin': 'https://clearspend.example.com', Vary: 'Origin' });
    expect(corsHeaders('https://evil.example', policy)).toEqual({ Vary: 'Origin' });
    expect(corsHeaders(null, policy)).toEqual({ Vary: 'Origin' });
  });
});
