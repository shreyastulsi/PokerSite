/**
 * Shared client-server contract. Types only, no runtime dependencies beyond the
 * small constants at the bottom. The server is the single source of truth: the
 * client renders views and sends commands, and never computes money or cards.
 *
 * All money is integer cents. All times are milliseconds since the Unix epoch.
 */

export type Cents = number;
export type Millis = number;
export type Id = string;

/** Two characters: rank (2-9, T, J, Q, K, A) then suit (c, d, h, s). Example "As". */
export type Card = string;

export type GameType = 'NLH' | 'PLO4';
export const GAME_LABEL: Record<GameType, string> = {
  NLH: "No-Limit Hold'em",
  PLO4: 'Pot-Limit Omaha',
};

// ---------------------------------------------------------------- users

export interface PublicUser {
  id: Id;
  username: string;
  displayName: string;
  /** Index into the client's own avatar set. */
  avatar: number;
  /**
   * The avatar the player built, as a short code the client draws (one character per choice), or
   * an empty string if they have not built one. The server only checks its shape, see isLookCode.
   */
  look: string;
  verified: boolean;
}

/** The longest look code the server keeps. */
export const LOOK_MAX_LENGTH = 32;
/** True for a well-formed look code: 1 to 32 digits or lower-case letters. */
export function isLookCode(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-z]{1,32}$/.test(value);
}

export type IdentityStatus = 'none' | 'pending' | 'verified' | 'failed';
export type AccountStatus = 'active' | 'suspended' | 'closed';

export interface Restrictions {
  /** Set while the account is self-excluded or in a time-out. */
  excludedUntil: Millis | null;
  /** True for a permanent self-exclusion. */
  excludedPermanently: boolean;
  /** A timed break has run out, but play stays blocked until the player confirms they want to return. */
  awaitingReturn: boolean;
  suspended: boolean;
  suspensionReason: string | null;
}

export interface DepositLimits {
  daily: Cents | null;
  weekly: Cents | null;
  monthly: Cents | null;
  /** A requested increase that has not taken effect yet. */
  pending: { daily: Cents | null; weekly: Cents | null; monthly: Cents | null; effectiveAt: Millis; confirmable: boolean } | null;
}

export interface Eligibility {
  /** Two-letter US state code from the last location check, if any. */
  state: string | null;
  checkedAt: Millis | null;
  /** May this account sit at a table right now? */
  canPlay: boolean;
  /** Human-readable reason when canPlay is false. */
  reason: string | null;
}

export interface Me {
  user: PublicUser;
  phoneLast4: string;
  identity: IdentityStatus;
  status: AccountStatus;
  restrictions: Restrictions;
  eligibility: Eligibility;
  limits: DepositLimits;
  balance: Cents;
  realMoney: boolean;
  isAdmin: boolean;
}

export interface StateRule {
  code: string;
  name: string;
  enabled: boolean;
}

// ---------------------------------------------------------------- auth (HTTP)

export interface AuthStartRequest { phone: string }
export interface AuthStartResponse {
  challengeId: Id;
  /** Only returned when the server runs in development mode. */
  devCode?: string;
  isNewUser: boolean;
}
export interface AuthVerifyRequest {
  challengeId: Id;
  code: string;
  /** Required for a new account. 3-20 characters, letters, digits, underscore. */
  username?: string;
  /** Required for a new account. ISO date, must be 18 or over. */
  dateOfBirth?: string;
  referralCode?: string;
}
export interface AuthVerifyResponse { token: string; me: Me }

export interface IdentitySubmitRequest {
  legalName: string;
  dateOfBirth: string;
  addressLine: string;
  state: string;
  /** Opaque reference from the identity vendor's SDK; the mock accepts any string. */
  documentRef: string;
}

export interface LocationReport {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  /** Development only: declare a state directly instead of coordinates. */
  devState?: string;
}

// ---------------------------------------------------------------- groups

export type GroupRole = 'owner' | 'admin' | 'member';
export type GroupPrivacy = 'public' | 'private';

export interface GroupSummary {
  id: Id;
  name: string;
  description: string;
  privacy: GroupPrivacy;
  memberCount: number;
  liveTables: number;
  /** The caller's role, or null when not a member. */
  myRole: GroupRole | null;
  isDefault: boolean;
  handsPlayed: number;
}

export interface GroupDetail extends GroupSummary {
  rules: string;
  /** Only present for members. */
  inviteCode: string | null;
  createdAt: Millis;
  members: GroupMember[];
  tables: TableSummary[];
}

export interface GroupMember { user: PublicUser; role: GroupRole; joinedAt: Millis; online: boolean }

export interface CreateGroupRequest { name: string; description: string; rules: string; privacy: GroupPrivacy }

export interface ChatMessage {
  id: Id;
  /** "group:<id>", "table:<id>" or "dm:<userA>:<userB>" (ids sorted). */
  channel: string;
  from: PublicUser;
  text: string;
  replyTo: Id | null;
  sentAt: Millis;
}

// ---------------------------------------------------------------- tables

export type RunItTwiceMode = 'off' | 'ask';

export interface TableConfig {
  name: string;
  game: GameType;
  smallBlind: Cents;
  bigBlind: Cents;
  ante: Cents;
  minBuyIn: Cents;
  maxBuyIn: Cents;
  /** 2 to 9. */
  seats: number;
  straddle: boolean;
  bombPot: { enabled: boolean; everyHands: number; anteBigBlinds: number };
  runItTwice: RunItTwiceMode;
  actionSeconds: number;
  /** Free time bank per player, refilled as the server config says. */
  timeBankSeconds: number;
}

export interface Stake { smallBlind: Cents; bigBlind: Cents }

export interface PlatformConfig {
  appName: string;
  realMoney: boolean;
  stakes: Stake[];
  games: GameType[];
  seatOptions: number[];
  maxTablesPerPlayer: number;
  buyIn: { minBigBlinds: number; maxBigBlinds: number; defaultBigBlinds: number };
  actionSecondsOptions: number[];
  defaults: TableConfig;
  fees: FeeSchedule;
  states: StateRule[];
  /** The assumption behind the "rake saved" figure: this share of each pot that sees a flop, up to the cap. */
  rakeComparison: { percentBps: number; capCents: Cents };
  /** How an all-in board is paced on screen. The server holds the next hand back for the same length of time. */
  runOut: RunOutTiming;
}

export interface PlayerStats {
  hands: number;
  /** An estimate of what a typical raked site would have taken from this player's winning pots. */
  rakeSaved: Cents;
}

export interface TableSummary {
  id: Id;
  groupId: Id;
  groupName: string;
  config: TableConfig;
  seated: number;
  createdBy: PublicUser;
  handsPlayed: number;
  status: 'open' | 'closed';
}

export type SeatStatus = 'empty' | 'reserved' | 'seated' | 'sittingOut' | 'away';

export interface SeatView {
  seat: number;
  status: SeatStatus;
  user: PublicUser | null;
  stack: Cents;
  /** True while the player's connection is down. */
  disconnected: boolean;
  /** Waiting for the big blind or has asked to post. */
  waiting: boolean;
}

export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'complete';
export type ActionType = 'fold' | 'check' | 'call' | 'bet' | 'raise' | 'allIn';

export interface PlayerAction {
  type: ActionType;
  /** For bet and raise: the total the player's bet for this street becomes ("raise to"). */
  amount?: Cents;
}

export interface LegalActions {
  canFold: boolean;
  canCheck: boolean;
  /** Amount still to put in to call, 0 when there is nothing to call. Capped at the stack. */
  callAmount: Cents;
  canCall: boolean;
  canRaise: boolean;
  /** "Raise to" bounds (total street bet). Equal when the only raise is all-in. */
  minRaiseTo: Cents;
  maxRaiseTo: Cents;
  /** True when the raise is an opening bet (no bet to face). */
  isBet: boolean;
  /** Size of the pot after calling, for the pot-fraction shortcuts. */
  potAfterCall: Cents;
}

export interface HandSeatView {
  seat: number;
  /** Dealt into this hand. */
  inHand: boolean;
  folded: boolean;
  allIn: boolean;
  /** Chips put in on the current street. */
  bet: Cents;
  /** Chips put in over the whole hand. */
  committed: Cents;
  /** Visible cards: the viewer's own, or cards shown at showdown. Otherwise null. */
  cards: Card[] | null;
  /** How many face-down cards to draw when cards is null. */
  hiddenCards: number;
  lastAction: { type: ActionType | 'smallBlind' | 'bigBlind' | 'straddle' | 'ante'; amount: Cents } | null;
  /** Filled at showdown for shown hands. */
  handDescription: string | null;
}

export interface PotView { amount: Cents; eligibleSeats: number[] }

export interface WinnerView {
  seat: number;
  amount: Cents;
  potIndex: number;
  /** 0 normally; 0 or 1 when the board was run twice. */
  board: number;
  handDescription: string | null;
}

export interface RunItTwicePrompt {
  seats: number[];
  /** null = not answered yet. */
  votes: Record<number, boolean | null>;
  deadline: Millis;
}

export interface HandView {
  handId: Id;
  handNumber: number;
  game: GameType;
  street: Street;
  /** Community cards. One board normally; two when run twice. */
  boards: Card[][];
  pots: PotView[];
  totalPot: Cents;
  /** Highest bet on the current street. */
  currentBet: Cents;
  buttonSeat: number;
  seats: HandSeatView[];
  actingSeat: number | null;
  /** When the acting player's normal clock runs out. */
  actionDeadline: Millis | null;
  /** True once the acting player is using time bank. */
  usingTimeBank: boolean;
  isBombPot: boolean;
  runItTwice: RunItTwicePrompt | null;
  /** Present once the hand is complete. */
  winners: WinnerView[] | null;
  /** SHA-256 of the shuffled deck plus a random salt, fixed before the deal. The reveal is in the hand history. */
  deckCommitment: string;
}

export interface MyTableView {
  seat: number;
  holeCards: Card[];
  /** Present only when it is the viewer's turn. */
  legal: LegalActions | null;
  handStrength: string | null;
  timeBankMs: number;
  sittingOutNextHand: boolean;
  straddleNextHand: boolean;
}

export interface TableView {
  id: Id;
  groupId: Id;
  config: TableConfig;
  status: 'open' | 'closed';
  seats: SeatView[];
  hand: HandView | null;
  /** null when the viewer is watching without a seat. */
  me: MyTableView | null;
  handsPlayed: number;
  /** Server clock when this view was built, to correct for client clock skew. */
  serverTime: Millis;
  /** Increases by one with every change to this table. */
  version: number;
}

// ---------------------------------------------------------------- hand history

export interface HandHistoryEvent {
  at: Millis;
  kind:
    | 'post' | 'deal' | 'action' | 'street' | 'runItTwice' | 'show' | 'muck' | 'award' | 'return';
  seat?: number;
  action?: ActionType | 'smallBlind' | 'bigBlind' | 'straddle' | 'ante';
  amount?: Cents;
  street?: Street;
  cards?: Card[];
  board?: number;
  text?: string;
}

export interface HandHistorySummary {
  handId: Id;
  handNumber: number;
  tableId: Id;
  tableName: string;
  game: GameType;
  stakes: Stake;
  playedAt: Millis;
  myCards: Card[];
  boards: Card[][];
  myNet: Cents;
  totalPot: Cents;
}

export interface HandHistory extends HandHistorySummary {
  buttonSeat: number;
  players: { seat: number; user: PublicUser; startStack: Cents; net: Cents; cards: Card[] | null }[];
  events: HandHistoryEvent[];
  winners: WinnerView[];
  /** Proof material for the shuffle, published after the hand. */
  /**
   * The fingerprint of the shuffle, published before the deal. The shuffle itself stays on the server:
   * it is the whole deck in order, and anyone holding it could work out the cards of players who folded.
   */
  fairness: { deckCommitment: string };
}

// ---------------------------------------------------------------- wallet

export type PaymentMethod = 'applePay' | 'card' | 'bank' | 'playMoney';
export type WithdrawalSpeed = 'instant' | 'bank';

export interface FeeRule { percentBps: number; minimum: Cents }
export interface FeeSchedule {
  deposit: Record<PaymentMethod, FeeRule>;
  withdrawal: Record<WithdrawalSpeed, FeeRule>;
}

export interface Quote { amount: Cents; fee: Cents; total: Cents; youReceive: Cents }

export type TransactionKind =
  | 'deposit' | 'withdrawal' | 'withdrawalReversal' | 'buyIn' | 'cashOut' | 'topUp'
  | 'fee' | 'grant' | 'adjustment' | 'hold' | 'release';

export type MoneyStatus = 'pending' | 'review' | 'completed' | 'failed' | 'cancelled' | 'reversed';

export interface WalletTransaction {
  id: Id;
  kind: TransactionKind;
  /** Positive = money into the wallet. */
  amount: Cents;
  fee: Cents;
  status: MoneyStatus;
  description: string;
  createdAt: Millis;
}

export interface WalletView {
  balance: Cents;
  /** Money sitting at tables right now. */
  inPlay: Cents;
  held: Cents;
  /** What can be withdrawn right now. Less than the balance while a bank deposit is still clearing. */
  withdrawable: Cents;
  limits: DepositLimits;
  realMoney: boolean;
}

export interface DepositRequest { amount: Cents; method: PaymentMethod; idempotencyKey: string }
export interface WithdrawalRequest { amount: Cents; speed: WithdrawalSpeed; idempotencyKey: string }
export interface SetLimitsRequest { daily: Cents | null; weekly: Cents | null; monthly: Cents | null }
export type ExclusionPeriod = '24h' | '7d' | '30d' | '6m' | '1y' | 'permanent';

// ---------------------------------------------------------------- friends

export type FriendState = 'friends' | 'incoming' | 'outgoing';
/** The table a friend is at, as far as the viewer may see it. */
export interface FriendTable {
  tableId: Id; name: string; game: GameType; smallBlind: Cents; bigBlind: Cents; seats: number; seated: number;
  groupId: Id; groupName: string;
  /** False when the table is in a public group the viewer has not joined yet. */
  member: boolean;
}
export interface Friend {
  user: PublicUser; state: FriendState; online: boolean;
  /**
   * Where the friend is playing. Both are null when they are not at a table, and also when the table is in a
   * private group the viewer is not in: a private game is not advertised to outsiders.
   */
  playingTableId: Id | null;
  playing: FriendTable | null;
  /** Every table the friend is at that the viewer may know about. `playing` is the first of these. */
  tables: FriendTable[];
}
/** A person found by search or suggested from the viewer's groups. */
export interface Person {
  user: PublicUser;
  relation: FriendState | 'none';
  online: boolean;
  /** How many groups the viewer and this person are both in. */
  sharedGroups: number;
}

// ---------------------------------------------------------------- realtime (WebSocket)

/** Every command carries a client-chosen id; the server answers with an `ack` for it. */
export type ClientCommand =
  | { id: string; type: 'ping' }
  | { id: string; type: 'table.subscribe'; tableId: Id }
  | { id: string; type: 'table.unsubscribe'; tableId: Id }
  | { id: string; type: 'table.sit'; tableId: Id; seat: number; buyIn: Cents }
  | { id: string; type: 'table.leave'; tableId: Id }
  | { id: string; type: 'table.sitOut'; tableId: Id; sitOut: boolean }
  | { id: string; type: 'table.straddle'; tableId: Id; straddle: boolean }
  | { id: string; type: 'table.topUp'; tableId: Id; amount: Cents }
  | { id: string; type: 'table.action'; tableId: Id; handId: Id; action: PlayerAction }
  | { id: string; type: 'table.runItTwice'; tableId: Id; handId: Id; accept: boolean }
  /** A reaction over the sender's own seat (one of EMOTES) or, with `target`, something sent across the table to that seat (one of THROWS). */
  | { id: string; type: 'table.emote'; tableId: Id; emote: string; target?: number }
  | { id: string; type: 'chat.subscribe'; channel: string }
  | { id: string; type: 'chat.unsubscribe'; channel: string }
  | { id: string; type: 'chat.send'; channel: string; text: string; replyTo?: Id };

export type ClientCommandType = ClientCommand['type'];

export type ErrorCode =
  | 'unauthenticated' | 'forbidden' | 'notFound' | 'invalid' | 'conflict'
  | 'insufficientFunds' | 'limitExceeded' | 'excluded' | 'suspended'
  | 'notEligible' | 'identityRequired' | 'tableFull' | 'seatTaken' | 'tableLimit'
  | 'notYourTurn' | 'illegalAction' | 'rateLimited' | 'internal';

export interface ApiError { code: ErrorCode; message: string }

export type ServerEvent =
  | { type: 'hello'; userId: Id; serverTime: Millis }
  | { type: 'ack'; id: string; ok: true }
  | { type: 'ack'; id: string; ok: false; error: ApiError }
  | { type: 'table.view'; table: TableView }
  | { type: 'table.closed'; tableId: Id; reason: string }
  | { type: 'table.emote'; tableId: Id; seat: number; emote: string; target?: number }
  | { type: 'hand.finished'; tableId: Id; handId: Id; myNet: Cents | null }
  | { type: 'chat.message'; message: ChatMessage }
  | { type: 'wallet.balance'; balance: Cents }
  | { type: 'me.changed'; me: Me }
  | { type: 'notice'; level: 'info' | 'warning'; text: string };

// ---------------------------------------------------------------- admin (HTTP)

export interface AdminUserRow {
  user: PublicUser;
  phoneLast4: string;
  identity: IdentityStatus;
  status: AccountStatus;
  balance: Cents;
  held: Cents;
  state: string | null;
  createdAt: Millis;
}

export interface AdminWithdrawalRow {
  id: Id;
  user: PublicUser;
  amount: Cents;
  fee: Cents;
  speed: WithdrawalSpeed;
  status: MoneyStatus;
  requestedAt: Millis;
  reviewReason: string | null;
}

export interface AuditLogRow {
  id: Id;
  at: Millis;
  actor: string;
  action: string;
  target: string;
  detail: string;
}

// ---------------------------------------------------------------- constants

/** Reactions a seated player can show over their own seat. Each client draws them its own way. */
export const EMOTES = ['gg', 'nh', 'wow', 'lol', 'ty', 'oops', 'think', 'fire', 'gl', 'cry', 'cold', 'love', 'bluff', 'bear'] as const;
/** Things a seated player can send across the table to another seat. */
export const THROWS = ['snowball', 'fish', 'highfive', 'cheers', 'rose'] as const;
export const MAX_CHAT_LENGTH = 500;
export const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,20}$/;

export function formatCents(cents: Cents, opts: { sign?: boolean } = {}): string {
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100).toLocaleString('en-US');
  const rem = abs % 100;
  const body = rem === 0 ? `$${dollars}` : `$${dollars}.${rem.toString().padStart(2, '0')}`;
  if (negative) return `-${body}`;
  return opts.sign && cents > 0 ? `+${body}` : body;
}

// ---------------------------------------------------------------- sharing hands, stories, conversations

/** How long a hand stays on a story. */
export const STORY_HOURS = 24;
export const MAX_STORY_CAPTION = 80;
/** How many friends one share can go to. */
export const MAX_SHARE_FRIENDS = 8;

/**
 * A hand shared in a chat travels as a message whose whole text is `[hand:<token>]`. The token is
 * the hand's share, opened with GET /shared/:token.
 */
export const handShareText = (token: string): string => `[hand:${token}]`;
/** The share token a chat message carries, or null for any other message. */
export function handShareToken(text: string): string | null {
  return /^\[hand:([A-Za-z0-9_-]{6,64})\]$/.exec(text.trim())?.[1] ?? null;
}

/** POST /hands/:id/send */
export interface ShareHandRequest {
  /** Friends to send the hand to, as a message each. */
  to?: Id[];
  /** Also put it on the sender's story. */
  story?: boolean;
  /** A line to go with the story. */
  caption?: string;
}
export interface ShareHandResult { token: string; sent: number; story: StoryItem | null }

/** One hand on a story. */
export interface StoryItem {
  id: Id;
  /** The shared hand: GET /shared/:token. */
  token: string;
  caption: string;
  postedAt: Millis;
  expiresAt: Millis;
}
/** One person's story: the hands they posted in the last day, oldest first. */
export interface StoryFeed { user: PublicUser; mine: boolean; items: StoryItem[] }

/** A direct conversation in the inbox: who it is with and the latest message. */
export interface Conversation { user: PublicUser; online: boolean; lastText: string; lastAt: Millis; fromMe: boolean }

export function dmChannel(a: Id, b: Id): string {
  return a < b ? `dm:${a}:${b}` : `dm:${b}:${a}`;
}

// ---------------------------------------------------------------------------
// Showing an all-in board being run out
// ---------------------------------------------------------------------------

/**
 * When the betting ends with players all-in, the server deals the rest of the board and settles the hand in
 * one step, and sends the finished result. Clients do not show that result at once: they turn the hands face
 * up, then show the remaining streets one at a time, then the winners. These are the timings for that.
 */
export interface RunOutTiming {
  /** How long the face-up hands are shown before the first new street. */
  revealMs: Millis;
  /** How long each new street (flop, turn or river) is shown before the next thing happens. */
  streetMs: Millis;
}

export const DEFAULT_RUN_OUT: RunOutTiming = { revealMs: 1000, streetMs: 1100 };

/**
 * The boards to show, one entry per moment, when a hand goes from `before` (the board while betting was still
 * open) to `after` (the finished boards). The first entry is the starting position and the last equals `after`;
 * each entry in between adds one street to one board. Two boards from running it twice are filled one after the
 * other, both starting from the cards they share. Returns an empty list when there is nothing to pace:
 * no new cards, or boards that do not continue from `before`.
 */
export function runOutSteps(before: Card[][], after: Card[][]): Card[][][] {
  const shared = before[0] ?? [];
  if (before.length > 1 || after.length === 0) return [];
  for (const board of after) {
    if (board.length < shared.length || shared.some((card, i) => board[i] !== card)) return [];
  }
  if (after.every((board) => board.length === shared.length)) return [];
  const current = after.map(() => [...shared]);
  const steps: Card[][][] = [current.map((board) => [...board])];
  after.forEach((board, b) => {
    let shown = shared.length;
    while (shown < board.length) {
      shown = shown < 3 ? Math.min(3, board.length) : shown + 1;
      current[b] = board.slice(0, shown);
      steps.push(current.map((cards) => [...cards]));
    }
  });
  return steps;
}

/** How long a run-out of this many streets takes to show. Zero streets take no time. */
export function runOutDurationMs(streets: number, timing: RunOutTiming): Millis {
  return streets > 0 ? timing.revealMs + streets * timing.streetMs : 0;
}
