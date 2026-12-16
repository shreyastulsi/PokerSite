import { DEFAULT_RUN_OUT, type FeeSchedule, type PlatformConfig, type RunOutTiming, type Stake, type StateRule, type TableConfig } from '@poker/protocol';

/** Server settings. Everything has a safe default for local play-money development. */
export interface ServerConfig {
  appName: string;
  port: number;
  /** Development mode returns sign-in codes in the API response and allows declared locations. */
  devMode: boolean;
  /**
   * Real money is off unless explicitly switched on. Switching it on is a business
   * and legal decision recorded outside the code; see planning-docs/non-technical/legal.
   */
  realMoney: boolean;
  /** Believe X-Forwarded-For. Only switch on behind a load balancer that sets it; otherwise clients could dodge per-address limits. */
  trustProxy: boolean;
  /** Secret mixed into phone-number hashes. Must be set in production. */
  pepper: string;
  /** Bearer token for the admin API. Must be set in production. */
  adminToken: string;
  stakes: Stake[];
  seatOptions: number[];
  maxTablesPerPlayer: number;
  buyIn: { minBigBlinds: number; maxBigBlinds: number; defaultBigBlinds: number };
  actionSecondsOptions: number[];
  timeBank: { initialSeconds: number; refillEveryHands: number; refillSeconds: number; maxSeconds: number };
  /** A location check older than this must be repeated before sitting down. */
  locationMaxAgeMs: number;
  /** How long a disconnected player keeps their seat before being sat out. */
  disconnectGraceMs: number;
  /** How long a sitting-out player keeps their seat. */
  sitOutMaxMs: number;
  /** Pause after busting before the seat is given up. */
  rebuyPauseMs: number;
  /** Pause between hands so players can read the result. */
  betweenHandsMs: number;
  runItTwiceMs: number;
  /**
   * How clients pace an all-in board: face-up hands first, then one street at a time. The next hand is held
   * back for that long on top of the usual pause, so the result is still on screen when the last card lands.
   */
  runOut: RunOutTiming;
  /**
   * What "rake saved" is measured against: a typical raked site taking this share of every pot
   * that sees a flop, up to a cap. Shown to players as an estimate, with these numbers.
   */
  rakeComparison: { percentBps: number; capCents: number };
  /**
   * Sign-in codes one phone number, and one network address, may request in ten minutes.
   * Always 5 in production. Higher in development so that test robots can all sign in from one machine.
   */
  signInCodesPerWindow: number;
  /** Limits of the social layer. */
  social: {
    /** Stories one player may post in an hour. */
    postsPerHour: number;
    /** Stories one player may have up at once. */
    activeStories: number;
    /** Tray, story and posted-hand reads one player may make in a minute. */
    readsPerMinute: number;
    /** Views batches, reactions and votes (each counted by itself) one player may make in a minute. */
    actionsPerMinute: number;
    /** A connected viewer is told "stories changed" at most once in this long. */
    changedEventMs: number;
    /** How often stories past their day are marked as over. Reads never wait for this. */
    sweepMs: number;
  };
  /** Size of one play-money top-up. A player can take up to five in any 24 hours. */
  playMoneyGrant: number;
  /** States switched off in the play-money seed, to exercise blocking. Not a legal determination. */
  seedDisabledStates: string[];
}

export function loadConfig(env: Record<string, string | undefined> = process.env): ServerConfig {
  const realMoney = env.REAL_MONEY_ENABLED === 'true';
  const devMode = env.NODE_ENV !== 'production';
  if (!devMode && (!env.PHONE_PEPPER || !env.ADMIN_TOKEN)) {
    throw new Error('PHONE_PEPPER and ADMIN_TOKEN must be set in production.');
  }
  return {
    appName: env.APP_NAME ?? 'Polar Poker',
    port: Number(env.PORT ?? 8787),
    devMode,
    realMoney,
    trustProxy: env.TRUST_PROXY === 'true',
    pepper: env.PHONE_PEPPER ?? 'dev-pepper-not-for-production',
    adminToken: env.ADMIN_TOKEN ?? 'dev-admin-token',
    stakes: [
      { smallBlind: 5, bigBlind: 10 }, { smallBlind: 10, bigBlind: 20 }, { smallBlind: 25, bigBlind: 50 },
      { smallBlind: 50, bigBlind: 100 }, { smallBlind: 100, bigBlind: 200 }, { smallBlind: 200, bigBlind: 500 },
      { smallBlind: 500, bigBlind: 1000 },
    ],
    seatOptions: [2, 6, 9],
    maxTablesPerPlayer: Number(env.MAX_TABLES_PER_PLAYER ?? 3),
    buyIn: { minBigBlinds: 40, maxBigBlinds: 200, defaultBigBlinds: 100 },
    actionSecondsOptions: [10, 20, 30, 45],
    timeBank: { initialSeconds: 30, refillEveryHands: 10, refillSeconds: 5, maxSeconds: 60 },
    social: { postsPerHour: 10, activeStories: 20, readsPerMinute: 120, actionsPerMinute: 30, changedEventMs: 10_000, sweepMs: 5 * 60_000 },
    locationMaxAgeMs: Number(env.LOCATION_MAX_AGE_MS ?? 12 * 60 * 60 * 1000),
    disconnectGraceMs: Number(env.DISCONNECT_GRACE_MS ?? 60_000),
    sitOutMaxMs: Number(env.SIT_OUT_MAX_MS ?? 10 * 60 * 1000),
    rebuyPauseMs: Number(env.REBUY_PAUSE_MS ?? 60_000),
    betweenHandsMs: Number(env.BETWEEN_HANDS_MS ?? 4000),
    runItTwiceMs: Number(env.RUN_IT_TWICE_MS ?? 10_000),
    runOut: {
      revealMs: Number(env.RUN_OUT_REVEAL_MS ?? DEFAULT_RUN_OUT.revealMs),
      streetMs: Number(env.RUN_OUT_STREET_MS ?? DEFAULT_RUN_OUT.streetMs),
    },
    rakeComparison: { percentBps: 500, capCents: 3_00 },
    signInCodesPerWindow: devMode ? Number(env.DEV_SIGN_IN_CODES ?? 200) : 5,
    playMoneyGrant: Number(env.PLAY_MONEY_GRANT_CENTS ?? 1000_00),
    seedDisabledStates: (env.SEED_DISABLED_STATES ?? 'WA').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean),
  };
}

export function defaultTableConfig(config: ServerConfig): TableConfig {
  const stake = config.stakes[0]!;
  return {
    name: '', game: 'NLH', smallBlind: stake.smallBlind, bigBlind: stake.bigBlind, ante: 0,
    minBuyIn: stake.bigBlind * config.buyIn.minBigBlinds, maxBuyIn: stake.bigBlind * config.buyIn.maxBigBlinds,
    seats: 6, straddle: false, bombPot: { enabled: false, everyHands: 10, anteBigBlinds: 5 },
    runItTwice: 'ask', actionSeconds: 20, timeBankSeconds: config.timeBank.initialSeconds,
  };
}

export function platformConfig(config: ServerConfig, states: StateRule[], fees: FeeSchedule): PlatformConfig {
  return {
    appName: config.appName, realMoney: config.realMoney, stakes: config.stakes, games: ['NLH', 'PLO4'],
    seatOptions: config.seatOptions, maxTablesPerPlayer: config.maxTablesPerPlayer, buyIn: config.buyIn,
    actionSecondsOptions: config.actionSecondsOptions, defaults: defaultTableConfig(config), fees, states,
    rakeComparison: config.rakeComparison, runOut: config.runOut,
  };
}

/** Code, name, and an approximate centre used only by the development location stand-in. */
export const US_STATES: readonly [code: string, name: string, lat: number, lng: number][] = [
  ['AL', 'Alabama', 32.8, -86.8], ['AK', 'Alaska', 64.0, -152.0], ['AZ', 'Arizona', 34.2, -111.7], ['AR', 'Arkansas', 34.9, -92.4],
  ['CA', 'California', 37.2, -119.4], ['CO', 'Colorado', 39.0, -105.5], ['CT', 'Connecticut', 41.6, -72.7], ['DE', 'Delaware', 39.0, -75.5],
  ['DC', 'District of Columbia', 38.9, -77.0], ['FL', 'Florida', 28.6, -82.4], ['GA', 'Georgia', 32.7, -83.4], ['HI', 'Hawaii', 20.3, -156.4],
  ['ID', 'Idaho', 44.4, -114.6], ['IL', 'Illinois', 40.0, -89.2], ['IN', 'Indiana', 39.9, -86.3], ['IA', 'Iowa', 42.1, -93.5],
  ['KS', 'Kansas', 38.5, -98.4], ['KY', 'Kentucky', 37.5, -85.3], ['LA', 'Louisiana', 31.1, -92.0], ['ME', 'Maine', 45.4, -69.2],
  ['MD', 'Maryland', 39.0, -76.8], ['MA', 'Massachusetts', 42.3, -71.8], ['MI', 'Michigan', 44.3, -85.4], ['MN', 'Minnesota', 46.3, -94.3],
  ['MS', 'Mississippi', 32.7, -89.7], ['MO', 'Missouri', 38.4, -92.5], ['MT', 'Montana', 47.0, -109.6], ['NE', 'Nebraska', 41.5, -99.8],
  ['NV', 'Nevada', 39.3, -116.6], ['NH', 'New Hampshire', 43.7, -71.6], ['NJ', 'New Jersey', 40.2, -74.7], ['NM', 'New Mexico', 34.4, -106.1],
  ['NY', 'New York', 42.9, -75.5], ['NC', 'North Carolina', 35.6, -79.4], ['ND', 'North Dakota', 47.5, -100.5], ['OH', 'Ohio', 40.3, -82.8],
  ['OK', 'Oklahoma', 35.6, -97.5], ['OR', 'Oregon', 43.9, -120.6], ['PA', 'Pennsylvania', 40.9, -77.8], ['RI', 'Rhode Island', 41.7, -71.5],
  ['SC', 'South Carolina', 33.9, -80.9], ['SD', 'South Dakota', 44.4, -100.2], ['TN', 'Tennessee', 35.9, -86.4], ['TX', 'Texas', 31.5, -99.3],
  ['UT', 'Utah', 39.3, -111.7], ['VT', 'Vermont', 44.1, -72.7], ['VA', 'Virginia', 37.5, -78.9], ['WA', 'Washington', 47.4, -120.5],
  ['WV', 'West Virginia', 38.6, -80.6], ['WI', 'Wisconsin', 44.6, -89.9], ['WY', 'Wyoming', 43.0, -107.5],
];
