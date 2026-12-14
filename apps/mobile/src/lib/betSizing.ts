/**
 * The sums behind the bet-size panel. The server decides what is legal; this only keeps what the
 * player is offered inside the bounds the server sent, so a tap never asks for an amount that
 * would be refused.
 */
export interface RaiseBounds {
  /** "Raise to" bounds: the total the player's bet for this street becomes. Equal when the only raise is all-in. */
  minRaiseTo: number; maxRaiseTo: number;
  /** The pot once the player has called, which the pot-fraction shortcuts are fractions of. */
  potAfterCall: number;
}

/** The nearest whole-cent amount inside the bounds. Anything that is not a number becomes the minimum. */
export function clampRaise(bounds: RaiseBounds, amount: number): number {
  if (!Number.isFinite(amount)) return bounds.minRaiseTo;
  return Math.max(bounds.minRaiseTo, Math.min(bounds.maxRaiseTo, Math.round(amount)));
}

/** A pot-fraction shortcut: call first, then raise by that share of the pot. */
export function potRaise(bounds: RaiseBounds, currentBet: number, fraction: number): number {
  return clampRaise(bounds, currentBet + fraction * bounds.potAfterCall);
}

/** What the player typed in dollars, as an amount inside the bounds. Null when it is not a number. */
export function typedRaise(bounds: RaiseBounds, text: string): number | null {
  const dollars = parseFloat(text.replace(/[$,\s]/g, ''));
  return Number.isFinite(dollars) ? clampRaise(bounds, Math.round(dollars * 100)) : null;
}

export const PRESETS: { label: string; says: string; fraction: number }[] = [
  { label: '½', says: 'Half the pot', fraction: 0.5 }, { label: '¾', says: 'Three quarters of the pot', fraction: 0.75 }, { label: 'Pot', says: 'The pot', fraction: 1 },
];
