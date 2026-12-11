import { EngineError } from './errors';
import { isCents } from './money';
import type { Game, HandConfig, ResolvedRules } from './types';

function fail(message: string): never {
  throw new EngineError('invalid_config', message);
}

function isGame(value: unknown): value is Game {
  return value === 'NLH' || value === 'PLO4';
}

/** Multiplies a big-blind multiple into cents and insists the result is a whole number of cents. */
function bbToCents(multiple: unknown, bigBlind: number, label: string): number {
  if (typeof multiple !== 'number' || !Number.isFinite(multiple) || multiple <= 0) {
    fail(`${label} must be a positive number of big blinds`);
  }
  const cents = multiple * bigBlind;
  if (!Number.isSafeInteger(cents) || cents <= 0) fail(`${label} x big blind must be a whole number of cents`);
  return cents;
}

/**
 * Validates a `HandConfig` and fills in every default. `bombPot` says whether
 * this hand is a bomb pot, because a bomb pot may be played as a different
 * game from the table's.
 */
export function resolveConfig(config: HandConfig, bombPot = false): ResolvedRules {
  if (typeof config !== 'object' || config === null) fail('config is required');
  if (!isGame(config.game)) fail("game must be 'NLH' or 'PLO4'");
  const smallBlind = config.blinds?.sbCents;
  const bigBlind = config.blinds?.bbCents;
  if (!isCents(smallBlind) || smallBlind <= 0) fail('blinds.sbCents must be a positive whole number of cents');
  if (!isCents(bigBlind) || bigBlind <= 0) fail('blinds.bbCents must be a positive whole number of cents');
  if (smallBlind > bigBlind) fail('the small blind cannot be larger than the big blind');

  const anteType = config.ante?.type ?? 'none';
  if (anteType !== 'none' && anteType !== 'per_player' && anteType !== 'big_blind') fail('unknown ante type');
  const anteCents = anteType === 'none' ? 0 : config.ante?.cents;
  if (!isCents(anteCents)) fail('ante.cents must be a whole number of cents');
  if (anteType !== 'none' && anteCents <= 0) fail('ante.cents must be greater than zero when an ante is on');

  const straddleMode = config.straddle?.mode ?? 'off';
  if (straddleMode !== 'off' && straddleMode !== 'utg_optional') fail('unknown straddle mode');
  const straddleCents = bbToCents(config.straddle?.amountBb ?? 2, bigBlind, 'straddle.amountBb');
  if (straddleMode !== 'off' && straddleCents <= bigBlind) fail('a straddle must be larger than the big blind');

  const boards = config.bombPot?.boards ?? 1;
  if (boards !== 1 && boards !== 2) fail('bombPot.boards must be 1 or 2');
  const bombGame = config.bombPot?.game ?? 'table';
  if (bombGame !== 'table' && !isGame(bombGame)) fail("bombPot.game must be 'table', 'NLH' or 'PLO4'");
  const bombAnteCents = bbToCents(config.bombPot?.anteBb ?? 5, bigBlind, 'bombPot.anteBb');

  const ritMode = config.runItTwice?.mode ?? 'off';
  if (ritMode !== 'off' && ritMode !== 'prompt') fail("runItTwice.mode must be 'off' or 'prompt'");

  const voluntaryShow = config.showdown?.voluntaryShow ?? true;
  if (typeof voluntaryShow !== 'boolean') fail('showdown.voluntaryShow must be a boolean');

  return {
    game: bombPot && bombGame !== 'table' ? bombGame : config.game,
    smallBlind,
    bigBlind,
    ante: { type: anteType, cents: anteCents },
    straddle: { mode: straddleMode, amountCents: straddleCents, mandatory: config.straddle?.mandatory === true },
    bombPot: { anteCents: bombAnteCents, boards },
    runItTwice: ritMode,
    voluntaryShow,
  };
}
