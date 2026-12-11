import type { IdentitySubmitRequest, LocationReport } from '@poker/protocol';
import { US_STATES } from './config';

/**
 * Outside services sit behind these interfaces. The stand-ins below make the app
 * runnable with no vendor accounts; production swaps in real implementations
 * without touching the rest of the server.
 */
export interface SmsAdapter {
  sendCode(phone: string, code: string): Promise<void>;
}

export interface IdentityAdapter {
  readonly vendor: string;
  /** Returns the vendor's reference and a decision (or "pending" if it arrives later). */
  submit(userId: string, request: IdentitySubmitRequest): Promise<{ ref: string; status: 'pending' | 'verified' | 'failed' }>;
}

export interface LocationAdapter {
  readonly vendor: string;
  /** Resolve a report to a US state code, or null if the position cannot be trusted. */
  resolve(report: LocationReport, opts: { allowDeclared: boolean }): Promise<{ state: string | null; reason: string | null }>;
}

/** Development SMS: prints nothing sensitive in production because it is never used there. */
export class ConsoleSmsAdapter implements SmsAdapter {
  constructor(private readonly log: (line: string) => void = () => {}) {}
  async sendCode(phone: string, code: string): Promise<void> {
    this.log(`[dev sms] code for number ending ${phone.slice(-4)}: ${code}`);
  }
}

/** Stand-in identity check. A name containing "fail" is rejected; "review" stays pending. */
export class MockIdentityAdapter implements IdentityAdapter {
  readonly vendor = 'mock';
  async submit(userId: string, request: IdentitySubmitRequest): Promise<{ ref: string; status: 'pending' | 'verified' | 'failed' }> {
    const name = request.legalName.toLowerCase();
    const status = name.includes('fail') ? 'failed' : name.includes('review') ? 'pending' : 'verified';
    return { ref: `mock-${userId.slice(0, 8)}-${Date.now()}`, status };
  }
}

/**
 * Stand-in location check: nearest state centre. It is nowhere near accurate enough
 * for real use (no border precision, no spoofing or VPN detection). A location vendor
 * replaces it before real money.
 */
export class MockLocationAdapter implements LocationAdapter {
  readonly vendor = 'mock';
  async resolve(report: LocationReport, opts: { allowDeclared: boolean }): Promise<{ state: string | null; reason: string | null }> {
    if (report.devState) {
      if (!opts.allowDeclared) return { state: null, reason: 'Declared locations are not accepted.' };
      const code = report.devState.toUpperCase();
      return US_STATES.some(([c]) => c === code) ? { state: code, reason: null } : { state: null, reason: 'Unknown state.' };
    }
    if (!Number.isFinite(report.latitude) || !Number.isFinite(report.longitude)) return { state: null, reason: 'No position received.' };
    if (report.accuracyMeters > 5000) return { state: null, reason: 'Your position is not precise enough. Move near a window or turn on Wi-Fi and try again.' };
    let best: { code: string; d: number } | null = null;
    for (const [code, , lat, lng] of US_STATES) {
      const d = (lat - report.latitude) ** 2 + ((lng - report.longitude) * Math.cos((lat * Math.PI) / 180)) ** 2;
      if (!best || d < best.d) best = { code, d };
    }
    if (!best || best.d > 60) return { state: null, reason: 'You appear to be outside the United States.' };
    return { state: best.code, reason: null };
  }
}
