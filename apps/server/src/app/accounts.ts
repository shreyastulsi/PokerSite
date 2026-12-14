import type {
  AuthStartResponse, AuthVerifyRequest, Eligibility, Id, IdentitySubmitRequest, IdentityStatus, LocationReport, Me, PublicUser, StateRule,
} from '@poker/protocol';
import { USERNAME_PATTERN, isLookCode } from '@poker/protocol';
import type { IdentityAdapter, LocationAdapter, SmsAdapter } from '../adapters';
import { US_STATES, type ServerConfig } from '../config';
import type { Db } from '../db';
import { AppError, invalid, notFound } from '../errors';
import type { WalletPort } from '../ports';
import { RateLimiter, millis, newCode, newToken, publicUser, sha256, type UserRow } from './util';

interface FullUserRow extends UserRow {
  phone_last4: string; status: 'active' | 'suspended' | 'closed'; suspension_reason: string | null; is_admin: boolean;
  last_state: string | null; last_location_at: Date | null; date_of_birth: Date | string; created_at: Date;
  social_status: 'ok' | 'muted';
}

export interface AccountsDeps {
  db: Db; config: ServerConfig; wallet: WalletPort;
  sms: SmsAdapter; identity: IdentityAdapter; location: LocationAdapter;
  now: () => number;
}

export type Accounts = ReturnType<typeof createAccounts>;

export function createAccounts(deps: AccountsDeps) {
  const { db, config, wallet, now } = deps;
  const startLimiter = new RateLimiter(config.signInCodesPerWindow, 10 * 60 * 1000);

  function normalisePhone(raw: string): string {
    let digits = raw.replace(/\D/g, '');
    if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
    if (digits.length !== 10) throw invalid('Enter a 10-digit US mobile number.');
    return digits;
  }
  const phoneHash = (phone: string) => sha256(`${config.pepper}:${phone}`);

  async function seedStates(): Promise<void> {
    for (const [code, name] of US_STATES) {
      // Real money starts with every state off: each one is switched on deliberately by an admin.
      const enabled = !config.realMoney && !config.seedDisabledStates.includes(code);
      await db.query('INSERT INTO state_rule (code, name, enabled) VALUES ($1, $2, $3) ON CONFLICT (code) DO NOTHING', [code, name, enabled]);
    }
  }

  async function listStates(): Promise<StateRule[]> {
    const r = await db.query<{ code: string; name: string; enabled: boolean }>('SELECT code, name, enabled FROM state_rule ORDER BY code');
    return r.rows;
  }

  async function setState(code: string, enabled: boolean, actor: string): Promise<void> {
    const r = await db.query('UPDATE state_rule SET enabled = $2, updated_at = now(), updated_by = $3 WHERE code = $1', [code.toUpperCase(), enabled, actor]);
    if (r.rowCount === 0) throw notFound('State');
    await wallet.audit(actor, enabled ? 'state.enable' : 'state.disable', `state:${code.toUpperCase()}`, '');
  }

  async function startAuth(rawPhone: string, ip: string): Promise<AuthStartResponse> {
    const phone = normalisePhone(rawPhone);
    const hash = phoneHash(phone);
    if (!startLimiter.allow(`p:${hash}`, now()) || !startLimiter.allow(`ip:${ip}`, now())) {
      throw new AppError('rateLimited', 'Too many codes requested. Wait a few minutes and try again.');
    }
    const code = newCode();
    const r = await db.query<{ id: string }>(
      `INSERT INTO auth_challenge (phone_hash, phone_last4, code_hash, expires_at) VALUES ($1, $2, $3, $4) RETURNING id`,
      [hash, phone.slice(-4), '', new Date(now() + 10 * 60 * 1000)],
    );
    const id = r.rows[0]!.id;
    await db.query('UPDATE auth_challenge SET code_hash = $2 WHERE id = $1', [id, sha256(`${id}:${code}`)]);
    await deps.sms.sendCode(phone, code);
    const existing = await db.query('SELECT 1 FROM app_user WHERE phone_hash = $1', [hash]);
    return { challengeId: id, isNewUser: existing.rowCount === 0, ...(config.devMode ? { devCode: code } : {}) };
  }

  function ageOn(dob: string, at: number): number {
    const d = new Date(`${dob}T00:00:00Z`);
    const n = new Date(at);
    let age = n.getUTCFullYear() - d.getUTCFullYear();
    if (n.getUTCMonth() < d.getUTCMonth() || (n.getUTCMonth() === d.getUTCMonth() && n.getUTCDate() < d.getUTCDate())) age -= 1;
    return age;
  }

  async function verifyAuth(request: AuthVerifyRequest): Promise<{ token: string; userId: Id }> {
    const challenge = await db.query<{ id: string; phone_hash: string; phone_last4: string; code_hash: string; attempts: number; consumed: boolean; expires_at: Date }>(
      'SELECT * FROM auth_challenge WHERE id = $1', [request.challengeId]);
    const c = challenge.rows[0];
    if (!c || c.consumed || c.expires_at.getTime() < now()) throw invalid('That code has expired. Request a new one.');
    if (c.attempts >= 5) throw new AppError('rateLimited', 'Too many wrong attempts. Request a new code.');
    if (sha256(`${c.id}:${request.code}`) !== c.code_hash) {
      await db.query('UPDATE auth_challenge SET attempts = attempts + 1 WHERE id = $1', [c.id]);
      throw invalid('That code is not right.');
    }

    let user = (await db.query<{ id: string; status: string }>('SELECT id, status FROM app_user WHERE phone_hash = $1', [c.phone_hash])).rows[0];
    if (!user) {
      const username = request.username ?? '';
      if (!USERNAME_PATTERN.test(username)) throw invalid('Username: 3 to 20 letters, digits or underscores.');
      const dob = request.dateOfBirth ?? '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || Number.isNaN(Date.parse(dob))) throw invalid('Date of birth: use the form YYYY-MM-DD.');
      if (ageOn(dob, now()) < 18) throw new AppError('forbidden', 'You must be 18 or over to use this app.');
      const taken = await db.query('SELECT 1 FROM app_user WHERE username_lower = $1', [username.toLowerCase()]);
      if (taken.rowCount > 0) throw new AppError('conflict', 'That username is taken.');
      const created = await db.tx(async (tx) => {
        const count = await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM app_user');
        const row = await tx.query<{ id: string; status: string }>(
          `INSERT INTO app_user (phone_hash, phone_last4, username, username_lower, display_name, avatar, date_of_birth, referral_code, is_admin)
           VALUES ($1, $2, $3, $4, $3, $5, $6, $7, $8) RETURNING id, status`,
          [c.phone_hash, c.phone_last4, username, username.toLowerCase(), (count.rows[0]?.n ?? 0) % 8, dob, request.referralCode ?? null,
            config.devMode && (count.rows[0]?.n ?? 0) === 0],
        );
        const id = row.rows[0]!.id;
        // Everyone starts in the default public group so there is always a game to join.
        await tx.query(`INSERT INTO group_member (group_id, user_id, role) SELECT id, $1, 'member' FROM poker_group WHERE is_default`, [id]);
        return row.rows[0]!;
      });
      user = created;
      await wallet.ensureUser(user.id);
    }
    if (user.status === 'closed') throw new AppError('forbidden', 'This account is closed.');
    await db.query('UPDATE auth_challenge SET consumed = true WHERE id = $1', [c.id]);
    const token = newToken();
    await db.query('INSERT INTO auth_session (token_hash, user_id) VALUES ($1, $2)', [sha256(token), user.id]);
    return { token, userId: user.id };
  }

  async function authenticate(token: string | undefined | null): Promise<Id | null> {
    if (!token) return null;
    const r = await db.query<{ user_id: string }>(
      `UPDATE auth_session SET last_seen_at = now() WHERE token_hash = $1 AND NOT revoked RETURNING user_id`, [sha256(token)]);
    return r.rows[0]?.user_id ?? null;
  }

  async function signOut(token: string): Promise<void> {
    await db.query('UPDATE auth_session SET revoked = true WHERE token_hash = $1', [sha256(token)]);
  }

  async function userRow(userId: Id): Promise<FullUserRow> {
    const r = await db.query<FullUserRow>('SELECT * FROM app_user WHERE id = $1', [userId]);
    if (!r.rows[0]) throw notFound('Account');
    return r.rows[0];
  }

  async function getPublicUser(userId: Id): Promise<PublicUser> { return publicUser(await userRow(userId)); }

  async function eligibilityFor(u: FullUserRow, restrictions: { excludedUntil: number | null; excludedPermanently: boolean; awaitingReturn: boolean }): Promise<Eligibility> {
    const base = { state: u.last_state, checkedAt: millis(u.last_location_at) };
    const no = (reason: string): Eligibility => ({ ...base, canPlay: false, reason });
    if (u.status !== 'active') return no('Your account is suspended.');
    if (restrictions.excludedPermanently) return no('You have blocked play on this account.');
    if (restrictions.excludedUntil && restrictions.excludedUntil > now()) return no(`You are on a break until ${new Date(restrictions.excludedUntil).toLocaleString('en-US')}.`);
    if (restrictions.awaitingReturn) return no('Your break is over. Open "Limits and breaks" and confirm that you want to play again.');
    if (config.realMoney && u.identity_status !== 'verified') return no('Verify your identity to sit at a table.');
    if (!u.last_state || !u.last_location_at) return no('Confirm your location to sit at a table.');
    if (now() - u.last_location_at.getTime() > config.locationMaxAgeMs) return no('Your location check is out of date. Confirm it again to sit at a table.');
    const rule = await db.query<{ enabled: boolean; name: string }>('SELECT enabled, name FROM state_rule WHERE code = $1', [u.last_state]);
    if (!rule.rows[0]?.enabled) return no(`Tables are not open in ${rule.rows[0]?.name ?? u.last_state} yet.`);
    return { ...base, canPlay: true, reason: null };
  }

  async function getMe(userId: Id): Promise<Me> {
    const u = await userRow(userId);
    const [balances, limits, restrictions] = await Promise.all([wallet.balances(userId), wallet.limits(userId), wallet.restrictions(userId)]);
    return {
      user: publicUser(u), phoneLast4: u.phone_last4, identity: u.identity_status as IdentityStatus, status: u.status,
      restrictions: { ...restrictions, suspended: u.status === 'suspended', suspensionReason: u.suspension_reason },
      eligibility: await eligibilityFor(u, restrictions),
      limits, balance: balances.balance, realMoney: config.realMoney, isAdmin: u.is_admin,
    };
  }

  /**
   * The ledger's question before any real-money movement. Returns null to allow, or a reason code.
   * Withdrawing never needs a fresh location: a player who has travelled can still get their money out.
   */
  async function realMoneyRefusal(userId: Id, action: 'deposit' | 'withdraw' | 'buy_in'): Promise<string | null> {
    const u = await userRow(userId);
    if (u.status !== 'active') return 'suspended';
    if (u.identity_status !== 'verified') return 'identity_required';
    if (action === 'withdraw') return null;
    if (!u.last_state || !u.last_location_at || now() - u.last_location_at.getTime() > config.locationMaxAgeMs) return 'location_required';
    const rule = await db.query<{ enabled: boolean }>('SELECT enabled FROM state_rule WHERE code = $1', [u.last_state]);
    return rule.rows[0]?.enabled ? null : 'state_closed';
  }

  /** Throws unless the account may sit at a table right now. Called again at every sit-down. */
  async function assertCanPlay(userId: Id): Promise<void> {
    const me = await getMe(userId);
    if (me.restrictions.suspended) throw new AppError('suspended', 'Your account is suspended.');
    if (!me.eligibility.canPlay) {
      const excluded = me.restrictions.excludedPermanently || me.restrictions.awaitingReturn || (me.restrictions.excludedUntil ?? 0) > now();
      throw new AppError(excluded ? 'excluded' : 'notEligible', me.eligibility.reason ?? 'You cannot sit at a table right now.');
    }
  }

  async function updateProfile(userId: Id, patch: { displayName?: string; avatar?: number; look?: string }): Promise<void> {
    if (patch.displayName !== undefined) {
      const name = patch.displayName.trim();
      if (name.length < 2 || name.length > 24) throw invalid('Display name: 2 to 24 characters.');
      await db.query('UPDATE app_user SET display_name = $2 WHERE id = $1', [userId, name]);
    }
    if (patch.avatar !== undefined) {
      if (!Number.isInteger(patch.avatar) || patch.avatar < 0 || patch.avatar > 63) throw invalid('Unknown avatar.');
      await db.query('UPDATE app_user SET avatar = $2 WHERE id = $1', [userId, patch.avatar]);
    }
    if (patch.look !== undefined) {
      // The code is the client's to draw. The server keeps it as given once its shape is right.
      if (!isLookCode(patch.look)) throw invalid('That avatar could not be saved.');
      await db.query('UPDATE app_user SET look = $2 WHERE id = $1', [userId, patch.look]);
    }
  }

  async function submitIdentity(userId: Id, request: IdentitySubmitRequest): Promise<void> {
    const u = await userRow(userId);
    if (u.identity_status === 'verified') return;
    if (request.legalName.trim().length < 3) throw invalid('Enter your full legal name.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(request.dateOfBirth) || ageOn(request.dateOfBirth, now()) < 18) throw invalid('You must be 18 or over.');
    if (!US_STATES.some(([code]) => code === request.state.toUpperCase())) throw invalid('Enter a two-letter US state.');
    // Personal details go to the vendor only; we keep the vendor's reference and the outcome.
    const result = await deps.identity.submit(userId, request);
    await db.query(
      `INSERT INTO identity_check (user_id, status, vendor, vendor_ref, state, decided_at) VALUES ($1, $2, $3, $4, $5, $6)`,
      [userId, result.status, deps.identity.vendor, result.ref, request.state.toUpperCase(), result.status === 'pending' ? null : new Date(now())],
    );
    await db.query('UPDATE app_user SET identity_status = $2 WHERE id = $1', [userId, result.status]);
    await wallet.audit(`user:${userId}`, 'identity.submit', `user:${userId}`, result.status);
  }

  async function reportLocation(userId: Id, report: LocationReport): Promise<void> {
    const result = await deps.location.resolve(report, { allowDeclared: config.devMode && !config.realMoney });
    const rule = result.state ? (await db.query<{ enabled: boolean }>('SELECT enabled FROM state_rule WHERE code = $1', [result.state])).rows[0] : undefined;
    await db.query(
      'INSERT INTO location_check (user_id, state, allowed, reason, vendor) VALUES ($1, $2, $3, $4, $5)',
      [userId, result.state, !!rule?.enabled, result.reason, deps.location.vendor],
    );
    if (!result.state) throw new AppError('notEligible', result.reason ?? 'Your location could not be confirmed.');
    await db.query('UPDATE app_user SET last_state = $2, last_location_at = $3 WHERE id = $1', [userId, result.state, new Date(now())]);
  }

  async function setSuspended(userId: Id, suspended: boolean, reason: string, actor: string): Promise<void> {
    await userRow(userId);
    await db.query('UPDATE app_user SET status = $2, suspension_reason = $3 WHERE id = $1 AND status <> $4',
      [userId, suspended ? 'suspended' : 'active', suspended ? reason : null, 'closed']);
    await wallet.setSuspended(userId, suspended, reason, actor);
  }

  async function isAdmin(userId: Id): Promise<boolean> { return (await userRow(userId)).is_admin; }

  async function searchUsers(query: string, limit = 50): Promise<FullUserRow[]> {
    const q = `%${query.toLowerCase()}%`;
    const r = await db.query<FullUserRow>(
      `SELECT * FROM app_user WHERE username_lower LIKE $1 OR lower(display_name) LIKE $1 OR phone_last4 = $2 ORDER BY created_at DESC LIMIT $3`,
      [q, query, limit]);
    return r.rows;
  }

  async function findByUsername(username: string): Promise<PublicUser | null> {
    const r = await db.query<UserRow>('SELECT id, username, display_name, avatar, look, identity_status FROM app_user WHERE username_lower = $1', [username.toLowerCase()]);
    return r.rows[0] ? publicUser(r.rows[0]) : null;
  }

  return {
    seedStates, listStates, setState, startAuth, verifyAuth, authenticate, signOut, getMe, getPublicUser, assertCanPlay, realMoneyRefusal,
    updateProfile, submitIdentity, reportLocation, setSuspended, isAdmin, searchUsers, findByUsername, userRow,
  };
}
