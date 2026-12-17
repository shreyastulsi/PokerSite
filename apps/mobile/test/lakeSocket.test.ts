import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connect, disconnect, hasCurrentView, subscribeTable } from '../src/lib/socket';
import { getState, setState } from '../src/lib/store';

vi.mock('../src/lib/config', () => ({ WS_URL: 'ws://localhost' }));

let current: TestSocket;
class TestSocket {
  static readonly OPEN = 1;
  readyState = 1;
  commands: string[] = [];
  onopen = () => {};
  onclose = () => {};
  onmessage = (_msg: { data: string }) => {};
  constructor() { current = this; }
  send(raw: string) {
    const { type, id } = JSON.parse(raw);
    this.commands.push(type);
    this.receive({ type: 'ack', ok: true, id });
  }
  receive(event: object) { this.onmessage({ data: JSON.stringify(event) }); }
  view(version: number) { this.receive({ type: 'table.view', table: { id: 't', version, status: 'open' } }); }
  close() { this.onclose(); }
}

describe('lake subscriptions', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('WebSocket', TestSocket);
    setState({ token: 'test', tables: {} });
    connect();
    current.onopen();
  });
  afterEach(() => {
    disconnect();
    setState({ token: null, tables: {}, notice: null });
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('shares a single stream between the dock and felt, then requires a fresh preview on reopening', () => {
    const dock = subscribeTable('t');
    const preview = subscribeTable('t');
    expect(current.commands).toEqual(['table.subscribe']);
    current.view(2);
    current.view(1);
    expect(getState().tables.t.version).toBe(2);
    dock();
    dock();
    expect(hasCurrentView('t')).toBe(true);
    preview();
    expect(current.commands).toEqual(['table.subscribe', 'table.unsubscribe']);
    subscribeTable('t');
    expect(hasCurrentView('t')).toBe(false);
    current.view(3);
    expect(hasCurrentView('t')).toBe(true);
    current.receive({ type: 'table.closed', tableId: 't', reason: 'ended' });
    expect(hasCurrentView('t')).toBe(false);
  });

  it('clears stale previews on disconnect and ignores messages on the previous connection', () => {
    subscribeTable('t');
    current.view(1);
    const old = current;
    old.close();
    expect(hasCurrentView('t')).toBe(false);
    vi.advanceTimersByTime(800);
    current.onopen();
    expect(current.commands).toEqual(['table.subscribe']);
    old.view(10);
    expect(hasCurrentView('t')).toBe(false);
    current.view(2);
    expect(hasCurrentView('t')).toBe(true);
    expect(getState().tables.t.version).toBe(2);
  });
});
