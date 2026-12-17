import { useEffect } from 'react';
import type { TableView } from '@poker/protocol';
import { hasCurrentView, subscribeTable } from './socket';
import { useStore } from './store';

/**
 * Follows a table while `on` is true and gives back what this viewer may see of it: the same view
 * the table screen is drawn from. Nothing is asked of the server while `on` is false, and null
 * comes back until the first view arrives or when the table may not be watched (a group the
 * viewer has not joined).
 */
export function useLiveTable(tableId: string, on: boolean): TableView | null {
  useEffect(() => (on ? subscribeTable(tableId) : undefined), [tableId, on]);
  return useStore((s) => (on && s.connected && hasCurrentView(tableId) ? s.tables[tableId] ?? null : null));
}
