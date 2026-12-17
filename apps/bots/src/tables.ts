import type { TableConfig } from '@poker/protocol';
import type { Style } from './brain';

export interface BotSpec {
  /** The robot's first name, in small letters. Its display name and its username are made from it (see botDisplayName, botUsername). */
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
  /**
   * The robot's own place in the phone numbers (see botPhone). Left out, it is counted from the robot's place in TABLES.
   * A robot added after the loungers were numbered carries its own, so nobody already signed up changes number.
   */
  phone?: number;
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
  /** Override the standard stack limits, in big blinds. */
  buyInBB?: [number, number];
  /** The public group the table belongs to, by name (see GROUPS). Left out: the main room. */
  group?: string;
  bots: BotSpec[];
  /**
   * Robots from other tables who also sit here, by name, so some robots play two tables at once and a
   * friends list shows what that looks like. Only where people are expected: the hands-off check leaves them out.
   */
  guests?: string[];
}

/** Public groups the robots run besides the main room, so there are groups to find and join. */
export const GROUPS: GroupSpec[] = [
  { name: 'Night Owls', description: 'Small-stakes games that run late. Hold\'em and Omaha, most nights.' },
  { name: 'Omaha Club', description: 'Four cards only. Pot-limit Omaha at two levels, six-handed and heads-up.' },
  { name: 'High Tide', description: 'The bigger games: a nine-handed table and a deep six-max.' },
];

/** The $5/$10 level: its place in the server's list of stakes. */
const FIVE_TEN = 6;

/** The ready-made tables. Every seat not listed here is left open for people. */
export const TABLES: TableSpec[] = [
  {
    name: "Friday Night Hold'em",
    purpose: 'ordinary six-handed play, blinds moving round',
    settings: { game: 'NLH', seats: 6, runItTwice: 'off' },
    bots: [
      { name: 'ada', style: 'caller', friend: true },
      { name: 'bo', style: 'mixed' },
      { name: 'cy', style: 'mixed' },
      { name: 'dee', style: 'mixed', sleepy: true },
      { name: 'zed', style: 'mixed', wanders: true, checkOnly: true },
    ],
  },
  {
    name: 'Heads-up Grudge Match',
    purpose: 'one opponent, fast hands, heads-up blinds',
    settings: { game: 'NLH', seats: 2, runItTwice: 'off' },
    bots: [
      { name: 'eli', style: 'mixed', friend: true },
      { name: 'fay', style: 'mixed', checkOnly: true },
    ],
  },
  {
    name: 'Four Card Friday',
    purpose: 'four-card hands, pot-limit bet sizes',
    settings: { game: 'PLO4', seats: 6, runItTwice: 'off' },
    guests: ['ada'],
    bots: [
      { name: 'gus', style: 'caller' },
      { name: 'hal', style: 'mixed' },
      { name: 'ivy', style: 'shover', friend: true },
    ],
  },
  {
    name: 'Action Only',
    purpose: 'all-ins, side pots, straddles, bomb pots, run it twice, busting and rebuying',
    settings: {
      game: 'NLH', seats: 6, straddle: true, runItTwice: 'ask',
      bombPot: { enabled: true, everyHands: 5, anteBigBlinds: 5 },
    },
    bots: [
      { name: 'jo', style: 'shover', friend: true },
      { name: 'kit', style: 'shover' },
      { name: 'lou', style: 'mixed' },
      { name: 'max', style: 'caller' },
    ],
  },
  // New tables go below this line: a robot's phone number comes from its place in this list.
  {
    name: 'Quarter Game',
    purpose: 'a bigger blind level in the main room',
    settings: { game: 'NLH', seats: 6, runItTwice: 'off' },
    stake: 2,
    guests: ['jo'],
    bots: [
      { name: 'nia', style: 'mixed', friend: true },
      { name: 'oz', style: 'caller' },
      { name: 'pam', style: 'mixed' },
    ],
  },
  {
    name: "Owls: Hold'em",
    purpose: 'a table in a public group',
    settings: { game: 'NLH', seats: 6, runItTwice: 'off' },
    stake: 1,
    group: 'Night Owls',
    bots: [
      { name: 'quin', style: 'mixed', friend: true },
      { name: 'ray', style: 'caller' },
      { name: 'sue', style: 'shover' },
    ],
  },
  {
    name: 'Owls: Omaha',
    purpose: 'Omaha in a public group',
    settings: { game: 'PLO4', seats: 6, runItTwice: 'off' },
    stake: 1,
    group: 'Night Owls',
    bots: [
      { name: 'tom', style: 'mixed' },
      { name: 'uma', style: 'caller', friend: true },
      { name: 'vic', style: 'mixed' },
    ],
  },
  {
    name: 'Club: Pot-Limit',
    purpose: 'Omaha at a middle blind level',
    settings: { game: 'PLO4', seats: 6, runItTwice: 'ask' },
    stake: 2,
    group: 'Omaha Club',
    bots: [
      { name: 'wes', style: 'mixed', friend: true },
      { name: 'xan', style: 'caller' },
      { name: 'yul', style: 'mixed' },
    ],
  },
  {
    name: 'Club: Heads-up',
    purpose: 'a full table: both seats taken',
    settings: { game: 'PLO4', seats: 2, runItTwice: 'off' },
    stake: 3,
    group: 'Omaha Club',
    bots: [
      { name: 'abe', style: 'mixed' },
      { name: 'bea', style: 'mixed' },
    ],
  },
  {
    name: 'Tide: Full ring',
    purpose: 'nine seats',
    settings: { game: 'NLH', seats: 9, runItTwice: 'off' },
    stake: 3,
    group: 'High Tide',
    bots: [
      { name: 'cal', style: 'mixed', friend: true },
      { name: 'dot', style: 'caller' },
      { name: 'ed', style: 'mixed' },
      { name: 'flo', style: 'shover' },
      { name: 'gil', style: 'mixed' },
    ],
  },
  {
    name: 'Tide: Deep',
    purpose: 'the biggest blinds the robots play',
    settings: { game: 'NLH', seats: 6, straddle: true, runItTwice: 'ask' },
    stake: 4,
    group: 'High Tide',
    guests: ['cal'],
    bots: [
      { name: 'hope', style: 'mixed', friend: true },
      { name: 'ike', style: 'caller' },
      { name: 'jan', style: 'mixed' },
    ],
  },
  // The $5/$10 games, in the main room. These robots carry their own phone numbers (the loungers took 37 to 40).
  {
    name: "High Stakes Hold'em",
    purpose: '$5/$10 no-limit, six-handed',
    settings: { game: 'NLH', seats: 6, runItTwice: 'ask' },
    stake: FIVE_TEN,
    bots: [
      { name: 'theo', style: 'mixed', friend: true, phone: 41 },
      { name: 'mira', style: 'mixed', phone: 42 },
      { name: 'dane', style: 'caller', phone: 43 },
      { name: 'rosa', style: 'mixed', phone: 44 },
    ],
  },
  {
    name: 'High Stakes Omaha',
    purpose: '$5/$10 pot-limit Omaha, six-handed',
    settings: { game: 'PLO4', seats: 6, runItTwice: 'ask' },
    stake: FIVE_TEN,
    bots: [
      { name: 'noor', style: 'mixed', friend: true, phone: 45 },
      { name: 'sam', style: 'caller', phone: 46 },
      { name: 'lena', style: 'mixed', phone: 47 },
      { name: 'drew', style: 'mixed', phone: 48 },
    ],
  },
];

// Separate, opt-in play-money crew. Explicit numbers keep these accounts
// disjoint from the standard crew, loungers and independent QA logins.
const floorLineup: [number, string, string, string, string?][] = [
  [0, 'Creekside', 'ash', 'koa', 'ira'],
  [1, 'Pine Run', 'otto', 'maxine', 'nell'],
  [1, 'Birch Grove', 'beth', 'jett'],
  [1, 'First Snow', 'hugo', 'edie', 'mica'],
  [2, 'Blue Ice', 'jude', 'tia', 'rex'],
  [2, 'Glacier Bay', 'leon', 'suki'],
  [3, 'The Falls', 'luis', 'tess', 'ivan'],
  [3, 'Snowbridge', 'gabi', 'leif'],
  [3, 'Drift', 'bruno', 'imani', 'luca'],
  [4, 'North Lodge', 'alex', 'glen'],
  [4, 'Fireside', 'eden', 'opal'],
  [4, 'The Terrace', 'pablo', 'aria', 'sol'],
  [5, 'Fjord Club', 'dale', 'evan', 'vera'],
  [5, 'Whitewater', 'jade', 'nick'],
  [5, 'Blue Hour', 'ravi', 'sage', 'liv'],
  [6, 'Aurora House', 'mila', 'erik', 'belle'],
];

export const FLOOR_TABLES: TableSpec[] = floorLineup.map(([stake, name, a, b, c], index) => ({
  name, stake, purpose: 'panoramic floor demo',
  settings: { game: index % 4 === 2 ? 'PLO4' : 'NLH', seats: index % 5 === 4 ? 9 : 6, runItTwice: 'off' },
  bots: (c ? [a, b, c] : [a, b]).map((player, seat) => ({
    name: player, style: seat === 0 ? 'caller' : 'mixed', phone: 49 + index * 3 + seat,
  })),
}));

// Complete two pages at the entry stake without changing existing demo accounts.
const extraLineup: [string, string, string, ...string[]][] = [
  ['Silver Lake', 'anais', 'cedric', 'nolan'],
  ['Evergreen', 'naomi', 'weston'],
  ['Bluebird', 'freya', 'ezra', 'florian'],
  ['Driftwood', 'hollis', 'malik'],
  ['Pine Creek', 'danica', 'zane', 'sylvie'],
];
export const EXTRA_FLOOR_GAMES: TableSpec[] = extraLineup.map(([name, ...players], index) => ({
  name, stake: 0, purpose: 'extra floor page', settings: { game: 'NLH', seats: 6, runItTwice: 'off' },
  bots: players.map((player, i) => ({ name: player, style: i === 0 ? 'caller' : 'mixed', phone: 11 + index * 3 + i })),
}));
FLOOR_TABLES.push(...EXTRA_FLOOR_GAMES);

// Extra $1/$2 tables share one blind level with North Lodge and The Terrace.
// These demo players have their own numbers in the floor crew's 303 block.
function rangeGame(name: string, buyInBB: [number, number], first: number, names: string[]): TableSpec {
  return {
    name, stake: 4, buyInBB, purpose: 'buy-in ranges',
    settings: { game: 'NLH', seats: 6, runItTwice: 'off' },
    bots: names.map((player, i) => ({ name: player, style: i === 0 ? 'caller' : 'mixed', phone: first + i })),
  };
}

export const RANGE_FLOOR_GAMES = [
  rangeGame('Snowcap', [20, 50], 1, ['elyse', 'sven', 'felix']),
  rangeGame('Pine Hollow', [20, 50], 4, ['celia', 'wren']),
  rangeGame('Summit Club', [100, 300], 6, ['isabel', 'lars', 'kenji']),
  rangeGame('Alpine Room', [100, 300], 9, ['maya', 'reid']),
];
FLOOR_TABLES.push(...RANGE_FLOOR_GAMES);

// Additional play-money games for browsing a full floor. Keep these numbers
// separate so an existing demo can add just this batch without reseating anyone.
const expansion: [number, string, number, string[], Partial<TableConfig>?, [number, number]?][] = [
  [0, 'Full Ring', 26, ['coral', 'simon', 'silas'], { seats: 9 }],
  [0, 'Omaha Six', 29, ['jasper', 'clara'], { game: 'PLO4' }],
  [1, 'Hold’em Nine', 31, ['daria', 'devon'], { seats: 9 }],
  [2, 'Omaha Nine', 33, ['minh', 'lyra'], { game: 'PLO4', seats: 9 }],
  [2, 'Straddle Six', 35, ['ari', 'oscar'], { straddle: true }],
  [3, 'Omaha Short Handed', 37, ['lucy', 'jin'], { game: 'PLO4' }],
  [4, 'Shallow Nine', 39, ['fiona', 'saul'], { seats: 9 }, [20, 50]],
  [4, 'Shallow Omaha', 41, ['neil', 'eve'], { game: 'PLO4' }, [20, 50]],
  [4, 'Standard Straddle', 43, ['dylan', 'pearl'], { straddle: true }],
  [4, 'Deep Omaha', 45, ['nico', 'lily'], { game: 'PLO4' }, [100, 300]],
  [4, 'Deep Nine', 47, ['rita', 'mason'], { seats: 9 }, [100, 300]],
  [5, 'Omaha Full Ring', 97, ['melody', 'xander', 'sonia'], { game: 'PLO4', seats: 9 }],
];
export const BUSY_FLOOR_GAMES: TableSpec[] = expansion.map(([stake, name, first, names, settings, buyInBB]) => ({
  name, stake, buyInBB, purpose: 'busy floor',
  settings: { game: 'NLH', seats: 6, runItTwice: 'off', ...settings },
  bots: names.map((player, i) => ({ name: player, style: i === 0 ? 'caller' : 'mixed', phone: first + i })),
}));
FLOOR_TABLES.push(...BUSY_FLOOR_GAMES);

/**
 * Robots that never sit down. They are there so a friends list shows every state:
 * friends at a table (above), friends who are online but not playing, and friends who are offline.
 */
export const LOUNGERS: { name: string; online: boolean }[] = [
  { name: 'kai', online: true },
  { name: 'lea', online: true },
  { name: 'moe', online: false },
  { name: 'nan', online: false },
];

/**
 * Nothing a person sees says "bot": the tables, the names and the handles all read like real ones,
 * so the app can be judged as it would look with real players. Robots still only run in development.
 */
export function botDisplayName(name: string): string {
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

const HANDLE_ENDINGS = ['_plays', '22', '_k', 'cards', '_99', '_aces', '07', '_rivers'];

/** The username a robot signs up with: "ada" becomes a handle such as "ada07". The same name always gives the same handle. */
export function botUsername(name: string): string {
  const sum = [...name].reduce((total, letter) => total + letter.charCodeAt(0), 0);
  return `${name}${HANDLE_ENDINGS[sum % HANDLE_ENDINGS.length]}`;
}

/** True for a username that belongs to one of the robots, whether or not it is signed in right now. Covers the "bot_" usernames of older data. */
export function isBotUsername(username: string): boolean {
  if (username.startsWith('bot_')) return true;
  return [...TABLES, ...FLOOR_TABLES].some((table) => table.bots.some((bot) => botUsername(bot.name) === username)) || LOUNGERS.some((lounger) => botUsername(lounger.name) === username);
}

/** Robots sign in with numbers from the range set aside for fiction (555-0100 to 555-0199). */
export function botPhone(index: number): string {
  return `20255501${String(index).padStart(2, '0')}`;
}
