import type { FastifyInstance, FastifyRequest } from 'fastify';
import type {
  AdminUserRow, AdminWithdrawalRow, AuthVerifyRequest, CreateGroupRequest, DepositRequest, ExclusionPeriod, GameType, Id,
  IdentitySubmitRequest, IdentityStatus, LocationReport, SetLimitsRequest, ShareHandRequest, TableConfig, WalletView, WithdrawalRequest,
} from '@poker/protocol';
import type { Accounts } from './app/accounts';
import type { Groups } from './app/groups';
import type { History } from './app/history';
import type { Social } from './app/social';
import type { Stories } from './app/stories';
import { publicUser } from './app/util';
import { platformConfig, type ServerConfig } from './config';
import { AppError, forbidden, invalid } from './errors';
import type { Gateway } from './gateway';
import type { WalletPort } from './ports';
import type { TableManager } from './tables/types';

export interface HttpDeps {
  config: ServerConfig; accounts: Accounts; groups: Groups; social: Social; history: History; stories: Stories;
  wallet: WalletPort; tables: TableManager; gateway: Gateway;
}

const EXCLUSION_PERIODS: ExclusionPeriod[] = ['24h', '7d', '30d', '6m', '1y', 'permanent'];

export function registerHttp(app: FastifyInstance, deps: HttpDeps): void {
  const { config, accounts, groups, social, history, stories, wallet, tables, gateway } = deps;

  const bearer = (req: FastifyRequest): string | null => {
    const header = req.headers.authorization;
    return header?.startsWith('Bearer ') ? header.slice(7) : null;
  };
  async function user(req: FastifyRequest): Promise<Id> {
    const id = await accounts.authenticate(bearer(req));
    if (!id) throw new AppError('unauthenticated', 'Sign in again.');
    return id;
  }
  async function optionalUser(req: FastifyRequest): Promise<Id | null> { return accounts.authenticate(bearer(req)); }
  /** Admin access: the admin token header, or a signed-in account flagged as admin. Returns the actor label. */
  async function admin(req: FastifyRequest): Promise<string> {
    const token = req.headers['x-admin-token'];
    if (typeof token === 'string' && token.length > 0 && token === config.adminToken) return 'admin:token';
    const id = await optionalUser(req);
    if (id && (await accounts.isAdmin(id))) return `admin:${id}`;
    throw forbidden('Admin access only.');
  }
  const body = <T>(req: FastifyRequest): T => {
    if (typeof req.body !== 'object' || req.body === null) throw invalid('Missing request body.');
    return req.body as T;
  };
  const cents = (value: unknown): number => {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) throw invalid('Enter a valid amount.');
    return value;
  };
  const param = (req: FastifyRequest, name: string): string => (req.params as Record<string, string>)[name] ?? '';

  // ---- public
  app.get('/health', async () => ({ ok: true }));
  app.get('/config', async () => platformConfig(config, await accounts.listStates(), wallet.fees));

  // ---- auth and account
  app.post('/auth/start', async (req) => accounts.startAuth(String(body<{ phone: string }>(req).phone ?? ''), req.ip));
  app.post('/auth/verify', async (req) => {
    const result = await accounts.verifyAuth(body<AuthVerifyRequest>(req));
    return { token: result.token, me: await accounts.getMe(result.userId) };
  });
  app.post('/auth/sign-out', async (req) => {
    const token = bearer(req);
    const id = await user(req);
    if (token) await accounts.signOut(token);
    gateway.closeUser(id);
    return { ok: true };
  });
  app.get('/me', async (req) => accounts.getMe(await user(req)));
  app.post('/me/profile', async (req) => {
    const id = await user(req);
    await accounts.updateProfile(id, body(req));
    return accounts.getMe(id);
  });
  app.post('/me/identity', async (req) => {
    const id = await user(req);
    await accounts.submitIdentity(id, body<IdentitySubmitRequest>(req));
    return accounts.getMe(id);
  });
  app.post('/me/location', async (req) => {
    const id = await user(req);
    await accounts.reportLocation(id, body<LocationReport>(req));
    const me = await accounts.getMe(id);
    // Moving somewhere tables are closed takes the player off their seats.
    if (!me.eligibility.canPlay) await tables.removeUser(id, me.eligibility.reason ?? 'Location changed.');
    return me;
  });
  app.post('/me/limits', async (req) => {
    const id = await user(req);
    const b = body<SetLimitsRequest>(req);
    for (const v of [b.daily, b.weekly, b.monthly]) if (v !== null && v !== undefined) cents(v);
    await wallet.setLimits(id, { daily: b.daily ?? null, weekly: b.weekly ?? null, monthly: b.monthly ?? null });
    return accounts.getMe(id);
  });
  app.post('/me/limits/confirm', async (req) => {
    const id = await user(req);
    await wallet.confirmLimits(id);
    return accounts.getMe(id);
  });
  app.post('/me/exclusion/return', async (req) => {
    const id = await user(req);
    await wallet.endExclusion(id);
    return accounts.getMe(id);
  });
  app.post('/me/exclusion', async (req) => {
    const id = await user(req);
    const period = body<{ period: ExclusionPeriod }>(req).period;
    if (!EXCLUSION_PERIODS.includes(period)) throw invalid('Choose a period.');
    await wallet.exclude(id, period);
    // A break starts now: chips at tables go back to the wallet, which stays withdrawable.
    await tables.removeUser(id, 'You started a break.');
    return accounts.getMe(id);
  });

  // ---- groups
  app.get('/groups', async (req) => groups.list(await user(req)));
  app.post('/groups', async (req) => groups.create(await user(req), body<CreateGroupRequest>(req)));
  app.get('/groups/:id', async (req) => groups.detail(await user(req), param(req, 'id')));
  app.post('/groups/:id/join', async (req) => groups.join(await user(req), param(req, 'id'), (req.body as { inviteCode?: string } | null)?.inviteCode));
  app.post('/groups/:id/leave', async (req) => { await groups.leave(await user(req), param(req, 'id')); return { ok: true }; });
  app.post('/groups/:id/members/:userId', async (req) => {
    await groups.setRole(await user(req), param(req, 'id'), param(req, 'userId'), body<{ role: 'admin' | 'member' }>(req).role);
    return { ok: true };
  });
  app.delete('/groups/:id/members/:userId', async (req) => {
    await groups.removeMember(await user(req), param(req, 'id'), param(req, 'userId'));
    return { ok: true };
  });
  app.get('/invites/:code', async (req) => groups.byInvite(await optionalUser(req), param(req, 'code')));

  // ---- tables
  app.post('/groups/:id/tables', async (req) => {
    const id = await user(req);
    await groups.assertMember(id, param(req, 'id'));
    return tables.create(id, param(req, 'id'), body<TableConfig>(req));
  });
  app.get('/tables', async (req) => {
    const id = await user(req);
    const game = (req.query as { game?: string }).game;
    const mine = await groups.list(id);
    return tables.listOpen(mine.mine.map((g) => g.id), game === 'NLH' || game === 'PLO4' ? (game as GameType) : null);
  });
  app.get('/tables/mine', async (req) => tables.listForUser(await user(req)));

  // ---- chat and friends
  app.get('/chat/:channel', async (req) => social.history(await user(req), param(req, 'channel')));
  app.get('/friends', async (req) => social.friends(await user(req)));
  app.post('/friends', async (req) => {
    const id = await user(req);
    const target = await accounts.findByUsername(String(body<{ username: string }>(req).username ?? ''));
    if (!target) throw new AppError('notFound', 'Nobody has that username.');
    await social.requestFriend(id, target.id);
    return { ok: true };
  });
  app.get('/people/search', async (req) => social.searchPeople(await user(req), String((req.query as { q?: string }).q ?? '')));
  app.get('/people/suggested', async (req) => social.suggestedPeople(await user(req)));
  app.post('/friends/:userId/accept', async (req) => { await social.acceptFriend(await user(req), param(req, 'userId')); return { ok: true }; });
  app.delete('/friends/:userId', async (req) => { await social.removeFriend(await user(req), param(req, 'userId')); return { ok: true }; });

  // ---- hand history
  app.get('/hands', async (req) => history.listFor(await user(req)));
  app.get('/me/stats', async (req) => history.stats(await user(req)));
  app.get('/hands/:id', async (req) => history.get(await user(req), param(req, 'id')));
  app.post('/hands/:id/share', async (req) => ({ token: await history.share(await user(req), param(req, 'id')) }));
  app.get('/shared/:token', async (req) => history.shared(param(req, 'token')));

  // ---- sharing a hand with friends, stories, the inbox
  app.post('/hands/:id/send', async (req) => stories.shareHand(await user(req), param(req, 'id'), body<ShareHandRequest>(req)));
  app.get('/stories', async (req) => stories.feed(await user(req)));
  app.delete('/stories/:id', async (req) => { await stories.remove(await user(req), param(req, 'id')); return { ok: true }; });
  app.get('/messages', async (req) => social.conversations(await user(req)));

  // ---- wallet
  async function walletView(id: Id): Promise<WalletView> {
    const [b, limits] = await Promise.all([wallet.balances(id), wallet.limits(id)]);
    return { ...b, limits, realMoney: config.realMoney };
  }
  /** Deposits and withdrawals need a verified identity first, so nobody is surprised at withdrawal time. */
  async function assertCashier(id: Id): Promise<void> {
    if (!config.realMoney) throw forbidden('This build runs on play money. Deposits and withdrawals are switched off.');
    const me = await accounts.getMe(id);
    if (me.restrictions.suspended) throw new AppError('suspended', 'Your account is suspended.');
    if (me.identity !== 'verified') throw new AppError('identityRequired', 'Verify your identity first.');
  }
  app.get('/wallet', async (req) => walletView(await user(req)));
  app.get('/wallet/transactions', async (req) => wallet.transactions(await user(req), 100));
  app.post('/wallet/grant', async (req) => {
    const id = await user(req);
    await wallet.grantPlayMoney(id);
    void gateway.pushMe(id);
    return walletView(id);
  });
  app.post('/wallet/deposits/quote', async (req) => {
    await user(req);
    const b = body<DepositRequest>(req);
    return wallet.quoteDeposit(cents(b.amount), b.method);
  });
  app.post('/wallet/withdrawals/quote', async (req) => {
    await user(req);
    const b = body<WithdrawalRequest>(req);
    return wallet.quoteWithdrawal(cents(b.amount), b.speed);
  });
  app.post('/wallet/deposits', async (req) => {
    const id = await user(req);
    await assertCashier(id);
    const b = body<DepositRequest>(req);
    if (typeof b.idempotencyKey !== 'string' || b.idempotencyKey.length < 8) throw invalid('Missing request key.');
    const result = await wallet.deposit(id, cents(b.amount), b.method, b.idempotencyKey);
    void gateway.pushMe(id);
    return result;
  });
  app.post('/wallet/withdrawals', async (req) => {
    const id = await user(req);
    await assertCashier(id);
    const b = body<WithdrawalRequest>(req);
    if (typeof b.idempotencyKey !== 'string' || b.idempotencyKey.length < 8) throw invalid('Missing request key.');
    const result = await wallet.withdraw(id, cents(b.amount), b.speed, b.idempotencyKey);
    void gateway.pushMe(id);
    return result;
  });

  // ---- admin
  app.get('/admin/api/states', async (req) => { await admin(req); return accounts.listStates(); });
  app.post('/admin/api/states/:code', async (req) => {
    const actor = await admin(req);
    const enabled = body<{ enabled: boolean }>(req).enabled === true;
    await accounts.setState(param(req, 'code'), enabled, actor);
    // Switching a state off takes effect at once, with no app release.
    if (!enabled) await tables.recheckEligibility('Tables are no longer open in your state.');
    return accounts.listStates();
  });
  app.get('/admin/api/users', async (req) => {
    await admin(req);
    const rows = await accounts.searchUsers(String((req.query as { q?: string }).q ?? ''));
    return Promise.all(rows.map(async (u): Promise<AdminUserRow> => {
      const b = await wallet.balances(u.id);
      return {
        user: publicUser(u), phoneLast4: u.phone_last4, identity: u.identity_status as IdentityStatus, status: u.status,
        balance: b.balance, held: b.held, state: u.last_state, createdAt: u.created_at.getTime(),
      };
    }));
  });
  app.post('/admin/api/users/:id/suspend', async (req) => {
    const actor = await admin(req);
    const reason = String(body<{ reason: string }>(req).reason ?? '').trim();
    if (reason.length < 3) throw invalid('Give a reason.');
    await accounts.setSuspended(param(req, 'id'), true, reason, actor);
    await tables.removeUser(param(req, 'id'), 'Your account was suspended.');
    void gateway.pushMe(param(req, 'id'));
    return { ok: true };
  });
  app.post('/admin/api/users/:id/unsuspend', async (req) => {
    const actor = await admin(req);
    await accounts.setSuspended(param(req, 'id'), false, '', actor);
    void gateway.pushMe(param(req, 'id'));
    return { ok: true };
  });
  app.post('/admin/api/users/:id/hold', async (req) => {
    const actor = await admin(req);
    const b = body<{ amount: number; reason: string }>(req);
    if (String(b.reason ?? '').trim().length < 3) throw invalid('Give a reason.');
    await wallet.adminHold(param(req, 'id'), cents(b.amount), b.reason, actor);
    void gateway.pushMe(param(req, 'id'));
    return { ok: true };
  });
  app.post('/admin/api/users/:id/release', async (req) => {
    const actor = await admin(req);
    await wallet.adminReleaseHolds(param(req, 'id'), actor);
    void gateway.pushMe(param(req, 'id'));
    return { ok: true };
  });
  app.get('/admin/api/withdrawals', async (req) => {
    await admin(req);
    const rows = await wallet.adminWithdrawals('review');
    return Promise.all(rows.map(async (w): Promise<AdminWithdrawalRow> => ({ ...w, user: await accounts.getPublicUser(w.userId) })));
  });
  app.post('/admin/api/withdrawals/:id', async (req) => {
    const actor = await admin(req);
    const b = body<{ approve: boolean; reason?: string }>(req);
    await wallet.adminDecideWithdrawal(param(req, 'id'), b.approve === true, actor, String(b.reason ?? ''));
    return { ok: true };
  });
  app.get('/admin/api/tables', async (req) => {
    await admin(req);
    return tables.listAll();
  });
  app.post('/admin/api/tables/:id/close', async (req) => {
    const actor = await admin(req);
    await tables.close(param(req, 'id'), 'Closed by an administrator.');
    await wallet.audit(actor, 'table.close', `table:${param(req, 'id')}`, '');
    return { ok: true };
  });
  app.get('/admin/api/groups', async (req) => { await admin(req); return groups.adminList(); });
  app.post('/admin/api/groups/:id/close', async (req) => {
    const actor = await admin(req);
    const id = param(req, 'id');
    const reason = String(body<{ reason?: string }>(req).reason ?? '');
    await groups.adminClose(id, reason);
    for (const table of tables.tablesInGroup(id)) await tables.close(table.id, 'This group was closed by an administrator.');
    await wallet.audit(actor, 'group.close', `group:${id}`, reason);
    return { ok: true };
  });
  app.post('/admin/api/groups/:id/reopen', async (req) => {
    const actor = await admin(req);
    await groups.adminReopen(param(req, 'id'));
    await wallet.audit(actor, 'group.reopen', `group:${param(req, 'id')}`, '');
    return { ok: true };
  });
  // Set-up for demos and tests: make two accounts friends without a request. Play-money servers only.
  app.post('/admin/api/dev/friendships', async (req) => {
    await admin(req);
    if (config.realMoney) throw forbidden('Not available while real money is on.');
    const { userId, friendId } = body<{ userId: string; friendId: string }>(req);
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (typeof userId !== 'string' || typeof friendId !== 'string' || !uuid.test(userId) || !uuid.test(friendId)) throw invalid('Two account ids are needed.');
    await accounts.userRow(userId);
    await accounts.userRow(friendId);
    await social.linkFriends(userId, friendId);
    return { ok: true };
  });
  app.get('/admin/api/audit', async (req) => { await admin(req); return wallet.adminAudit(200); });
  app.get('/admin/api/reconcile', async (req) => { await admin(req); return wallet.reconcile(tables.totals()); });
}
