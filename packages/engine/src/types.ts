/**
 * Every type the engine exposes. All state is plain JSON data: no classes,
 * Maps, Sets, Dates or undefined-valued keys, so it can be stored and restored
 * with JSON.stringify / JSON.parse.
 */

// ---------------------------------------------------------------- primitives

export type Rank = '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'T' | 'J' | 'Q' | 'K' | 'A';
export type Suit = 'c' | 'd' | 'h' | 's';
/** Two characters: rank then suit. 'As', 'Td', '2c'. */
export type Card = `${Rank}${Suit}`;

/** Integer cents. Always a non-negative safe integer. */
export type Cents = number;
/** 0-based seat number. Clockwise is increasing seat number, wrapping round. */
export type SeatNo = number;

export type Game = 'NLH' | 'PLO4';
export type Street = 'preflop' | 'flop' | 'turn' | 'river';
/**
 * Where the hand is. A street name means a betting round is open on that
 * street and `toAct` is set.
 */
export type Phase = Street | 'rit_prompt' | 'complete' | 'voided';

// ------------------------------------------------------------- configuration

/**
 * The rules of one hand. Field names match the cash `TableConfig` in the build
 * spec (section 3.4), so a `TableConfig` object can be passed as it is.
 */
export interface HandConfig {
  game: Game;
  blinds: { sbCents: Cents; bbCents: Cents };
  /** Default `{ type: 'none', cents: 0 }`. */
  ante?: { type: 'none' | 'per_player' | 'big_blind'; cents: Cents };
  /** Default `{ mode: 'off', amountBb: 2, mandatory: false }`. */
  straddle?: { mode: 'off' | 'utg_optional'; amountBb?: number; mandatory?: boolean };
  /** Used only when `StartHandParams.bombPot` is true. Default `{ anteBb: 5, boards: 1, game: 'table' }`. */
  bombPot?: { anteBb?: number; boards?: 1 | 2; game?: 'table' | Game };
  /** Default `{ mode: 'off' }`. */
  runItTwice?: { mode: 'off' | 'prompt' };
  /** Default `{ voluntaryShow: true }`. */
  showdown?: { voluntaryShow?: boolean };
}

/** `HandConfig` with every default filled in and every amount in cents. Stored in the state. */
export interface ResolvedRules {
  /** The game actually played this hand (a bomb pot may override the table's game). */
  game: Game;
  smallBlind: Cents;
  bigBlind: Cents;
  ante: { type: 'none' | 'per_player' | 'big_blind'; cents: Cents };
  straddle: { mode: 'off' | 'utg_optional'; amountCents: Cents; mandatory: boolean };
  bombPot: { anteCents: Cents; boards: 1 | 2 };
  runItTwice: 'off' | 'prompt';
  voluntaryShow: boolean;
}

export type RunItTwicePreference = 'ask' | 'always' | 'never';

/** One seat at the start of a hand. */
export interface SeatInput {
  seat: SeatNo;
  /** Chips on the table at the start of the hand. Must be greater than zero. */
  stack: Cents;
  /** Default true. A seat passed with `false` is not dealt in and is ignored. */
  sittingIn?: boolean;
  /** Returning or new player: post one big blind as a live bet (5.7). Ignored on the big blind seat and in bomb pots. */
  postLiveBigBlind?: boolean;
  /** Returning player: post one small blind as dead money (5.7). Ignored on the big blind seat and in bomb pots. */
  postDeadSmallBlind?: boolean;
  /** Armed "straddle next hand". Only matters for the seat to the left of the big blind. */
  wantsStraddle?: boolean;
  /** Standing run-it-twice preference. Default 'ask'. */
  runItTwice?: RunItTwicePreference;
  /** Muck a losing hand at showdown instead of showing it. Default true. */
  autoMuck?: boolean;
}

export interface StartHandParams {
  /** Opaque id chosen by the server. Copied into the state, the events and the result. */
  handId: string;
  config: HandConfig;
  /** 2 to 9 seats are dealt in (after dropping `sittingIn: false`). */
  seats: SeatInput[];
  /** The button's seat. It may be a seat nobody is dealt in at (dead button). */
  button: SeatNo;
  /**
   * Seat that posts the small blind, or null for a dead small blind. Give both
   * `smallBlindSeat` and `bigBlindSeat` (from `planNextHand`) or neither; with
   * neither the engine uses the first two dealt-in seats left of the button
   * (heads-up: the button is the small blind).
   */
  smallBlindSeat?: SeatNo | null;
  bigBlindSeat?: SeatNo;
  /** All 52 cards in dealing order: `deck[0]` is dealt first. */
  deck: Card[];
  /** True to play this hand as a bomb pot. Default false. */
  bombPot?: boolean;
}

// --------------------------------------------------------------------- state

export interface SeatState {
  seat: SeatNo;
  startingStack: Cents;
  /** Chips behind right now. Zero while live means all-in. */
  stack: Cents;
  holeCards: Card[];
  /** Live chips put in on the current betting round. */
  streetBet: Cents;
  /** Live chips put in over the whole hand (antes, blinds, bets), less any uncalled bet returned. */
  contributed: Cents;
  /** Dead money posted (dead small blind, big-blind ante). Never returned. */
  dead: Cents;
  /** Uncalled chips returned so far. */
  returned: Cents;
  /** Chips won from pots. Zero until the hand is complete. */
  won: Cents;
  folded: boolean;
  /** `currentBet` when this seat last acted on this round; null if it has not acted yet. */
  actedAtBet: Cents | null;
  /** Hole cards are face up to the whole table. */
  shown: boolean;
  /** Mucked at showdown. */
  mucked: boolean;
  runItTwice: RunItTwicePreference;
  autoMuck: boolean;
}

export interface RitChoice {
  seat: SeatNo;
  twice: boolean;
}

export interface RitState {
  /** Seats that must answer the prompt (live seats whose standing preference is 'ask'). */
  asked: SeatNo[];
  /** Answers received so far. Hidden from other players until the result. */
  answers: RitChoice[];
}

/** The complete, private state of one hand. Never send this to a client; use `viewFor`. */
export interface HandState {
  version: 1;
  handId: string;
  rules: ResolvedRules;
  isBombPot: boolean;
  /** Number of actions applied so far. Goes up by one per successful `applyAction`. */
  seq: number;
  phase: Phase;
  /** The latest street reached. */
  street: Street;
  button: SeatNo;
  /** Seat that posted the small blind; null if it was dead or this is a bomb pot. */
  smallBlindSeat: SeatNo | null;
  /** Null in a bomb pot. */
  bigBlindSeat: SeatNo | null;
  straddleSeat: SeatNo | null;
  /** Dealt-in seats in ascending seat order. */
  seats: SeatState[];
  /** The full deck in dealing order. `deck[deckPos]` is the next card. */
  deck: Card[];
  deckPos: number;
  /** One board, or two (double-board bomb pot, or after run-it-twice was agreed). */
  boards: Card[][];
  /** 2 once run-it-twice has been agreed; otherwise 1. */
  runs: 1 | 2;
  /** Seat whose turn it is on the current betting round; null when nobody is to act. */
  toAct: SeatNo | null;
  /** Highest bet to match on the current round (the nominal big blind or straddle before the flop). */
  currentBet: Cents;
  /** Size of the last full bet or raise on this round; the minimum raise increment. */
  lastFullRaise: Cents;
  /** Last seat to bet or raise on the current round. */
  lastAggressor: SeatNo | null;
  /** True once every live hand was turned face up because betting closed with cards to come. */
  handsRevealed: boolean;
  /** Set while `phase` is 'rit_prompt'. */
  rit: RitState | null;
  /** The full ordered log: this is the hand history. Contains private cards. */
  events: HandEvent[];
  /** Set when `phase` is 'complete'. */
  result: HandResult | null;
}

// ------------------------------------------------------------------- actions

export type ActionSource = 'player' | 'platform';
export type ActionReason = 'timeout' | 'disconnected';

interface ActionBase {
  seat: SeatNo;
  /** Default 'player'. Use 'platform' for an action the server made for the player. */
  by?: ActionSource;
  reason?: ActionReason;
}

export type BettingAction =
  | (ActionBase & { type: 'fold' })
  | (ActionBase & { type: 'check' })
  | (ActionBase & { type: 'call' })
  /** `amount` is the seat's total bet on this round after the action. */
  | (ActionBase & { type: 'bet'; amount: Cents })
  /** `amount` is the raise-to: the seat's total bet on this round after the action. */
  | (ActionBase & { type: 'raise'; amount: Cents })
  | (ActionBase & { type: 'allIn' });

/** Answer to the run-it-twice prompt. */
export type RitAction = ActionBase & { type: 'ritChoice'; twice: boolean };
/** Show hole cards after the hand is complete. */
export type ShowAction = ActionBase & { type: 'show' };

export type Action = BettingAction | RitAction | ShowAction;
export type BettingActionKind = 'fold' | 'check' | 'call' | 'bet' | 'raise';

export interface BetRange {
  /** Smallest legal total bet on this round. */
  min: Cents;
  /** Largest legal total bet on this round. */
  max: Cents;
}

export interface LegalActions {
  seat: SeatNo;
  /** Always true on your turn (also when a check is free). */
  fold: boolean;
  check: boolean;
  /** Chips the seat adds by calling; null when there is nothing to call. */
  call: Cents | null;
  /** True when calling takes the whole stack. */
  callIsAllIn: boolean;
  /** Opening bet range (nobody has bet on this round); null when a bet is not legal. */
  bet: BetRange | null;
  /** Raise-to range; null when a raise is not legal. */
  raise: BetRange | null;
  /** What `{ type: 'allIn' }` would do; null when it is not legal. */
  allIn: { as: 'call' | 'bet' | 'raise'; amount: Cents; to: Cents } | null;
  /** Every cent in the middle, including bets made on this round. */
  pot: Cents;
  /** The bet to match on this round. */
  currentBet: Cents;
  /** What this seat already has in on this round. */
  streetBet: Cents;
}

// -------------------------------------------------------------------- events

export type PostKind = 'ante' | 'bomb_ante' | 'sb' | 'bb' | 'bb_ante' | 'live_bb' | 'dead_sb' | 'straddle';

export interface PotInfo {
  /** 0 is the main pot. */
  index: number;
  amount: Cents;
  /** Seats that can win this pot, in ascending seat order. */
  eligible: SeatNo[];
}

export type HandCategory =
  | 'high_card'
  | 'pair'
  | 'two_pair'
  | 'three_of_a_kind'
  | 'straight'
  | 'flush'
  | 'full_house'
  | 'four_of_a_kind'
  | 'straight_flush';

/** A made hand on one board, as shown to the table. */
export interface BoardHand {
  board: number;
  category: HandCategory;
  /** Comparable strength: higher wins, equal ties. Only comparable between hands of the same card count. */
  rank: number;
  description: string;
  /** The cards that make the hand (five once there is a flop), most significant first. */
  cards: Card[];
}

export interface Award {
  pot: number;
  /** Board the share was won on; null when the pot was not contested (everyone else folded, or one eligible seat). */
  board: number | null;
  seat: SeatNo;
  /** Total cents awarded, including `oddCents`. */
  amount: Cents;
  /** Leftover cents this seat received because the share did not divide evenly. */
  oddCents: Cents;
}

export interface ShownHand {
  seat: SeatNo;
  cards: Card[];
  /** One entry per board. */
  hands: BoardHand[];
}

export interface SeatResult {
  seat: SeatNo;
  startingStack: Cents;
  finalStack: Cents;
  /** `finalStack - startingStack`. May be negative. */
  net: number;
  /** Everything the seat put in and did not get back as an uncalled bet (live and dead). */
  invested: Cents;
  returned: Cents;
  won: Cents;
}

/** Public summary of a finished hand. Safe to send to anyone. */
export interface HandResult {
  handId: string;
  endedBy: 'fold' | 'showdown';
  runs: 1 | 2;
  boards: Card[][];
  pots: PotInfo[];
  awards: Award[];
  /** Hands shown at showdown, in the order they were shown. */
  shown: ShownHand[];
  /** Seats that mucked at showdown. Their cards are never published. */
  mucked: SeatNo[];
  seats: SeatResult[];
  /** Always 0: pots are paid out in full. */
  rakeCents: 0;
}

export type HandEvent =
  | {
      type: 'hand_started';
      handId: string;
      game: Game;
      isBombPot: boolean;
      boardCount: 1 | 2;
      button: SeatNo;
      smallBlindSeat: SeatNo | null;
      bigBlindSeat: SeatNo | null;
      seats: { seat: SeatNo; stack: Cents }[];
    }
  | { type: 'posted'; seat: SeatNo; kind: PostKind; amount: Cents; live: boolean; allIn: boolean }
  /** PRIVATE: `cards` is null in every copy except the owner's. */
  | { type: 'hole_cards'; seat: SeatNo; count: number; cards: Card[] | null }
  | {
      type: 'action';
      seat: SeatNo;
      action: BettingActionKind;
      /** Chips added by this action. */
      amount: Cents;
      /** The seat's total bet on this round afterwards. */
      to: Cents;
      allIn: boolean;
      by: ActionSource;
      reason: ActionReason | null;
    }
  | { type: 'uncalled_returned'; seat: SeatNo; amount: Cents }
  /** Bets were collected at the end of a betting round. */
  | { type: 'pots'; pots: PotInfo[] }
  | { type: 'street'; street: 'flop' | 'turn' | 'river'; board: number; cards: Card[]; boardCards: Card[] }
  | {
      type: 'show';
      seat: SeatNo;
      cards: Card[];
      reason: 'all_in' | 'showdown' | 'voluntary';
      hands: BoardHand[];
    }
  /** PRIVATE: `cards` is null in every copy except the owner's. */
  | { type: 'muck'; seat: SeatNo; cards: Card[] | null }
  | { type: 'rit_prompt'; seats: SeatNo[] }
  /** PRIVATE: delivered only to the seat that made the choice. */
  | { type: 'rit_choice'; seat: SeatNo; twice: boolean; by: ActionSource; reason: ActionReason | null }
  | { type: 'rit_result'; runs: 1 | 2 }
  | { type: 'awards'; awards: Award[] }
  | { type: 'hand_complete'; result: HandResult }
  | { type: 'hand_voided'; reason: string; stacks: { seat: SeatNo; stack: Cents }[] };

export interface StepResult {
  /** The new state. The input state is never changed. */
  state: HandState;
  /** The events this step added, in order. Private: pass them through `redactEvents` before sending. */
  events: HandEvent[];
}

/** Who the server is waiting for. */
export type Awaiting =
  | { type: 'action'; seat: SeatNo }
  | { type: 'rit'; seats: SeatNo[] }
  | null;

// --------------------------------------------------------------------- views

export type Viewer = SeatNo | 'spectator';

export interface SeatView {
  seat: SeatNo;
  stack: Cents;
  streetBet: Cents;
  folded: boolean;
  allIn: boolean;
  /** True means draw card backs. Never the cards themselves. */
  hasCards: boolean;
  /** Set only after a legitimate reveal (all-in, showdown or voluntary show). */
  shownCards: Card[] | null;
}

export interface HandView {
  handId: string;
  viewer: Viewer;
  game: Game;
  isBombPot: boolean;
  seq: number;
  phase: Phase;
  street: Street;
  button: SeatNo;
  smallBlindSeat: SeatNo | null;
  bigBlindSeat: SeatNo | null;
  straddleSeat: SeatNo | null;
  /** Only cards already dealt. */
  boards: Card[][];
  /** Chips collected on finished betting rounds, split into main and side pots. */
  pots: PotInfo[];
  /** Every cent in the middle, including bets made on this round. */
  potTotal: Cents;
  currentBet: Cents;
  toAct: SeatNo | null;
  seats: SeatView[];
  /** Seats being asked "once or twice"; null when no prompt is open. */
  ritPrompt: { seats: SeatNo[] } | null;
  runs: 1 | 2;
  /** Null for spectators and for seats that were not dealt in. */
  you: {
    seat: SeatNo;
    holeCards: Card[];
    /** Set only when it is this seat's turn. */
    legalActions: LegalActions | null;
    /** One label per board from your own cards and the visible board; null once you fold or muck. */
    handStrength: string[] | null;
    /** Your own answer to an open run-it-twice prompt. */
    ritChoice: 'pending' | 'once' | 'twice' | null;
  } | null;
  result: HandResult | null;
}
