import type { Card, HandHistory, HandHistoryEvent, HandHistorySummary, Id, PublicUser, WinnerView } from '@poker/protocol';
import type { Db } from '../db';
import { forbidden, notFound } from '../errors';
import type { SnapshotSource } from './snapshot';
import { isUuid } from './util';

/** Everything the table records about one finished hand. Hole cards of every player are stored server-side only. */
export interface HandRecord {
  handId: Id; tableId: Id; tableName: string; groupId: Id; handNumber: number; game: 'NLH' | 'PLO4';
  smallBlind: number; bigBlind: number; buttonSeat: number; totalPot: number; boards: Card[][];
  players: { seat: number; user: PublicUser; startStack: number; net: number; cards: Card[]; shown: boolean; rakeSaved: number }[];
  events: HandHistoryEvent[]; winners: WinnerView[]; deckCommitment: string; deckReveal: string; playedAt: number;
}

interface Row {
  id: string; table_id: string; hand_number: number; game: 'NLH' | 'PLO4'; small_blind: number; big_blind: number; button_seat: number;
  total_pot: number; boards: Card[][]; players: (HandRecord['players'][number])[]; events: HandHistoryEvent[]; winners: WinnerView[];
  deck_commitment: string; deck_reveal: string | null; played_at: Date; table_name: string;
}

export type History = ReturnType<typeof createHistory>;

export function createHistory(deps: { db: Db }) {
  const { db } = deps;

  async function save(record: HandRecord): Promise<void> {
    await db.tx(async (tx) => {
      const inserted = await tx.query(
        `INSERT INTO hand_record (id, table_id, hand_number, game, small_blind, big_blind, button_seat, total_pot, boards, players, events, winners, deck_commitment, deck_reveal, played_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11::jsonb,$12::jsonb,$13,$14,$15) ON CONFLICT (id) DO NOTHING`,
        [record.handId, record.tableId, record.handNumber, record.game, record.smallBlind, record.bigBlind, record.buttonSeat, record.totalPot,
          JSON.stringify(record.boards), JSON.stringify(record.players), JSON.stringify(record.events), JSON.stringify(record.winners),
          record.deckCommitment, record.deckReveal, new Date(record.playedAt)]);
      if (inserted.rowCount === 0) return;
      for (const p of record.players) {
        await tx.query('INSERT INTO hand_player (hand_id, user_id, seat, net, rake_saved, cards, played_at) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7) ON CONFLICT DO NOTHING',
          [record.handId, p.user.id, p.seat, p.net, p.rakeSaved, JSON.stringify(p.cards), new Date(record.playedAt)]);
      }
      await tx.query('UPDATE poker_table SET hands_played = hands_played + 1 WHERE id = $1', [record.tableId]);
      await tx.query('UPDATE poker_group SET hands_played = hands_played + 1 WHERE id = $1', [record.groupId]);
    });
  }

  /** Build the view for one reader: their own cards plus cards shown at the table. Nobody else's. */
  function toHistory(row: Row, viewerId: Id | null): HandHistory {
    const mine = row.players.find((p) => p.user.id === viewerId);
    return {
      handId: row.id, handNumber: Number(row.hand_number), tableId: row.table_id, tableName: row.table_name, game: row.game,
      stakes: { smallBlind: Number(row.small_blind), bigBlind: Number(row.big_blind) }, playedAt: row.played_at.getTime(),
      myCards: mine?.cards ?? [], boards: row.boards, myNet: mine?.net ?? 0, totalPot: Number(row.total_pot), buttonSeat: row.button_seat,
      players: row.players.map((p) => ({
        seat: p.seat, user: p.user, startStack: p.startStack, net: p.net, cards: p.shown || p.user.id === viewerId ? p.cards : null,
      })),
      events: row.events, winners: row.winners,
      // Only the fingerprint. row.deck_reveal is the whole deck in dealing order and must never be sent to anyone:
      // with it a reader could work out what every folded player held.
      fairness: { deckCommitment: row.deck_commitment },
    };
  }

  const SELECT = `SELECT h.*, (t.config->>'name') AS table_name FROM hand_record h JOIN poker_table t ON t.id = h.table_id`;

  async function listFor(userId: Id, limit = 50): Promise<HandHistorySummary[]> {
    const r = await db.query<Row>(
      `${SELECT} JOIN hand_player hp ON hp.hand_id = h.id AND hp.user_id = $1 ORDER BY hp.played_at DESC LIMIT $2`, [userId, limit]);
    return r.rows.map((row) => {
      const full = toHistory(row, userId);
      return {
        handId: full.handId, handNumber: full.handNumber, tableId: full.tableId, tableName: full.tableName, game: full.game, stakes: full.stakes,
        playedAt: full.playedAt, myCards: full.myCards, boards: full.boards, myNet: full.myNet, totalPot: full.totalPot,
      };
    });
  }

  async function get(userId: Id, handId: Id): Promise<HandHistory> {
    if (!isUuid(handId)) throw notFound('Hand');
    const r = await db.query<Row>(`${SELECT} WHERE h.id = $1`, [handId]);
    const row = r.rows[0];
    if (!row) throw notFound('Hand');
    if (!row.players.some((p) => p.user.id === userId)) throw forbidden('You can open only hands you played.');
    return toHistory(row, userId);
  }

  /**
   * What the snapshot builder needs to make a frozen copy of a hand for one of its players: the finished hand
   * with every seat's cards and whether they were shown, so the builder can decide what may be copied.
   * Written out field by field, and the deck order (deck_reveal) is not among the fields: it never leaves this module.
   *
   * A hand has a record only once it is over (finishHand writes it after the pot is paid), so a hand still
   * being played cannot be shared: there is nothing here to find.
   */
  async function source(userId: Id, handId: Id): Promise<SnapshotSource> {
    if (!isUuid(handId)) throw notFound('Hand');
    const r = await db.query<Row & { group_id: string }>(
      `SELECT h.id, h.table_id, h.hand_number, h.game, h.small_blind, h.big_blind, h.button_seat, h.total_pot, h.boards, h.players, h.events,
              h.winners, h.deck_commitment, h.played_at, (t.config->>'name') AS table_name, t.group_id
       FROM hand_record h JOIN poker_table t ON t.id = h.table_id WHERE h.id = $1`, [handId]);
    const row = r.rows[0];
    if (!row) throw notFound('Hand');
    if (!row.players.some((p) => p.user.id === userId)) throw forbidden('You can open only hands you played.');
    return {
      handId: row.id, tableId: row.table_id, groupId: row.group_id, tableName: row.table_name, handNumber: Number(row.hand_number), game: row.game,
      smallBlind: Number(row.small_blind), bigBlind: Number(row.big_blind), buttonSeat: row.button_seat, totalPot: Number(row.total_pot),
      boards: row.boards, playedAt: row.played_at.getTime(),
      players: row.players.map((p) => ({ seat: p.seat, userId: p.user.id, startStack: p.startStack, net: p.net, cards: p.cards, shown: p.shown === true })),
      events: row.events, winners: row.winners, deckCommitment: row.deck_commitment,
    };
  }

  /** Lifetime totals for one player. */
  async function stats(userId: Id): Promise<{ hands: number; rakeSaved: number }> {
    const r = await db.query<{ hands: number; saved: string | number }>(
      'SELECT count(*)::int AS hands, COALESCE(sum(rake_saved), 0) AS saved FROM hand_player WHERE user_id = $1', [userId]);
    return { hands: r.rows[0]?.hands ?? 0, rakeSaved: Number(r.rows[0]?.saved ?? 0) };
  }

  return { save, listFor, get, source, stats };
}
