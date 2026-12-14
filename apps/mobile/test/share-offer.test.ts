import { describe, expect, it } from 'vitest';
import { offeredHand, shareableHand } from '../src/lib/shareOffer';

const won = { handId: 'h1', net: 63 };

describe('the offer to share a hand', () => {
  it('shows once the hand on screen is over, and between hands', () => {
    expect(offeredHand(true, won, { handId: 'h1', over: true })).toEqual(won);
    expect(offeredHand(true, won, null)).toEqual(won);
  });

  it('waits while an all-in board is still being shown', () => {
    expect(offeredHand(true, won, { handId: 'h1', over: false })).toBeNull();
    expect(shareableHand(won, { handId: 'h1', over: false })).toBeNull();
  });

  it('goes away when the next hand is dealt, but the hand can still be shared from the menu', () => {
    expect(offeredHand(true, won, { handId: 'h2', over: false })).toBeNull();
    expect(offeredHand(true, won, { handId: 'h2', over: true })).toBeNull();
    expect(shareableHand(won, { handId: 'h2', over: false })).toEqual(won);
  });

  it('never shows when the player turned the asking off', () => {
    expect(offeredHand(false, won, { handId: 'h1', over: true })).toBeNull();
    expect(offeredHand(false, won, null)).toBeNull();
    expect(shareableHand(won, null)).toEqual(won);
  });

  it('offers nothing before a hand was played, or for a hand I had no stake in', () => {
    expect(offeredHand(true, null, null)).toBeNull();
    expect(offeredHand(true, { handId: 'h1', net: null }, null)).toBeNull();
    expect(shareableHand({ handId: 'h1', net: null }, null)).toBeNull();
  });
});
