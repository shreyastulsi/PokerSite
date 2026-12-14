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
  /** Becomes a friend of every person who signs up, so a new account has friends to see playing. */
  friend?: boolean;
}

export interface GroupSpec {
  name: string;
  description: string;
}

export interface TableSpec {
  name: string;
  /** What this table is there to exercise, for the start-up listing. */
  purpose: string;
  /** Changes to the platform's default table settings. Blinds and buy-ins come from `stake`. */
  settings: Partial<TableConfig>;
  /** Which of the server's blind levels to play, counted from the smallest (0). Left out: the smallest. */
  stake?: number;
  /** The public group the table belongs to, by name (see GROUPS). Left out: the main room. */
  group?: string;
  bots: BotSpec[];
  /**
   * Robots from other tables who also sit here, by username, so some robots play two tables at once and a
   * friends list shows what that looks like. Only where people are expected: the hands-off check leaves them out.
   */
  guests?: string[];
}

/** Public groups the robots run besides the main room, so there are groups to find and join. */
export const GROUPS: GroupSpec[] = [
  { name: 'Night Owls', description: 'Small-stakes games that run late. Hold\'em and Omaha, robots keep the seats warm.' },
  { name: 'Omaha Club', description: 'Four cards only. Pot-limit Omaha at two levels, six-handed and heads-up.' },
  { name: 'High Tide', description: 'The bigger games: a nine-handed table and a deep six-max.' },
];

/** The ready-made tables. Every seat not listed here is left open for people. */
export const TABLES: TableSpec[] = [
  {
    name: "Bots: Hold'em",
    purpose: 'ordinary six-handed play, blinds moving round',
    settings: { game: 'NLH', seats: 6, runItTwice: 'off' },
    bots: [
      { name: 'bot_ada', style: 'caller', friend: true },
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
      { name: 'bot_eli', style: 'mixed', friend: true },
      { name: 'bot_fay', style: 'mixed', checkOnly: true },
    ],
  },
  {
    name: 'Bots: Omaha',
    purpose: 'four-card hands, pot-limit bet sizes',
    settings: { game: 'PLO4', seats: 6, runItTwice: 'off' },
    guests: ['bot_ada'],
    bots: [
      { name: 'bot_gus', style: 'caller' },
      { name: 'bot_hal', style: 'mixed' },
      { name: 'bot_ivy', style: 'shover', friend: true },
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
      { name: 'bot_jo', style: 'shover', friend: true },
      { name: 'bot_kit', style: 'shover' },
      { name: 'bot_lou', style: 'mixed' },
      { name: 'bot_max', style: 'caller' },
    ],
  },
  // New tables go below this line: a robot's phone number comes from its place in this list.
  {
    name: 'Bots: Quarter game',
    purpose: 'a bigger blind level in the main room',
    settings: { game: 'NLH', seats: 6, runItTwice: 'off' },
    stake: 2,
    guests: ['bot_jo'],
    bots: [
      { name: 'bot_nia', style: 'mixed', friend: true },
      { name: 'bot_oz', style: 'caller' },
      { name: 'bot_pam', style: 'mixed' },
    ],
  },
  {
    name: "Owls: Hold'em",
    purpose: 'a table in a public group',
    settings: { game: 'NLH', seats: 6, runItTwice: 'off' },
    stake: 1,
    group: 'Night Owls',
    bots: [
      { name: 'bot_quin', style: 'mixed', friend: true },
      { name: 'bot_ray', style: 'caller' },
      { name: 'bot_sue', style: 'shover' },
    ],
  },
  {
    name: 'Owls: Omaha',
    purpose: 'Omaha in a public group',
    settings: { game: 'PLO4', seats: 6, runItTwice: 'off' },
    stake: 1,
    group: 'Night Owls',
    bots: [
      { name: 'bot_tom', style: 'mixed' },
      { name: 'bot_uma', style: 'caller', friend: true },
      { name: 'bot_vic', style: 'mixed' },
    ],
  },
  {
    name: 'Club: Pot-Limit',
    purpose: 'Omaha at a middle blind level',
    settings: { game: 'PLO4', seats: 6, runItTwice: 'ask' },
    stake: 2,
    group: 'Omaha Club',
    bots: [
      { name: 'bot_wes', style: 'mixed', friend: true },
      { name: 'bot_xan', style: 'caller' },
      { name: 'bot_yul', style: 'mixed' },
    ],
  },
  {
    name: 'Club: Heads-up',
    purpose: 'a full table: both seats taken',
    settings: { game: 'PLO4', seats: 2, runItTwice: 'off' },
    stake: 3,
    group: 'Omaha Club',
    bots: [
      { name: 'bot_abe', style: 'mixed' },
      { name: 'bot_bea', style: 'mixed' },
    ],
  },
  {
    name: 'Tide: Full ring',
    purpose: 'nine seats',
    settings: { game: 'NLH', seats: 9, runItTwice: 'off' },
    stake: 3,
    group: 'High Tide',
    bots: [
      { name: 'bot_cal', style: 'mixed', friend: true },
      { name: 'bot_dot', style: 'caller' },
      { name: 'bot_ed', style: 'mixed' },
      { name: 'bot_flo', style: 'shover' },
      { name: 'bot_gil', style: 'mixed' },
    ],
  },
  {
    name: 'Tide: Deep',
    purpose: 'the biggest blinds the robots play',
    settings: { game: 'NLH', seats: 6, straddle: true, runItTwice: 'ask' },
    stake: 4,
    group: 'High Tide',
    guests: ['bot_cal'],
    bots: [
      { name: 'bot_hope', style: 'mixed', friend: true },
      { name: 'bot_ike', style: 'caller' },
      { name: 'bot_jan', style: 'mixed' },
    ],
  },
];

/**
 * Robots that never sit down. They are there so a friends list shows every state:
 * friends at a table (above), friends who are online but not playing, and friends who are offline.
 */
export const LOUNGERS: { name: string; online: boolean }[] = [
  { name: 'bot_kai', online: true },
  { name: 'bot_lea', online: true },
  { name: 'bot_moe', online: false },
  { name: 'bot_nan', online: false },
];

/** "bot_ada" is shown as plain "Ada". Robots only run in development; the username still starts with "bot_". */
export function botDisplayName(username: string): string {
  const name = username.replace(/^bot_/, '');
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

/** Robots sign in with numbers from the range set aside for fiction (555-0100 to 555-0199). */
export function botPhone(index: number): string {
  return `20255501${String(index).padStart(2, '0')}`;
}
