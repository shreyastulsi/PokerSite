import type { HandHistory } from '@poker/protocol';
import { api } from '@/lib/api';

/**
 * Shared hands by their token, fetched once each. A shared hand never changes, so a chat full of
 * them, or a story opened twice, asks the server only once per hand.
 */
const loaded = new Map<string, Promise<HandHistory>>();

export function loadSharedHand(token: string): Promise<HandHistory> {
  let hand = loaded.get(token);
  if (!hand) {
    hand = api<HandHistory>('GET', `/shared/${encodeURIComponent(token)}`);
    loaded.set(token, hand);
    // A failed fetch is forgotten so the next look tries again.
    hand.catch(() => { if (loaded.get(token) === hand) loaded.delete(token); });
  }
  return hand;
}
