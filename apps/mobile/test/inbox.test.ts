import { describe, expect, it } from 'vitest';
import { handShareText, handShareToken } from '@poker/protocol';
import { ago, isUnread, newest, previewText } from '../src/lib/inbox';
import { stickerText } from '../src/lib/stickers';

const user = { id: 'u1', username: 'maya', displayName: 'Maya', avatar: 0, verified: true, look: '' };

describe('a shared hand in a chat', () => {
  it('travels as a message that is only the share code', () => {
    expect(handShareToken(handShareText('abc123DEF'))).toBe('abc123DEF');
  });
  it('is not found in ordinary talk, or in a message that only mentions one', () => {
    expect(handShareToken('nice hand')).toBeNull();
    expect(handShareToken(`look ${handShareText('abc123')}`)).toBeNull();
    expect(handShareToken('[hand:]')).toBeNull();
    expect(handShareToken('[hand:../../x]')).toBeNull();
  });
});

describe('the one-line preview of a message', () => {
  it('names hands and stickers instead of showing their codes', () => {
    expect(previewText(handShareText('abc123'))).toBe('Shared a hand');
    expect(previewText(stickerText('gg'))).toBe('Sticker: GG');
    expect(previewText('see you at 8')).toBe('see you at 8');
  });
});

describe('unread conversations', () => {
  it('are the ones whose last message is theirs and newer than my last look', () => {
    expect(isUnread({ user, lastAt: 2000, fromMe: false }, {})).toBe(true);
    expect(isUnread({ user, lastAt: 2000, fromMe: false }, { u1: 1000 })).toBe(true);
    expect(isUnread({ user, lastAt: 2000, fromMe: false }, { u1: 2000 })).toBe(false);
    expect(isUnread({ user, lastAt: 2000, fromMe: true }, {})).toBe(false);
  });
  it('remember only the newest looks', () => {
    expect(newest({ a: 1, b: 3, c: 2 }, 2)).toEqual({ b: 3, c: 2 });
  });
});

describe('how long ago', () => {
  it('is short and never negative', () => {
    const now = 10 * 24 * 3600_000;
    expect(ago(now + 5000, now)).toBe('now');
    expect(ago(now - 30_000, now)).toBe('now');
    expect(ago(now - 5 * 60_000, now)).toBe('5m');
    expect(ago(now - 3 * 3600_000, now)).toBe('3h');
    expect(ago(now - 50 * 3600_000, now)).toBe('2d');
  });
});
