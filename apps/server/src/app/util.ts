import { createHash, randomBytes, randomInt } from 'node:crypto';
import type { PublicUser } from '@poker/protocol';

export const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');
export const newToken = (bytes = 32): string => randomBytes(bytes).toString('base64url');
export const newCode = (): string => randomInt(0, 1_000_000).toString().padStart(6, '0');

const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newInviteCode(length = 8): string {
  let out = '';
  for (let i = 0; i < length; i += 1) out += INVITE_ALPHABET[randomInt(0, INVITE_ALPHABET.length)];
  return out;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** True for text shaped like one of our ids. Checked before an id from a request reaches a uuid column. */
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

export const millis = (d: Date | null | undefined): number | null => (d ? d.getTime() : null);

export interface UserRow {
  id: string; username: string; display_name: string; avatar: number; look: string; identity_status: string;
}
export function publicUser(row: UserRow): PublicUser {
  return { id: row.id, username: row.username, displayName: row.display_name, avatar: row.avatar, look: row.look ?? '', verified: row.identity_status === 'verified' };
}
/** Column list for building a PublicUser from an aliased app_user table. */
export const userCols = (alias: string, prefix = ''): string =>
  ['id', 'username', 'display_name', 'avatar', 'look', 'identity_status'].map((c) => `${alias}.${c} AS "${prefix}${c}"`).join(', ');
export function publicUserFrom(row: Record<string, unknown>, prefix: string): PublicUser {
  return publicUser({
    id: row[`${prefix}id`] as string, username: row[`${prefix}username`] as string, display_name: row[`${prefix}display_name`] as string,
    avatar: row[`${prefix}avatar`] as number, look: row[`${prefix}look`] as string, identity_status: row[`${prefix}identity_status`] as string,
  });
}

/** A small fixed-window limiter kept in memory. Good enough for one process. */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  constructor(private readonly max: number, private readonly windowMs: number) {}
  allow(key: string, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (recent.length >= this.max) { this.hits.set(key, recent); return false; }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 50_000) this.hits.clear();
    return true;
  }
}
