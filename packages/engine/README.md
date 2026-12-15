# @poker/engine

The hand engine: a pure, deterministic library that plays one poker hand from the posts to the payout. No-Limit Hold'em and four-card Pot-Limit Omaha, cash games, 2 to 9 seats.

- **Pure.** No I/O, no timers, no `Date.now()`, no `Math.random()`. The same input always gives the same output.
- **Server-authoritative.** The table server owns the clock, the shuffle source and the network. The engine decides what is legal and who wins.
- **Integer cents.** Every amount is a non-negative safe integer number of cents.
- **Plain data.** State, events, views and results are JSON-serialisable: `JSON.parse(JSON.stringify(state))` is a valid state to continue from.
- **No rake.** Pots are paid out in full. The engine throws if the chips do not balance.
- **Zero runtime dependencies.** Consumed as TypeScript source (`exports` points at `src/index.ts`).

The rules follow `planning-docs/technical/pure/05-lld-reconstructed-build-spec.md` sections 3.4, 4.3, 4.4 and 5 ("the spec" below). Every place where a default was chosen is listed under [Rule choices](#rule-choices).

```
npm test -w @poker/engine         # from the repo root
npm run typecheck -w @poker/engine
```

## Contents

1. [What is private and what is safe to send](#what-is-private-and-what-is-safe-to-send)
2. [Conventions](#conventions)
3. [Public API](#public-api)
4. [Types](#types)
5. [Events](#events)
6. [How the server drives a hand](#how-the-server-drives-a-hand)
7. [Worked example](#worked-example)
8. [Between hands: button, blinds and debts](#between-hands-button-blinds-and-debts)
9. [Rule choices](#rule-choices)
10. [Not included](#not-included)
11. [Files and tests](#files-and-tests)

## What is private and what is safe to send

| Object | Contains | May go to a client? |
|---|---|---|
| `HandState` | Everything: the whole deck, every hole card, run-it-twice answers, private preferences | **Never.** Store it server-side only (it holds undealt cards, so treat it like a secret at rest and keep it out of logs) |
| `StepResult.events`, `state.events` | The full log, including every player's hole cards and mucked cards | **Never as they are.** Pass through `redactEvents(events, viewer)` first |
| `viewFor(state, viewer)` | What one viewer may see | Yes, to that viewer only |
| `redactEvents(events, viewer)` | The events one viewer may see | Yes, to that viewer only |
| `HandResult` (`state.result`, also inside the `hand_complete` event) | Pots, awards, shown hands, stacks. Mucked seats are listed without cards | Yes, to anyone |
| `legalActions(state)` | The acting seat's options | To the acting seat only (it is also inside that seat's view) |

A view or a redacted event list never contains: another player's hole cards before a legitimate reveal, folded or mucked cards of anyone else, the deck or any undealt card (including second-run cards before they are dealt), another player's run-it-twice answer, or anyone's private preferences. There are no burn cards (see rule choices), so there are none to leak. `test/fuzz.test.ts` and `test/view.test.ts` serialise every view and redacted log over thousands of random hands and fail on any card the viewer is not entitled to.

## Conventions

- **Cards** are two-character strings, rank then suit: `'As'`, `'Td'`, `'2c'`. Ranks `23456789TJQKA`, suits `cdhs`.
- **Seats** are numbers from 0. Clockwise means increasing seat number, wrapping round. "Left of X" means the next seat clockwise after X. Seat numbers need not be consecutive; the engine never needs to know the table size.
- **Bet amounts are totals for the round.** `{ type: 'raise', amount: 300 }` means "make my total bet on this betting round 300", whatever the seat already has in. The same goes for `bet`, for `BetRange.min/max` and for the `to` field of `action` events. `call` amounts and the `amount` field of `action` events are chips added.
- **Deal order.** Hole cards are dealt one at a time, clockwise, starting with the first dealt-in seat left of the button, from `deck[0]`. Community cards follow straight after with no burn cards: flop (3), turn (1), river (1). With two boards from the start (double-board bomb pot) each street is dealt to board 0 then board 1. With run-it-twice, board 0 is completed first and board 1 takes the cards after that.
- **Errors.** Every deliberate failure is an `EngineError` with a `code`. A failed call changes nothing.

## Public API

Everything is exported from `@poker/engine`.

### Deck

```ts
function createDeck(): Card[];                                   // 52 cards in fixed order 2c 2d 2h 2s 3c ... As
function shuffleDeck(randomInt: (n: number) => number): Card[];  // unbiased Fisher-Yates
function deckFromTop(top: readonly Card[]): Card[];              // `top` first, then the rest in createDeck() order (tests, replays)
function assertValidDeck(deck: readonly Card[]): void;           // throws 'invalid_deck' unless exactly the 52 distinct cards
function isCard(value: unknown): value is Card;
function cardIndex(card: Card): number;                          // 0..51 = rank index * 4 + suit index
function cardFromIndex(index: number): Card;
const RANKS: readonly Rank[]; const SUITS: readonly Suit[]; const DECK_SIZE = 52;
```

`shuffleDeck` calls `randomInt(n)` exactly 51 times with `n = 52, 51, ..., 2` and expects a uniform integer in `[0, n)` each time. The server must pass a cryptographic source that does not use a remainder to scale (Node's `crypto.randomInt(n)` does rejection sampling):

```ts
import { randomInt } from 'node:crypto';
const deck = shuffleDeck((n) => randomInt(n));
```

It throws `invalid_deck` if the source returns a non-integer or a value outside `[0, n)`.

### Hand evaluation

```ts
interface HandValue {
  rank: number;            // total ordering: higher wins, equal ties; suits never matter
  category: HandCategory;  // 'high_card' | 'pair' | 'two_pair' | 'three_of_a_kind' | 'straight' | 'flush' | 'full_house' | 'four_of_a_kind' | 'straight_flush'
  cards: Card[];           // the cards that make the hand, most significant first
  description: string;     // "Pair of Kings", "Flush, Ace high", "Royal Flush"
}

function evaluateFive(cards: readonly Card[]): HandValue;                              // exactly 5 cards
function evaluateBest(cards: readonly Card[]): HandValue;                              // best 5 of 5 or more
function evaluateHoldem(hole: readonly Card[], board: readonly Card[]): HandValue;     // 2 hole cards, board of 0, 3, 4 or 5
function evaluateOmaha(hole: readonly Card[], board: readonly Card[]): HandValue;      // 4 hole cards; exactly 2 from hand + exactly 3 from board
function evaluateHand(game: Game, hole: readonly Card[], board: readonly Card[]): HandValue;
function compareHands(a: HandValue, b: HandValue): number;                             // > 0 a wins, < 0 b wins, 0 tie
function handStrength(game: Game, hole: readonly Card[], board: readonly Card[]): string;  // the description only
const HAND_CATEGORIES: readonly HandCategory[];                                        // weakest to strongest
```

`rank` is `categoryIndex * 13^5 + five tie-break ranks in base 13`. On a partial board the value is the hand made so far: before the flop Hold'em gives a pair or high card from the two hole cards and Omaha gives the best two of the four; on the flop and turn it is the best legal five. Ranks are comparable only between hands with the same number of cards available (in practice: the same board).

Descriptions: `"Ace high"`, `"Pair of Kings"`, `"Two Pair, Kings and Sevens"`, `"Three of a Kind, Sixes"`, `"Straight, Ten high"`, `"Flush, Ace high"`, `"Full House, Kings full of Sevens"`, `"Four of a Kind, Kings"`, `"Straight Flush, Nine high"`, `"Royal Flush"`.

### The hand

```ts
function startHand(params: StartHandParams): StepResult;
function legalActions(state: HandState): LegalActions | null;
function applyAction(state: HandState, action: Action): StepResult;
function timeoutAction(state: HandState): Action | null;
function awaiting(state: HandState): Awaiting;
function voidHand(state: HandState, reason: string): StepResult;
function viewFor(state: HandState, viewer: SeatNo | 'spectator'): HandView;
function redactEvents(events: readonly HandEvent[], viewer: SeatNo | 'spectator'): HandEvent[];
function redactEvent(event: HandEvent, viewer: SeatNo | 'spectator'): HandEvent | null;

interface StepResult { state: HandState; events: HandEvent[] }   // events = only what this step added
```

- **`startHand`** validates everything, takes the posts, deals the hole cards and stops at the first decision. If no decision is possible (for example everyone is all-in on the blinds) it runs straight on, possibly to `phase: 'complete'`. Throws `invalid_params`, `invalid_config` or `invalid_deck`.
- **`legalActions`** describes what the seat in `state.toAct` may do. Null when nobody is to act (run-it-twice prompt, complete, voided).
- **`applyAction`** applies one action and returns a new state plus the events it produced. The input state is never modified, on success or failure. `state.seq` goes up by one per applied action. Throws `EngineError`: `invalid_action` (malformed), `unknown_seat`, `wrong_phase`, `not_your_turn`, `illegal_action` (not allowed now), `invalid_amount` (not a whole number, or outside the range).
- **`timeoutAction`** returns the action to apply when a clock runs out: betting → `check` if legal, else `fold`; run-it-twice prompt → `ritChoice` "once" for a seat that has not answered (which settles the prompt). It is marked `by: 'platform', reason: 'timeout'`. Null if the hand is not waiting for anyone.
- **`awaiting`** says who the hand is waiting for: `{ type: 'action', seat }`, `{ type: 'rit', seats }` (seats that have not answered yet), or `null`.
- **`voidHand`** abandons an unfinished hand (spec 4.3 `voided`): every stack returns to its starting value and the phase becomes `'voided'`.
- **`viewFor`** and **`redactEvents`** are the only way data should reach a client. A viewer that is `'spectator'` or a seat not dealt into the hand gets public information only.

### Between hands

```ts
function nextButton(input: NextHandInput): BlindPositions;        // where button, small blind and big blind go next
function planNextHand(input: NextHandInput): NextHandPlan;        // positions + who is dealt in + who posts what + updated debts
function planBombPotHand(input: NextHandInput & { optedOut?: SeatNo[] }): BombPotPlan;
function canStartHand(seats: readonly TableSeat[]): boolean;      // at least two sitting in
```

See [Between hands](#between-hands-button-blinds-and-debts).

### Building blocks (also exported)

```ts
function resolveConfig(config: HandConfig, bombPot?: boolean): ResolvedRules;                 // validate + fill defaults
function buildPots(contributions: readonly PotContribution[], deadMoney: Cents): PotInfo[];   // main and side pots
function splitByBoards(amount: Cents, boards: number): Cents[];                               // [amount] or [ceil half, floor half]
function splitAmongWinners(amount: Cents, winners: readonly SeatNo[], button: SeatNo): Share[]; // odd-cent rule
class EngineError extends Error { readonly code: EngineErrorCode }
function isEngineError(value: unknown): value is EngineError;
```

`EngineErrorCode` is `'invalid_config' | 'invalid_params' | 'invalid_deck' | 'invalid_card' | 'invalid_action' | 'unknown_seat' | 'wrong_phase' | 'not_your_turn' | 'illegal_action' | 'invalid_amount' | 'not_enough_players' | 'invariant'`. `invariant` means the engine found its own books out of balance; it should never happen, and if it does the server should void the hand.

## Types

The source of truth is `src/types.ts` (hand) and `src/table.ts` (between hands). The main shapes:

```ts
type Card = `${Rank}${Suit}`;   type Cents = number;   type SeatNo = number;
type Game = 'NLH' | 'PLO4';
type Street = 'preflop' | 'flop' | 'turn' | 'river';
type Phase = Street | 'rit_prompt' | 'complete' | 'voided';

// Field names match the spec's cash TableConfig (3.4): a TableConfig object can be passed as it is.
interface HandConfig {
  game: Game;
  blinds: { sbCents: Cents; bbCents: Cents };                                        // 0 < sb <= bb
  ante?: { type: 'none' | 'per_player' | 'big_blind'; cents: Cents };                 // default none
  straddle?: { mode: 'off' | 'utg_optional'; amountBb?: number; mandatory?: boolean };// default off, 2, false
  bombPot?: { anteBb?: number; boards?: 1 | 2; game?: 'table' | Game };               // default 5, 1, 'table'
  runItTwice?: { mode: 'off' | 'prompt' };                                            // default off
  showdown?: { voluntaryShow?: boolean };                                             // default true
}

interface StartHandParams {
  handId: string;                    // non-empty; copied into state, events and result
  config: HandConfig;
  seats: SeatInput[];                // 2 to 9 dealt in (after dropping sittingIn: false)
  button: SeatNo;                    // may be a seat nobody is dealt in at (dead button)
  smallBlindSeat?: SeatNo | null;    // give both blind seats (from planNextHand) or neither
  bigBlindSeat?: SeatNo;
  deck: Card[];                      // all 52 cards; deck[0] is dealt first
  bombPot?: boolean;                 // play this hand as a bomb pot
}

interface SeatInput {
  seat: SeatNo;
  stack: Cents;                              // > 0
  sittingIn?: boolean;                       // default true; false = ignored
  postLiveBigBlind?: boolean;                // new or returning player posts one big blind, live
  postDeadSmallBlind?: boolean;              // returning player posts one small blind, dead
  wantsStraddle?: boolean;                   // armed "straddle next hand"
  runItTwice?: 'ask' | 'always' | 'never';   // standing preference, default 'ask'
  autoMuck?: boolean;                        // default true
}
```

If `smallBlindSeat` and `bigBlindSeat` are both omitted, the engine uses the first two dealt-in seats left of the button (heads-up: the button is the small blind, the other seat the big blind). Giving only one of them is an error. `smallBlindSeat: null`, or a seat nobody is dealt in at, means a dead small blind: nobody posts it.

```ts
type Action =
  | { type: 'fold'; seat: SeatNo }
  | { type: 'check'; seat: SeatNo }
  | { type: 'call'; seat: SeatNo }
  | { type: 'bet'; seat: SeatNo; amount: Cents }      // total bet on this round
  | { type: 'raise'; seat: SeatNo; amount: Cents }    // raise TO this total
  | { type: 'allIn'; seat: SeatNo }                   // recorded as the call, bet or raise it amounts to
  | { type: 'ritChoice'; seat: SeatNo; twice: boolean }
  | { type: 'show'; seat: SeatNo };                   // voluntary show after the hand is complete
// every action also accepts  by?: 'player' | 'platform'  (default 'player')  and  reason?: 'timeout' | 'disconnected'

interface LegalActions {
  seat: SeatNo;
  fold: boolean;                    // always true on your turn
  check: boolean;
  call: Cents | null;               // chips to add; null = nothing to call
  callIsAllIn: boolean;
  bet: { min: Cents; max: Cents } | null;    // opening bet range (nobody has bet this round)
  raise: { min: Cents; max: Cents } | null;  // raise-to range
  allIn: { as: 'call' | 'bet' | 'raise'; amount: Cents; to: Cents } | null;
  pot: Cents;                       // every cent in the middle, this round's bets included
  currentBet: Cents;                // the bet to match on this round
  streetBet: Cents;                 // what this seat already has in on this round
}
```

At most one of `bet` and `raise` is non-null. Any whole-cent amount from `min` to `max` is legal. When a stack is smaller than the normal minimum, `min === max ===` the all-in total. To map onto the spec's protocol shape: `minRaiseToCents = (bet ?? raise)?.min ?? null`, `maxRaiseToCents = (bet ?? raise)?.max ?? null`, `callCents = call`, `canCheck = check`, `potCents = pot`.

```ts
interface HandState {            // PRIVATE
  version: 1;  handId: string;  rules: ResolvedRules;  isBombPot: boolean;
  seq: number;                   // number of actions applied
  phase: Phase;  street: Street;
  button: SeatNo;  smallBlindSeat: SeatNo | null;  bigBlindSeat: SeatNo | null;  straddleSeat: SeatNo | null;
  seats: SeatState[];            // dealt-in seats, ascending seat order
  deck: Card[];  deckPos: number;
  boards: Card[][];              // one board, or two
  runs: 1 | 2;                   // 2 once run-it-twice was agreed
  toAct: SeatNo | null;
  currentBet: Cents;  lastFullRaise: Cents;  lastAggressor: SeatNo | null;
  handsRevealed: boolean;        // live hands were turned face up because betting closed early
  rit: { asked: SeatNo[]; answers: { seat: SeatNo; twice: boolean }[] } | null;
  events: HandEvent[];           // the full ordered log = the hand history (private)
  result: HandResult | null;     // set when phase is 'complete'
}

interface SeatState {
  seat: SeatNo;  startingStack: Cents;  stack: Cents;  holeCards: Card[];
  streetBet: Cents;              // live chips in on this round
  contributed: Cents;            // live chips in over the whole hand, less uncalled bets returned
  dead: Cents;                   // dead money posted
  returned: Cents;  won: Cents;
  folded: boolean;               // all-in = !folded && stack === 0
  actedAtBet: Cents | null;
  shown: boolean;  mucked: boolean;
  runItTwice: 'ask' | 'always' | 'never';  autoMuck: boolean;
}

interface HandResult {           // PUBLIC
  handId: string;
  endedBy: 'fold' | 'showdown';
  runs: 1 | 2;
  boards: Card[][];
  pots: { index: number; amount: Cents; eligible: SeatNo[] }[];          // index 0 = main pot
  awards: { pot: number; board: number | null; seat: SeatNo; amount: Cents; oddCents: Cents }[];
  shown: { seat: SeatNo; cards: Card[]; hands: BoardHand[] }[];          // in the order shown
  mucked: SeatNo[];                                                       // no cards
  seats: { seat: SeatNo; startingStack: Cents; finalStack: Cents; net: number; invested: Cents; returned: Cents; won: Cents }[];
  rakeCents: 0;
}
interface BoardHand { board: number; category: HandCategory; rank: number; description: string; cards: Card[] }
```

`awards[].board` is null when the pot was not contested (everyone else folded, or only one seat was eligible). `awards[].oddCents` is the part of `amount` that came from leftover cents when tied winners split a share. `seats[].net = finalStack - startingStack` and the nets always sum to zero. `finalStack = startingStack - invested + won`.

```ts
interface HandView {
  handId: string;  viewer: SeatNo | 'spectator';  game: Game;  isBombPot: boolean;  seq: number;
  phase: Phase;  street: Street;
  button: SeatNo;  smallBlindSeat: SeatNo | null;  bigBlindSeat: SeatNo | null;  straddleSeat: SeatNo | null;
  boards: Card[][];              // only cards already dealt
  pots: PotInfo[];               // chips collected on finished rounds, as main and side pots
  potTotal: Cents;               // everything in the middle, this round's bets included (0 once complete)
  currentBet: Cents;  toAct: SeatNo | null;
  seats: { seat: SeatNo; stack: Cents; streetBet: Cents; folded: boolean; allIn: boolean;
           hasCards: boolean;                // draw card backs
           shownCards: Card[] | null }[];    // only after a legitimate reveal
  ritPrompt: { seats: SeatNo[] } | null;     // who is being asked
  runs: 1 | 2;
  you: { seat: SeatNo; holeCards: Card[];
         legalActions: LegalActions | null;  // only on your turn
         handStrength: string[] | null;      // one label per board; null once you fold or muck
         ritChoice: 'pending' | 'once' | 'twice' | null } | null;
  result: HandResult | null;
}
```

## Events

`startHand`, `applyAction` and `voidHand` return the events they produced, in order; `state.events` is the whole log and is the hand history. Events marked PRIVATE carry cards or choices that `redactEvents` blanks or drops for other viewers.

| `type` | Fields | When | Notes |
|---|---|---|---|
| `hand_started` | `handId, game, isBombPot, boardCount, button, smallBlindSeat, bigBlindSeat, seats: {seat, stack}[]` | First event | `game` is the game actually played (a bomb pot may override the table's) |
| `posted` | `seat, kind, amount, live, allIn` | Each forced payment | `kind`: `ante`, `sb`, `bb`, `bb_ante`, `live_bb`, `dead_sb`, `straddle`, `bomb_ante`. `live` = counts toward the seat's bet on the first round |
| `hole_cards` | `seat, count, cards` | After the posts, one per seat in dealing order | PRIVATE: `cards` is null for everyone but the owner; `count` stays so clients can draw card backs |
| `action` | `seat, action, amount, to, allIn, by, reason` | Each fold, check, call, bet, raise | `action` is never `allIn`: an all-in is recorded as what it amounts to, with `allIn: true`. `amount` = chips added, `to` = round total |
| `uncalled_returned` | `seat, amount` | End of a betting round (or after the posts) when part of a bet could not be matched | Always before any card is shown or dealt for that step |
| `pots` | `pots: PotInfo[]` | Whenever a betting round's bets are collected (also once after bomb-pot antes) | Main pot first |
| `street` | `street, board, cards, boardCards` | Each flop, turn and river, per board | `cards` = the new cards, `boardCards` = that board afterwards |
| `show` | `seat, cards, reason, hands: BoardHand[]` | `reason: 'all_in'` when betting closes with cards to come; `'showdown'` at showdown; `'voluntary'` after the hand | Seats shown at all-in appear again at showdown with their final hands |
| `muck` | `seat, cards` | Showdown | PRIVATE: `cards` is null for everyone but the owner |
| `rit_prompt` | `seats` | Players are asked once or twice | `seats` = who must answer |
| `rit_choice` | `seat, twice, by, reason` | Each answer | PRIVATE: delivered only to the seat that answered |
| `rit_result` | `runs: 1 \| 2` | The question is settled | Emitted also when standing preferences settle it without a prompt. Not emitted when run-it-twice is off or not offered |
| `awards` | `awards: Award[]` | Once, at the end | |
| `hand_complete` | `result: HandResult` | Last event of a finished hand (a later voluntary `show` may follow) | |
| `hand_voided` | `reason, stacks: {seat, stack}[]` | `voidHand` | |

Typical order: `hand_started`, `posted`..., `hole_cards`..., then per round `action`... (`uncalled_returned`) `pots` `street`; then `show`/`muck`..., `awards`, `hand_complete`. When betting closes early: ... (`uncalled_returned`) `pots`, `show` (all-in) per live seat, (`rit_prompt`, `rit_choice`..., `rit_result`), `street`..., `show` (showdown)..., `awards`, `hand_complete`.

## How the server drives a hand

```ts
import {
  EngineError, applyAction, awaiting, planNextHand, redactEvents, shuffleDeck, startHand, timeoutAction, viewFor,
} from '@poker/engine';
import { randomInt } from 'node:crypto';

// 1. Plan the hand (blind hands). The server keeps `tableSeats` and `positions` between hands.
const plan = planNextHand({ seats: tableSeats, previous: positions, firstButton });
tableSeats = plan.seats;            // updated new/debt flags
positions = plan.positions;         // pass back as `previous` next time

// 2. Start it.
let { state, events } = startHand({
  handId,
  config: tableConfig,              // the TableConfig fields the engine reads
  button: plan.button,
  smallBlindSeat: plan.smallBlindSeat,
  bigBlindSeat: plan.bigBlindSeat,
  deck: shuffleDeck((n) => randomInt(n)),
  seats: plan.dealtIn.map((entry) => ({
    ...entry,                       // seat, postLiveBigBlind, postDeadSmallBlind
    stack: stackOf(entry.seat),
    wantsStraddle: armedStraddle(entry.seat),
    runItTwice: ritPreference(entry.seat),
    autoMuck: autoMuckPreference(entry.seat),
  })),
});
publish(state, events);

// 3. Loop until nobody is awaited.
function publish(state, events) {
  persist(state);                                           // private
  for (const viewer of [...seatedPlayers, 'spectator']) {
    send(viewer, redactEvents(events, viewer));             // never the raw events
    send(viewer, viewFor(state, viewer));                   // or only on (re)connect
  }
  const waiting = awaiting(state);
  if (waiting === null) return finishHand(state);           // phase is 'complete'
  if (waiting.type === 'action') startActionClock(waiting.seat);   // 4.4: base clock, then time bank
  if (waiting.type === 'rit') startRitClock();                     // runItTwice.promptTimeoutSec
}

// 4. A player acts. `message.kind` is fold/check/call/bet/raise (or allIn); amountCents is the round total.
function onAct(seat, message) {
  try {
    const step = applyAction(state, { type: message.kind, seat, amount: message.amountCents });
    state = step.state;
    publish(state, step.events);
  } catch (error) {
    if (error instanceof EngineError) return reject(seat, error.code);   // state is unchanged
    throw error;
  }
}

// 5. A clock expires (action clock after the time bank, or the run-it-twice prompt).
function onClockExpired() {
  const action = timeoutAction(state);      // check-else-fold, or "once"; by: 'platform', reason: 'timeout'
  if (action === null) return;
  const step = applyAction(state, action);
  state = step.state;
  publish(state, step.events);
}

// 6. Run-it-twice answers arrive as ordinary actions.
function onRitChoice(seat, twice) { /* same as onAct with { type: 'ritChoice', seat, twice } */ }

// 7. The hand is over.
function finishHand(state) {
  for (const seat of state.result.seats) setStack(seat.seat, seat.finalStack);   // one settlement batch keyed by handId
  storeHistory(state.handId, state.events);                 // private, full
  // a player's own history: redactEvents(state.events, thatSeat)
}
```

Points the server must respect:

- **Only the awaited seat's action is accepted.** Anything else throws `not_your_turn` / `wrong_phase`. A stale or duplicate client message is rejected the same way; `state.seq` (also in every view) lets the client echo which decision it is answering, so the server can drop late duplicates before calling the engine.
- **The action clock is the server's** (spec 4.4). After every step, `awaiting(state)` says whose clock to start. On expiry apply `timeoutAction(state)`. For a disconnected seat apply the same action with `reason: 'disconnected'` if you want the history to say so.
- **Legal actions go to the acting seat only.** They are in `viewFor(state, seat).you.legalActions` (null for everyone else) and in `legalActions(state)`.
- **Run-it-twice prompt.** When betting closes with cards to come and the table has `runItTwice.mode: 'prompt'`, the engine first emits `show` events (all live hands face up) and then, unless standing preferences already settle it, stops in `phase: 'rit_prompt'` with a `rit_prompt` event. `awaiting(state)` is `{ type: 'rit', seats }` with the seats still to answer. Each answer is `applyAction(state, { type: 'ritChoice', seat, twice })`. The first "once" settles it as once immediately; when every asked seat has said twice it is twice. When `promptTimeoutSec` passes, apply `timeoutAction(state)` once: it answers "once" for a pending seat, which settles the prompt. Other players never see an answer (the `rit_choice` event is delivered only to its author); everyone sees `rit_result`.
- **A hand can finish inside `startHand`** or inside any `applyAction` (the engine runs out boards, shows down and awards without stopping, because no decision remains). Always check `awaiting(state)` rather than assuming a street.
- **Voluntary show.** After `phase: 'complete'` any dealt-in seat that has not shown may send `{ type: 'show', seat }` (if `showdown.voluntaryShow` is on). It produces a `show` event with `reason: 'voluntary'`, appends to `result.shown`, and moves no chips. Stop accepting it when the next hand starts.
- **Bomb pots.** The server decides when (`bombPot.trigger`, `everyNHands`) and collects opt-outs before the hand. Call `planBombPotHand` (the button does not move and no blind debt changes), then `startHand({ ..., bombPot: true, button: plan.button, seats })` without blind seats. Keep the stored `BlindPositions` untouched for the next blind hand.
- **If the engine throws `invariant`**, or the table process cannot continue a hand, call `voidHand(state, reason)` and restore stacks from the event.
- **Never log `HandState`.** It contains the deck.

## Worked example

Blinds 50/100, run-it-twice on, three players. Seat 0 has the button and 100.00, seat 1 has 100.00, seat 2 has 40.00.

```ts
const config = { game: 'NLH', blinds: { sbCents: 50, bbCents: 100 }, runItTwice: { mode: 'prompt' } } as const;
// Dealing order is seat 1, seat 2, seat 0: seat 1 gets As Ah, seat 2 gets Kd Kc, seat 0 gets 7d 2c.
const deck = deckFromTop(['As', 'Kd', '7d', 'Ah', 'Kc', '2c', '3s', '4h', '9d', 'Jc', '8s', 'Kh', '2d']);

let { state, events } = startHand({
  handId: 'hand-1', config, deck, button: 0,
  seats: [{ seat: 0, stack: 10000 }, { seat: 1, stack: 10000 }, { seat: 2, stack: 4000 }],
});
// events:
//   hand_started  { button: 0, smallBlindSeat: 1, bigBlindSeat: 2, ... }
//   posted        { seat: 1, kind: 'sb', amount: 50, live: true, allIn: false }
//   posted        { seat: 2, kind: 'bb', amount: 100, live: true, allIn: false }
//   hole_cards    { seat: 1, count: 2, cards: ['As', 'Ah'] }   (private)
//   hole_cards    { seat: 2, count: 2, cards: ['Kd', 'Kc'] }   (private)
//   hole_cards    { seat: 0, count: 2, cards: ['7d', '2c'] }   (private)

awaiting(state);       // { type: 'action', seat: 0 }
legalActions(state);   // { seat: 0, fold: true, check: false, call: 100, callIsAllIn: false, bet: null,
                       //   raise: { min: 200, max: 10000 }, allIn: { as: 'raise', amount: 10000, to: 10000 },
                       //   pot: 150, currentBet: 100, streetBet: 0 }

({ state } = applyAction(state, { type: 'fold', seat: 0 }));
({ state } = applyAction(state, { type: 'raise', seat: 1, amount: 300 }));   // action { action: 'raise', amount: 250, to: 300 }
({ state, events } = applyAction(state, { type: 'call', seat: 2 }));
// events: action { seat: 2, action: 'call', amount: 200, to: 300 }
//         pots   { pots: [{ index: 0, amount: 600, eligible: [1, 2] }] }
//         street { street: 'flop', board: 0, cards: ['3s', '4h', '9d'], boardCards: ['3s', '4h', '9d'] }
awaiting(state);       // { type: 'action', seat: 1 }   first live seat left of the button

({ state } = applyAction(state, { type: 'bet', seat: 1, amount: 400 }));
({ state } = applyAction(state, { type: 'allIn', seat: 2 }));                 // action { action: 'raise', amount: 3700, to: 3700, allIn: true }
({ state, events } = applyAction(state, { type: 'call', seat: 1 }));
// Betting is closed with two cards to come. events:
//   action     { seat: 1, action: 'call', amount: 3300, to: 3700 }
//   pots       { pots: [{ index: 0, amount: 8000, eligible: [1, 2] }] }
//   show       { seat: 1, cards: ['As', 'Ah'], reason: 'all_in', hands: [{ board: 0, description: 'Pair of Aces', ... }] }
//   show       { seat: 2, cards: ['Kd', 'Kc'], reason: 'all_in', hands: [{ board: 0, description: 'Pair of Kings', ... }] }
//   rit_prompt { seats: [1, 2] }
state.phase;           // 'rit_prompt'
awaiting(state);       // { type: 'rit', seats: [1, 2] }
timeoutAction(state);  // { type: 'ritChoice', seat: 1, twice: false, by: 'platform', reason: 'timeout' }

({ state } = applyAction(state, { type: 'ritChoice', seat: 1, twice: true }));   // rit_choice (private to seat 1)
({ state, events } = applyAction(state, { type: 'ritChoice', seat: 2, twice: true }));
// events:
//   rit_choice { seat: 2, twice: true }                         (private to seat 2)
//   rit_result { runs: 2 }
//   street { street: 'turn',  board: 0, cards: ['Jc'] }         first run takes the next cards
//   street { street: 'river', board: 0, cards: ['8s'] }
//   street { street: 'turn',  board: 1, cards: ['Kh'] }         second run takes the cards after those
//   street { street: 'river', board: 1, cards: ['2d'] }
//   show   { seat: 1, reason: 'showdown', hands: [Pair of Aces on board 0, Pair of Aces on board 1] }
//   show   { seat: 2, reason: 'showdown', hands: [Pair of Kings on board 0, Three of a Kind, Kings on board 1] }
//   awards { awards: [{ pot: 0, board: 0, seat: 1, amount: 4000, oddCents: 0 },
//                     { pot: 0, board: 1, seat: 2, amount: 4000, oddCents: 0 }] }
//   hand_complete { result }

state.result.seats;
// [{ seat: 0, startingStack: 10000, finalStack: 10000, net: 0, invested: 0,    returned: 0, won: 0 },
//  { seat: 1, startingStack: 10000, finalStack: 10000, net: 0, invested: 4000, returned: 0, won: 4000 },
//  { seat: 2, startingStack: 4000,  finalStack: 4000,  net: 0, invested: 4000, returned: 0, won: 4000 }]

redactEvents(state.events, 0).filter((e) => e.type === 'hole_cards');
// [{ seat: 1, count: 2, cards: null }, { seat: 2, count: 2, cards: null }, { seat: 0, count: 2, cards: ['7d', '2c'] }]
```

## Between hands: button, blinds and debts

The table server keeps two things between hands and feeds them to `planNextHand`:

```ts
interface TableSeat {            // one per OCCUPIED seat; empty seats are not listed
  seat: SeatNo;
  sittingIn: boolean;            // ready to be dealt: seated, has chips, not sitting out or away
  isNew: boolean;                // has not been dealt a hand since sitting down
  owesBigBlind: boolean;         // missed a big blind
  owesSmallBlind: boolean;       // missed a small blind
  postToEnter: boolean;          // a returning player who owes blinds chose "post now" over "wait for the big blind"; ignored for a new player
}
interface BlindPositions { button: SeatNo; smallBlind: SeatNo; bigBlind: SeatNo }   // seat positions of the last blind hand

interface NextHandInput { seats: TableSeat[]; previous: BlindPositions | null; firstButton?: SeatNo }
interface NextHandPlan {
  positions: BlindPositions;     // store; pass back as `previous`
  button: SeatNo;                // -> startHand.button
  smallBlindSeat: SeatNo | null; // -> startHand.smallBlindSeat (null = dead small blind)
  bigBlindSeat: SeatNo;          // -> startHand.bigBlindSeat
  dealtIn: { seat: SeatNo; postLiveBigBlind: boolean; postDeadSmallBlind: boolean }[];   // -> startHand.seats
  waiting: SeatNo[];             // sitting in but not dealt this hand
  seats: TableSeat[];            // store: flags after this hand's posts and misses
  freshStart: boolean;           // positions were assigned from scratch and debts cleared
}
interface BombPotPlan { button: SeatNo; dealtIn: SeatNo[] }
```

The server's part: create a `TableSeat` with `isNew: true` when a player sits down, delete it when they leave, set `sittingIn` from the seat state (false when sitting out, away or out of chips), set `postToEnter` from the player's "post or wait" choice, and replace its list with `plan.seats` after each plan. `planNextHand` throws `not_enough_players` with fewer than two sitting in (`canStartHand` checks first). The functions never modify their input.

What `planNextHand` does (spec 5.7):

1. **Dead button.** The big blind moves to the next sitting-in player clockwise from the last big blind seat. The small blind position is the seat that was the big blind; the button position is the seat that was the small blind. Either may be empty or sitting out, in which case that post is not made (`smallBlindSeat: null`) or the button is dead. Nobody posts the big blind twice in a row because someone left.
2. **Heads-up.** With exactly two players sitting in, the big blind still moves by rule 1 and the other player is button and small blind. Both are dealt in and any debt they carried is cleared.
3. **First hand** (`previous: null`): the button goes to `firstButton` (or the next sitting-in seat after it; default the lowest sitting-in seat), blinds to its left, everyone sitting in is dealt in.
4. **Who is dealt in.** The big blind seat always (posting it clears "new" and any debt). A new player (one who has just sat down and bought in) is dealt in the next hand wherever their seat is, with nothing extra to post; they pay a blind only when one lands on their seat. A player who is not new and owes nothing is dealt in normally. A returning player who owes blinds is dealt in only with `postToEnter` and only if their seat is past the big blind and before the button; they post a live big blind and a dead small blind as owed. Otherwise they wait, and the big blind reaches them within one orbit.
5. **Debts.** A seated player who is not sitting in owes a big blind and a small blind once the big blind passes their seat, and a small blind if the small blind position lands on their seat. Flags, not counters: the debt can never exceed one of each. New players and players sitting in are never charged. Waiting for the big blind clears the debt when it arrives.
6. **Bomb pots** (`planBombPotHand`): the button stays where it was, everyone sitting in who is not in `optedOut` is dealt in (new and indebted players included), nobody posts a blind and no debt changes.

## Rule choices

Where the spec gives a rule or an `[OURS]` default, that is what the engine does. This list is every place where the spec was silent, ambiguous, or where the literal wording needed a decision. Items marked **(differs from the spec's wording)** deserve a second look by the founders.

**Betting**

1. **Fold is always legal on your turn**, including when a check is free. The client should hide or confirm it; the engine does not forbid it.
2. **A check counts as having acted** for the reopening rule: a player who checked and then faces an all-in bet smaller than the minimum bet may call or fold but not raise.
3. **Reopening test** (5.2 rules 1 to 3): a seat that already acted may raise again only if the bet has risen by at least one full raise (`lastFullRaise`) since it last acted, whether through one raise or several short all-ins added together. A short all-in never changes `lastFullRaise`.
4. **A short all-in opening bet** (less than one big blind) leaves the raise size at one big blind: the next minimum raise is to `shortBet + bigBlind`. There is no "complete to a full bet" option.
5. **Nobody may raise when every opponent is all-in** (the extra could never be called). Only call or fold is offered.
6. **Short big blind or straddle.** The bet to match before the flop is the full nominal big blind (or straddle) even if the player who posted it was all-in for less; the minimum raise is to twice the nominal amount. Whatever nobody could match is returned.
7. **Call amount is capped by what opponents can match.** If every live opponent is all-in for less than the nominal bet, the caller is asked only for the largest amount an opponent has in (heads-up against a big blind all-in for 6 at 5/10, the small blind calls 1, not 5). If the caller already covers it, no decision is asked at all.
8. **`allIn` is a convenience action**, recorded in the history as the call, bet or raise it amounts to. It is offered only when the whole stack is a legal amount (so in pot-limit only when the stack is within the pot limit, and never as a raise when raising is not open to the seat).
9. **Pot-limit maximum is never below the minimum legal bet.** If the pot is smaller than one big blind, the maximum opening bet is one big blind. The pot counts the small blind at its real value, antes, dead money and all bets on the current round; the "call" part uses the nominal bet to match.

**Pots**

10. **Uncalled bets are returned at the end of each betting round** (and after the posts when nobody can act), before any card is turned or dealt. The uncalled part is the amount by which the largest live contribution exceeds the next largest contribution of any player, folded players included. A player who gets chips back is no longer all-in.
11. **A pot only one seat can win** (it holds chips folded players put in above the last caller) is kept as its own pot and awarded without a board (`award.board: null`). It does not oblige that seat to show.
12. **Dead money goes into the main pot (differs from the spec's wording).** The spec's side-pot pseudocode counts "total cents put in during the whole hand" per player, which would hand a returning player's dead small blind back to them as an uncalled bet. The engine keeps dead money (dead small blinds and a big-blind ante) out of the contribution levels and adds it to the main pot; it is never returned as uncalled.
13. **Per-player antes** are posted before the blinds, clockwise from the left of the button, and count as contributions for side pots but not toward the bet. A player who is all-in on the ante can win only that much from each player.
14. **Big-blind ante** (`ante.type: 'big_blind'`): the big blind posts the blind first, then `ante.cents` as dead money. (Rooms differ on which comes first for a short stack.)
15. **`oddCents`** on an award marks only leftover cents from splitting a share among tied winners (5.3 rule 1). The odd cent from halving a pot between two boards goes to the first board (5.3 rule 2) and shows up as the larger `amount` there.

**Posting**

16. **Returning player, short stack:** the live big blind is posted first, then the dead small blind with what is left.
17. **`postLiveBigBlind` and `postDeadSmallBlind` are ignored on the big blind seat** (posting the big blind clears the debt) and in bomb pots.
18. **Straddle:** only the first dealt-in seat left of the big blind, only with three or more dealt in, only if armed (`wantsStraddle`) or `straddle.mandatory`, and only if the seat can cover the full amount (exactly all-in is allowed; a short straddle is not posted). The amount is `straddle.amountBb × big blind` (default 2). Other seats' `wantsStraddle` is ignored.
19. **Blind seats can be given explicitly** so the dead-button rule works; the engine does not check that they are "sensible" beyond: the big blind seat is dealt in, the two differ.

**Dealing**

20. **No burn cards.** Burning protects against marked physical cards and has no purpose online; cards come off the deck in order. So there are no burn cards to protect.
21. **Dealing order** as described under Conventions; double boards are dealt board 0 then board 1 on each street.

**Bomb pots**

22. The table's ordinary ante, blinds and straddle are not charged in a bomb pot; only `bombPot.anteBb × big blind` from every dealt-in player.
23. `bombPot.game` may switch the game for the bomb-pot hand; `state.rules.game` and `hand_started.game` say which game is being played.
24. If at most one player has chips left after the antes, the uncalled part is returned, hands go face up and the boards are run out.
25. Run-it-twice **is** offered in a single-board bomb pot (the spec only excludes double-board ones).

**Run-it-twice**

26. Only live seats whose standing preference is `'ask'` are prompted. Any live `'never'` settles it as once with no prompt; if every live seat is `'always'` it is twice with no prompt. `rit_result` is emitted in all three cases.
27. The single live player who still has chips behind is asked too (they are a live player).
28. One "once" ends the prompt immediately; the engine does not wait for the remaining answers.
29. On expiry the server applies `timeoutAction` once; it records a platform "once" for the first pending seat.
30. `result.runs` is 2 only for run-it-twice. A double-board bomb pot has two boards with `runs: 1`.

**Showdown**

31. **Show or muck is automatic; there is no interactive step.** Going in showdown order, a hand is shown if it can still win part of a contested pot it is eligible for (it ties or beats every hand already shown by seats eligible for that pot, on at least one board), or if the seat has `autoMuck: false`. Otherwise it is mucked. The first seat in order therefore always shows. The spec's 5-second show-or-muck timer is not needed.
32. **"Last player to bet or raise"** on the river includes a short all-in raise. If the river was checked through, or hands were already face up, the order starts with the first live seat left of the button.
33. When hands were turned face up because betting closed with cards to come, nobody mucks.
34. **Voluntary show** is open to any dealt-in seat after the hand is complete, including seats that folded or mucked, if `showdown.voluntaryShow` is true.
35. **Spectators** see legitimately shown hole cards (they are public at that point) and nothing else. The spec's row 14 could be read as "never any hole cards"; if that is wanted, strip `shownCards` and `show` events for spectators in the server.

**Evaluation and labels**

36. Label wording as listed under Hand evaluation. A royal flush has category `straight_flush` and the description `"Royal Flush"`.
37. Before the flop the label is the made hand of the hole cards only (Omaha: the best two of four).

**Between hands**

38. **What a missed blind costs:** passed by the big blind → owes one big blind and one small blind; small blind position landing on a sitting-out player's seat → owes one small blind.
39. **Where a player may enter (differs from the spec):** the spec says a new player waits for the big blind or posts one, and is never dealt in on the button or in the small blind. By a founder's decision that no longer applies to new players: they are dealt in the next hand from any seat and post nothing extra (item 4). The card-room rule still applies to returning players who owe blinds: they may post in only from a seat past the big blind and before the button. Such a player on the button, on the small blind, or between the button and the big blind waits until the button has passed.
40. A player who owes nothing but sits between the button and the big blind (this can arise after a restart or after heads-up play) also waits until the button has passed.
41. **Big blind catches the button.** If nobody is sitting in between the last big blind and the last small blind seats (everyone else sat between the two old blinds, typically after heads-up play), the button takes the nearest occupied seat before the small blind instead of the old small blind seat, so the order button → small blind → big blind is kept.
42. **Heads-up clears debts** for both players, and both are always dealt in.
43. **Restart fallback.** If the rules would leave fewer than two players dealt in (everyone else is a returning player waiting for the big blind), the table restarts as if for a first hand from the button's seat: everyone sitting in is dealt in and their debts are cleared (`freshStart: true`). Seated players the new blinds skip over are charged as in item 38.

**Other**

44. **Timeouts:** check if legal, otherwise fold (spec default), recorded with `by: 'platform'`.
45. **Config limits:** `0 < sbCents <= bbCents`; `straddle.amountBb × bb` and `bombPot.anteBb × bb` must be whole cents; a straddle must be larger than the big blind; an ante that is switched on must be greater than zero.
46. **Chip accounting is checked on every finished hand:** awards = pots = chips in the middle, and final stacks sum to starting stacks. A mismatch throws `invariant` rather than paying out.

## Not included

- **Re-straddle, button straddle** (`straddle.reStraddle`, `buttonStraddle`): not implemented; the fields are ignored if present.
- **Side games** (`sideGames`: rabbit hunt, seven-deuce bounty, show one card).
- **Sit-and-go / tournament rules.** Cash hands only.
- **Clocks, time bank, action ids, pre-actions, opt-outs, the bomb-pot trigger:** server concerns. The engine exposes `awaiting`, `timeoutAction` and `state.seq` for them.
- **Deck custody and commitments** (doc 02): the engine receives the whole deck in `startHand` and keeps it in the private state. Street-by-street release from an isolated module, encryption at rest and per-card commitments belong in the server around this library.

## Files and tests

```
src/
  types.ts      every public type
  errors.ts     EngineError and its codes
  money.ts      cents validation
  cards.ts      cards, deck, shuffle
  evaluate.ts   hand evaluation and labels
  seats.ts      clockwise seat order
  pots.ts       side pots, board split, odd cent
  config.ts     HandConfig validation and defaults
  state.ts      internal helpers over HandState
  betting.ts    legalActions, call amount, who acts next
  start.ts      startHand: validation, posts, deal
  actions.ts    applyAction, timeoutAction, awaiting, voidHand
  progress.ts   between decisions: uncalled bets, streets, run-outs, run-it-twice
  showdown.ts   show or muck, awards, result
  view.ts       viewFor, redactEvents
  table.ts      between hands: nextButton, planNextHand, planBombPotHand
  index.ts      the public exports
test/
  cards, evaluate, blinds, betting, pots, showdown, straddle, potlimit, bombpot, rit,
  timeouts, view, table, fuzz (.test.ts)
  reference-evaluator.ts   an independent evaluator used only to cross-check
  leaks.ts                 the "no hidden card in anything sent" detector
  oracle.ts                an independent settlement from the hand history, used by the fuzz test
  helpers.ts, internal.ts  test utilities
```

What the tests establish:

- **Evaluator:** known hands; every one of the 2,598,960 five-card hands, with category counts 40 / 624 / 3,744 / 5,108 / 10,200 / 54,912 / 123,552 / 1,098,240 / 1,302,540, exactly 7,462 distinct strengths, and the same strict ordering as an independently written evaluator; random seven-card (Hold'em) and nine-card (Omaha) deals against brute force over that reference; Omaha must-use-two cases.
- **Each rule in section 5** has direct tests with hand-computed expectations, including the spec's worked examples for minimum raise, side pots and pot-limit.
- **Randomised play-outs** (seeded, reproducible): 6,000 independent hands plus 40 table sessions driven by `planNextHand`, 2 to 9 seats, both games, antes, straddles, single and double bomb pots, run-it-twice on and off, random legal actions. After every step: chips are conserved exactly, no stack is negative, the hand is waiting for someone or finished, every action `legalActions` offers is accepted, every action it does not offer is refused with a typed error, the input state (deep-frozen) is untouched, and no view or redacted log holds a card its viewer may not know. States are regularly round-tripped through JSON mid-hand. At the end of every hand an independent settlement (`test/oracle.ts`: its own pot algorithm and odd-cent rule, the reference evaluator, and nothing but the event log as input) must pay every seat exactly what the engine paid.
- **Table rules:** 400 random sessions of players arriving, leaving, sitting out and returning, checking the dead-button invariants on every plan.
