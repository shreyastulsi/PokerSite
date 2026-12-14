import type { ClientCommand, GameType, Id, ServerEvent, TableConfig, TableSummary } from '@poker/protocol';
import type { TableStacks } from '../ports';

/** A connected client, as the table code sees it. */
export interface Subscriber {
  readonly userId: Id;
  send(event: ServerEvent): void;
}

type TableCommand = Extract<ClientCommand, { type: `table.${string}` }>;

/** Everything the rest of the server may ask of the live tables. */
export interface TableManager {
  create(userId: Id, groupId: Id, config: TableConfig): Promise<TableSummary>;
  /** Open tables in the given groups, optionally for one game. */
  listOpen(groupIds: Id[], game: GameType | null): TableSummary[];
  /** Tables where the user holds a seat. */
  listForUser(userId: Id): TableSummary[];
  tablesInGroup(groupId: Id): TableSummary[];
  listAll(): TableSummary[];
  groupOf(tableId: Id): Id | null;
  /** The lobby summary of one table, or null when there is no such table. */
  summaryOf(tableId: Id): TableSummary | null;
  /** Every open table the player has a seat at. */
  playingTables(userId: Id): Id[];
  subscribe(sub: Subscriber, tableId: Id): Promise<void>;
  unsubscribe(sub: Subscriber, tableId: Id): void;
  dropSubscriber(sub: Subscriber): void;
  command(userId: Id, command: TableCommand): Promise<void>;
  /** Called when a user's last connection closes, and when one opens again. */
  setConnected(userId: Id, connected: boolean): void;
  /** Remove a user from every seat and return their chips (suspension, state switched off, exclusion). */
  removeUser(userId: Id, reason: string): Promise<void>;
  /** Re-check every seated player's eligibility, for example after a state is switched off. */
  recheckEligibility(reason: string): Promise<void>;
  close(tableId: Id, reason: string): Promise<void>;
  /** Chips on each open table, for reconciliation against the ledger. */
  totals(): TableStacks[];
  /** Cash every seat out and stop all timers. */
  shutdown(reason: string): Promise<void>;
}
