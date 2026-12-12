import type { Card, Id, TableView } from '@poker/protocol';

export interface Stats {
  hands: number;
  handsByTable: Map<string, number>;
  /** Moves the robots sent and the server accepted. */
  actions: number;
  allInHands: number;
  sidePotHands: number;
  /** Hands where the players agreed to run the board twice. */
  twoBoardHands: number;
  bombPots: number;
  showdowns: number;
  /** Times a robot let its clock run out on purpose. */
  clockRunOuts: number;
  rebuys: number;
  /** Times a robot left a table and took its chips back to its wallet. */
  cashOuts: number;
  chatLines: number;
}

interface HandNote { holes: Map<number, Card[]>; allIn: boolean; counted: boolean }

const KEEP_HANDS = 400;

/**
 * Watches everything the robots are sent and records anything that should never
 * happen. It only knows what a player's phone would know, so every check here is
 * one a suspicious player could make for themselves.
 */
export class Monitor {
  readonly problems: string[] = [];
  readonly stats: Stats = {
    hands: 0, handsByTable: new Map(), actions: 0, allInHands: 0, sidePotHands: 0, twoBoardHands: 0, bombPots: 0,
    showdowns: 0, clockRunOuts: 0, rebuys: 0, cashOuts: 0, chatLines: 0,
  };
  onProblem: (text: string) => void = () => {};
  private readonly hands = new Map<Id, HandNote>();

  problem(text: string): void {
    if (this.problems.includes(text) || this.problems.length >= 100) return;
    this.problems.push(text);
    this.onProblem(text);
  }

  /** Check one table view as seen by one robot. */
  observe(view: TableView, viewer: string): void {
    const hand = view.hand;
    if (!hand) return;
    const table = view.config.name;
    const where = `${table}, hand #${hand.handNumber}`;
    const mySeat = view.me?.seat ?? null;

    // While anyone still has a decision to make, nobody else's cards may be visible.
    if (hand.actingSeat !== null) {
      for (const seat of hand.seats) {
        if (seat.seat !== mySeat && seat.cards !== null) {
          this.problem(`${where}: ${viewer} was sent seat ${seat.seat}'s cards while the betting was still going on.`);
        }
      }
    }

    let note = this.hands.get(hand.handId);
    if (!note) {
      note = { holes: new Map(), allIn: false, counted: false };
      this.hands.set(hand.handId, note);
      if (this.hands.size > KEEP_HANDS) this.hands.delete(this.hands.keys().next().value as Id);
    }

    // A dealt-in player holds two cards in Hold'em and four in Omaha.
    if (view.me && hand.seats.some((seat) => seat.seat === mySeat && seat.inHand)) {
      const expected = hand.game === 'PLO4' ? 4 : 2;
      if (view.me.holeCards.length === expected) {
        note.holes.set(view.me.seat, view.me.holeCards);
      } else if (hand.winners === null) {
        this.problem(`${where}: ${viewer} holds ${view.me.holeCards.length} cards; expected ${expected}.`);
      } else if (view.me.holeCards.length !== 0) {
        // A finished hand stays on screen until the next deal. Someone who has just taken a seat that was
        // dealt into it was not in that hand, and must be shown none of its cards.
        this.problem(`${where}: ${viewer} was shown ${view.me.holeCards.length} cards of a finished hand; expected ${expected} or none.`);
      }
    }

    if (hand.seats.some((seat) => seat.allIn)) note.allIn = true;

    for (const board of hand.boards) {
      if (board.length > 5) this.problem(`${where}: a board has ${board.length} cards.`);
      if (new Set(board).size !== board.length) this.problem(`${where}: the same card appears twice on a board.`);
    }

    if (!hand.winners || note.counted) return;
    note.counted = true;
    this.stats.hands += 1;
    this.stats.handsByTable.set(table, (this.stats.handsByTable.get(table) ?? 0) + 1);
    if (note.allIn) this.stats.allInHands += 1;
    if (hand.pots.length >= 2) this.stats.sidePotHands += 1;
    if (hand.isBombPot) this.stats.bombPots += 1;
    if (hand.boards.length === 2) this.stats.twoBoardHands += 1;
    if (hand.winners.some((winner) => winner.handDescription !== null)) this.stats.showdowns += 1;

    // No rake: what the winners are paid is exactly what went into the pot.
    const paid = hand.winners.reduce((sum, winner) => sum + winner.amount, 0);
    if (paid !== hand.totalPot) this.problem(`${where}: the pot was ${hand.totalPot} cents but ${paid} cents were paid out.`);

    // One deck: no card may be in two hands, or in a hand and on a board.
    // (Two boards from running it twice legitimately share the cards dealt before the all-in.)
    const onBoard = new Set<Card>(hand.boards.flat());
    const held = new Set<Card>();
    for (const [seat, cards] of note.holes) {
      for (const card of cards) {
        if (held.has(card) || onBoard.has(card)) this.problem(`${where}: the ${card} in seat ${seat}'s hand also appears elsewhere in the same hand.`);
        held.add(card);
      }
    }
  }
}
