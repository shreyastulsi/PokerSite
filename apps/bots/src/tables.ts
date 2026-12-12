import type { TableConfig } from '@poker/protocol';
import type { Style } from './brain';

export interface BotSpec {
  /** The robot's username. */
  name: string;
  style: Style;
  /** Now and then lets its clock run out, to exercise the timeout and sit-out rules. */
  sleepy?: boolean;
  /** Gets up between hands and comes back, to exercise leaving, cashing out and returning. */
  wanders?: boolean;
  /** Only joins in the hands-off check, where no human is there to fill the seat. */
  checkOnly?: boolean;
}

export interface TableSpec {
  name: string;
  /** What this table is there to exercise, for the start-up listing. */
  purpose: string;
  /** Changes to the platform's default table settings. Stakes are always the lowest on offer. */
  settings: Partial<TableConfig>;
  bots: BotSpec[];
}

/** The ready-made tables. Every seat not listed here is left open for people. */
export const TABLES: TableSpec[] = [
  {
    name: "Bots: Hold'em",
    purpose: 'ordinary six-handed play, blinds moving round',
    settings: { game: 'NLH', seats: 6, runItTwice: 'off' },
    bots: [
      { name: 'bot_ada', style: 'caller' },
      { name: 'bot_bo', style: 'mixed' },
      { name: 'bot_cy', style: 'mixed' },
      { name: 'bot_dee', style: 'mixed', sleepy: true },
      { name: 'bot_zed', style: 'mixed', wanders: true, checkOnly: true },
    ],
  },
  {
    name: 'Bots: Heads-up',
    purpose: 'one opponent, fast hands, heads-up blinds',
    settings: { game: 'NLH', seats: 2, runItTwice: 'off' },
    bots: [
      { name: 'bot_eli', style: 'mixed' },
      { name: 'bot_fay', style: 'mixed', checkOnly: true },
    ],
  },
  {
    name: 'Bots: Omaha',
    purpose: 'four-card hands, pot-limit bet sizes',
    settings: { game: 'PLO4', seats: 6, runItTwice: 'off' },
    bots: [
      { name: 'bot_gus', style: 'caller' },
      { name: 'bot_hal', style: 'mixed' },
      { name: 'bot_ivy', style: 'shover' },
    ],
  },
  {
    name: 'Bots: Action',
    purpose: 'all-ins, side pots, straddles, bomb pots, run it twice, busting and rebuying',
    settings: {
      game: 'NLH', seats: 6, straddle: true, runItTwice: 'ask',
      bombPot: { enabled: true, everyHands: 5, anteBigBlinds: 5 },
    },
    bots: [
      { name: 'bot_jo', style: 'shover' },
      { name: 'bot_kit', style: 'shover' },
      { name: 'bot_lou', style: 'mixed' },
      { name: 'bot_max', style: 'caller' },
    ],
  },
];

/** Robots sign in with numbers from the range set aside for fiction (555-0100 to 555-0199). */
export function botPhone(index: number): string {
  return `20255501${String(index).padStart(2, '0')}`;
}
