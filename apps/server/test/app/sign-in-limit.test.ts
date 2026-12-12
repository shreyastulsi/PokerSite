import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config';
import { startTestApp, type TestApp } from '../support/harness';

/**
 * How many sign-in codes one phone number or one network address may ask for in ten minutes.
 * Production is always five. Development allows more so that test robots can sign in from one machine.
 */
describe('the limit on sign-in codes', () => {
  let t: TestApp | null = null;
  afterEach(async () => { await t?.stop(); t = null; });

  const phone = (n: number): string => `30555501${String(n).padStart(2, '0')}`;

  it('is five in production whatever the development setting says', () => {
    const production = { NODE_ENV: 'production', PHONE_PEPPER: 'test-pepper', ADMIN_TOKEN: 'test-admin-token' };
    expect(loadConfig(production).signInCodesPerWindow).toBe(5);
    expect(loadConfig({ ...production, DEV_SIGN_IN_CODES: '1000' }).signInCodesPerWindow).toBe(5);
  });

  it('is higher in development and can be set', () => {
    expect(loadConfig({}).signInCodesPerWindow).toBe(200);
    expect(loadConfig({ DEV_SIGN_IN_CODES: '12' }).signInCodesPerWindow).toBe(12);
  });

  it('refuses the sixth code from one address at the production limit, and leaves other addresses alone', async () => {
    t = await startTestApp({ config: { signInCodesPerWindow: 5 } });
    const here = { 'x-forwarded-for': '10.1.1.1' };
    for (let i = 0; i < 5; i += 1) {
      await expect(t.api('POST', '/auth/start', { phone: phone(i) }, here)).resolves.toMatchObject({ challengeId: expect.any(String) });
    }
    await expect(t.api('POST', '/auth/start', { phone: phone(5) }, here)).rejects.toMatchObject({ code: 'rateLimited' });
    await expect(t.api('POST', '/auth/start', { phone: phone(6) }, { 'x-forwarded-for': '10.1.1.2' })).resolves.toMatchObject({ challengeId: expect.any(String) });
  });

  it('refuses the sixth code for one phone number even from different addresses', async () => {
    t = await startTestApp({ config: { signInCodesPerWindow: 5 } });
    for (let i = 0; i < 5; i += 1) {
      await expect(t.api('POST', '/auth/start', { phone: phone(40) }, { 'x-forwarded-for': `10.2.2.${i}` })).resolves.toMatchObject({ challengeId: expect.any(String) });
    }
    await expect(t.api('POST', '/auth/start', { phone: phone(40) }, { 'x-forwarded-for': '10.2.2.99' })).rejects.toMatchObject({ code: 'rateLimited' });
  });

  it('lets a dozen robots sign in from one address at the development limit', async () => {
    t = await startTestApp();
    const here = { 'x-forwarded-for': '10.3.3.3' };
    for (let i = 0; i < 14; i += 1) {
      await expect(t.api('POST', '/auth/start', { phone: phone(50 + i) }, here)).resolves.toMatchObject({ challengeId: expect.any(String) });
    }
  });
});
