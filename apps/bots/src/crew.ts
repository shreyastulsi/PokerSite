import { EMOTES, type GroupSummary, type Id, type Me, type PlatformConfig, type TableConfig, type TableSummary, type TableView, type WalletView } from '@poker/protocol';
import { chooseAction, type Rng } from './brain';
import { BotClient, Refused, callApi } from './client';
import { Monitor } from './monitor';
import { TABLES, botPhone, type BotSpec, type TableSpec } from './tables';

export interface CrewOptions {
  /** The server, for example http://localhost:8787. */
  url: string;
  /** 'check' also seats the robots that stand in for people, so every table plays with nobody watching. */
  mode: 'play' | 'check';
  /** How long a robot waits before it moves, in milliseconds: shortest and longest. */
  thinkMs: [number, number];
  /** The slower pace used while no person is seated at a table. */
  idleThinkMs: [number, number];
  /** How often each robot looks after its seat: sitting down, rebuying, coming back from sitting out. */
  tickMs: number;
  /** Action clock for tables the robots create. Must be one the server offers. */
  actionSeconds: number;
  /** A sleepy robot lets its clock run out on one turn in this many. */
  sleepyOneIn: number;
  /** A wandering robot gets up on one between-hands look in this many. */
  wanderOneIn: number;
  /** A robot that wins a hand says something on one win in this many. */
  chatOneIn: number;
  rng?: Rng;
  log: (line: string) => void;
}

interface Agent {
  spec: BotSpec;
  table: TableSpec;
  client: BotClient;
  tableId: Id;
  /** A turn is being thought about or sent. */
  busy: boolean;
  /**
   * The decision this robot last dealt with (see `decisionKey`). Table views also arrive for things that are
   * not its move, such as someone sitting down, so "a newer view still shows my turn" does not mean a new decision.
   */
  handled: string | null;
  ritAnswered: Set<Id>;
  chattedHand: Id | null;
  tending: boolean;
  awayUntil: number;
  straddleAsked: boolean;
  /**
   * True from the moment the robot asks to get up until its seat is gone. If a hand started while that request
   * was on its way, the server plays the rest of the hand for the seat, so the robot must not send moves of its own.
   */
  leaving: boolean;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const LINES = ['gg', 'nice hand', 'wow', 'I had it the whole way', 'unlucky', 'ship it'];

/**
 * Identifies one decision. Whenever the turn comes back to the same player, at least one of these has changed:
 * a new hand, a new street, a bigger bet to face, or more of their own chips in the pot.
 */
function decisionKey(view: TableView): string {
  const hand = view.hand;
  if (!hand || !view.me) return '';
  const mine = hand.seats.find((seat) => seat.seat === view.me!.seat);
  return [hand.handId, hand.street, hand.boards.map((board) => board.length).join('+'), hand.currentBet, hand.totalPot, mine?.committed ?? 0].join('|');
}

/** Refusals that only mean the table moved on before the message arrived. */
const HARMLESS_WHEN_SITTING = new Set(['seatTaken', 'conflict', 'tableFull']);

/**
 * The robots as a group: signs them in, makes sure the ready-made tables exist,
 * seats them, and keeps them playing until told to stop.
 */
export class Crew {
  readonly monitor = new Monitor();
  /** Called once if the server goes away. */
  onLost: () => void = () => {};
  /** Play money the robots were given during this run, in cents. */
  granted = 0;
  /** What the robots owned (wallets plus chips at tables) before this run gave them anything. */
  startingMoney = 0;
  private readonly agents: Agent[] = [];
  private readonly botIds = new Set<Id>();
  private readonly rng: Rng;
  private readonly lastChange = new Map<Id, { version: number; at: number }>();
  private readonly stuckReported = new Set<Id>();
  private timer: NodeJS.Timeout | null = null;
  private stopping = false;
  private lost = false;
  private buyIn = 0;
  private grantSize = 0;
  private outOfPlayMoney = false;

  constructor(private readonly options: CrewOptions) {
    this.rng = options.rng ?? Math.random;
  }

  get tableNames(): string[] { return TABLES.map((t) => t.name); }
  get robotCount(): number { return this.agents.length; }

  async start(): Promise<void> {
    const { url, mode, log } = this.options;
    const platform = await callApi<PlatformConfig>(url, 'GET', '/config');
    if (platform.realMoney) throw new Error('Robots only run on a play-money server. This one has real money switched on.');
    const stake = platform.stakes[0];
    if (!stake) throw new Error('The server offers no stakes.');
    this.buyIn = stake.bigBlind * platform.buyIn.defaultBigBlinds;

    // Sign in, pass the location check, and make sure each robot has play money.
    let index = 0;
    for (const table of TABLES) {
      for (const spec of table.bots) {
        index += 1; // counted even when skipped, so a robot keeps the same phone number in both modes
        if (spec.checkOnly && mode !== 'check') continue;
        const client = await BotClient.signIn(url, botPhone(index), spec.name);
        const me = await client.api<Me>('POST', '/me/location', { latitude: 36.78, longitude: -119.42, accuracyMeters: 10, devState: 'CA' });
        if (!me.eligibility.canPlay) throw new Error(`${spec.name} may not play: ${me.eligibility.reason ?? 'the server refused its location'}`);
        const wallet = await client.api<WalletView>('GET', '/wallet');
        this.startingMoney += wallet.balance + wallet.inPlay;
        if (wallet.balance + wallet.inPlay < this.buyIn * 5) {
          const after = await client.api<WalletView>('POST', '/wallet/grant');
          this.grantSize = after.balance - wallet.balance;
          this.granted += this.grantSize;
        }
        await client.connect();
        client.onLost = () => this.connectionLost();
        this.botIds.add(client.id);
        this.agents.push({
          spec, table, client, tableId: '', busy: false, handled: null, ritAnswered: new Set(), chattedHand: null,
          tending: false, awayUntil: 0, straddleAsked: false, leaving: false,
        });
      }
    }

    // Find each ready-made table in the main room, or create it.
    const first = this.agents[0];
    if (!first) throw new Error('No robots are defined.');
    const groups = await first.client.api<{ mine: GroupSummary[] }>('GET', '/groups');
    const mainRoom = groups.mine.find((group) => group.isDefault);
    if (!mainRoom) throw new Error('The server has no main room.');
    const lobby = await first.client.api<TableSummary[]>('GET', '/tables');
    for (const table of TABLES) {
      const seated = this.agents.filter((agent) => agent.table === table);
      const owner = seated[0];
      if (!owner) continue;
      let id = lobby.find((t) => t.config.name === table.name && t.status === 'open')?.id;
      if (!id) {
        const config: TableConfig = {
          ...platform.defaults, ...table.settings, name: table.name, smallBlind: stake.smallBlind, bigBlind: stake.bigBlind,
          minBuyIn: stake.bigBlind * platform.buyIn.minBigBlinds, maxBuyIn: stake.bigBlind * platform.buyIn.maxBigBlinds,
          actionSeconds: this.options.actionSeconds,
        };
        id = (await owner.client.api<TableSummary>('POST', `/groups/${mainRoom.id}/tables`, config)).id;
      }
      for (const agent of seated) {
        agent.tableId = id;
        agent.client.onView = (view) => this.handleView(agent, view);
        await agent.client.send({ type: 'table.subscribe', tableId: id });
      }
      log(`  ${table.name}: ${seated.length} robot${seated.length === 1 ? '' : 's'} (${table.purpose})`);
    }

    this.timer = setInterval(() => { for (const agent of this.agents) void this.tend(agent); this.watchForStalls(); }, this.options.tickMs);
    for (const agent of this.agents) void this.tend(agent);
  }

  /** Everyone gets up. Resolves once no robot has chips left at a table (or after half a minute). */
  async leaveAll(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await Promise.all(this.agents.map((agent) => agent.client.send({ type: 'table.leave', tableId: agent.tableId }).catch(() => undefined)));
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      const wallets = await this.wallets();
      if (wallets.inPlay === 0) return;
      await sleep(200);
    }
  }

  /** The robots' wallets added together. */
  async wallets(): Promise<{ balance: number; inPlay: number }> {
    const all = await Promise.all(this.agents.map((agent) => agent.client.api<WalletView>('GET', '/wallet')));
    return { balance: all.reduce((sum, w) => sum + w.balance, 0), inPlay: all.reduce((sum, w) => sum + w.inPlay, 0) };
  }

  close(): void {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const agent of this.agents) agent.client.close();
  }

  private connectionLost(): void {
    if (this.lost || this.stopping) return;
    this.lost = true;
    this.onLost();
  }

  private personSeated(view: TableView): boolean {
    return view.seats.some((seat) => seat.user !== null && !this.botIds.has(seat.user.id));
  }

  private thinkTime(view: TableView): number {
    const [lo, hi] = this.options.mode === 'play' && !this.personSeated(view) ? this.options.idleThinkMs : this.options.thinkMs;
    return lo + this.rng() * (hi - lo);
  }

  private handleView(agent: Agent, view: TableView): void {
    this.monitor.observe(view, agent.spec.name);
    const seen = this.lastChange.get(view.id);
    if (!seen || seen.version !== view.version) this.lastChange.set(view.id, { version: view.version, at: Date.now() });

    const hand = view.hand;
    const me = view.me;
    if (!me) agent.leaving = false;
    if (!hand || !me) return;
    if (hand.winners) {
      if (agent.chattedHand !== hand.handId && hand.winners.some((winner) => winner.seat === me.seat)) {
        agent.chattedHand = hand.handId;
        if (this.rng() < 1 / this.options.chatOneIn) void this.saySomething(agent);
      }
      return;
    }
    if (agent.leaving || this.stopping) return;
    const prompt = hand.runItTwice;
    if (prompt && prompt.seats.includes(me.seat) && prompt.votes[me.seat] == null && !agent.ritAnswered.has(hand.handId)) {
      agent.ritAnswered.add(hand.handId);
      if (agent.ritAnswered.size > 50) agent.ritAnswered.delete(agent.ritAnswered.values().next().value as Id);
      void this.answerRunItTwice(agent, hand.handId, view);
    }
    if (me.legal && !agent.busy && decisionKey(view) !== agent.handled) void this.takeTurn(agent, hand.handId, view);
  }

  private async takeTurn(agent: Agent, handId: Id, first: TableView): Promise<void> {
    const { client, tableId, spec } = agent;
    const stillMyTurn = (): TableView | null => {
      const view = client.views.get(tableId);
      return view?.hand && view.hand.handId === handId && !view.hand.winners && view.me?.legal ? view : null;
    };
    agent.busy = true;
    try {
      if (spec.sleepy && this.rng() < 1 / this.options.sleepyOneIn) {
        // Do nothing and let the server act when the clock runs out.
        this.monitor.stats.clockRunOuts += 1;
        agent.handled = decisionKey(first);
        return;
      }
      await sleep(this.thinkTime(first));
      const view = stillMyTurn();
      if (!view || !view.me?.legal || agent.leaving || this.stopping) return;
      const legal = view.me.legal;
      const action = chooseAction(legal, spec.style, view.hand!.game, this.rng);
      agent.handled = decisionKey(view);
      try {
        await client.send({ type: 'table.action', tableId, handId, action });
        this.monitor.stats.actions += 1;
      } catch (error) {
        if (error instanceof Refused && error.code === 'closed') return;
        this.monitor.problem(`${view.config.name}, hand #${view.hand!.handNumber}: ${spec.name} was offered ${JSON.stringify(legal)} and sent ${JSON.stringify(action)}, and the server refused: ${(error as Error).message}`);
      }
    } finally {
      agent.busy = false;
      // A new decision may have arrived while this one was being sent.
      const latest = client.views.get(tableId);
      if (latest?.me?.legal && latest.hand && !latest.hand.winners && decisionKey(latest) !== agent.handled) {
        queueMicrotask(() => this.handleView(agent, latest));
      }
    }
  }

  private async answerRunItTwice(agent: Agent, handId: Id, view: TableView): Promise<void> {
    await sleep(this.thinkTime(view) / 2);
    if (agent.leaving || this.stopping) return;
    try {
      // Mostly yes, so that two boards are actually dealt: one "no" from anyone means the board is run once.
      await agent.client.send({ type: 'table.runItTwice', tableId: agent.tableId, handId, accept: this.rng() < 0.8 });
    } catch (error) {
      const now = agent.client.views.get(agent.tableId);
      const promptGone = !now?.hand || now.hand.handId !== handId || now.hand.runItTwice === null;
      if (promptGone || (error instanceof Refused && error.code === 'closed')) return;
      this.monitor.problem(`${view.config.name}: ${agent.spec.name} answered the run-it-twice question and the server refused: ${(error as Error).message}`);
    }
  }

  private async saySomething(agent: Agent): Promise<void> {
    if (agent.leaving || this.stopping) return;
    try {
      if (this.rng() < 0.5) {
        await agent.client.send({ type: 'table.emote', tableId: agent.tableId, emote: EMOTES[Math.floor(this.rng() * EMOTES.length)]! });
      } else {
        await agent.client.send({ type: 'chat.send', channel: `table:${agent.tableId}`, text: LINES[Math.floor(this.rng() * LINES.length)]! });
      }
      this.monitor.stats.chatLines += 1;
    } catch (error) {
      if (error instanceof Refused && (error.code === 'rateLimited' || error.code === 'closed')) return;
      // Table chat is for seated players, and the robot may have got up since it decided to speak.
      if (agent.leaving || this.stopping || !agent.client.views.get(agent.tableId)?.me) return;
      this.monitor.problem(`${agent.table.name}: ${agent.spec.name} could not chat: ${(error as Error).message}`);
    }
  }

  /** Look after one robot's seat. Runs every tick; at most one at a time per robot. */
  private async tend(agent: Agent): Promise<void> {
    if (agent.tending || this.stopping || this.lost) return;
    const view = agent.client.views.get(agent.tableId);
    if (!view || view.status === 'closed') return;
    agent.tending = true;
    const { client, tableId, spec } = agent;
    try {
      const seat = view.seats.find((s) => s.user?.id === client.id);
      const handRunning = view.hand !== null && view.hand.winners === null;
      const inHand = handRunning && seat !== undefined && view.hand!.seats.some((s) => s.seat === seat.seat && s.inHand);

      if (!seat) {
        if (Date.now() < agent.awayUntil) return;
        const empty = view.seats.filter((s) => s.status === 'empty');
        if (empty.length === 0) return;
        if (!(await this.hasMoneyFor(agent)) || this.stopping) return;
        const pick = empty[Math.floor(this.rng() * empty.length)]!;
        try {
          agent.leaving = false;
          await client.send({ type: 'table.sit', tableId, seat: pick.seat, buyIn: this.buyIn });
          agent.straddleAsked = false;
        } catch (error) {
          if (!(error instanceof Refused) || !HARMLESS_WHEN_SITTING.has(error.code)) throw error;
        }
        return;
      }
      // Asked to get up while a hand was starting: the seat goes when that hand ends. Until then, leave it alone.
      if (inHand || agent.leaving) return;

      if (seat.stack === 0) {
        // Out of chips: buy back in and sit back down.
        if (!(await this.hasMoneyFor(agent)) || this.stopping) return;
        await client.send({ type: 'table.topUp', tableId, amount: this.buyIn });
        await client.send({ type: 'table.sitOut', tableId, sitOut: false });
        this.monitor.stats.rebuys += 1;
        return;
      }
      if (seat.status === 'sittingOut') {
        // Sat out by the server after a run-out clock: come back.
        await client.send({ type: 'table.sitOut', tableId, sitOut: false });
        return;
      }
      const wandering = spec.wanders === true && this.rng() < 1 / this.options.wanderOneIn;
      if (seat.stack >= this.buyIn * 3 || wandering) {
        // Take winnings off the table (or just stretch its legs) and come back with a fresh buy-in.
        agent.leaving = true;
        try { await client.send({ type: 'table.leave', tableId }); }
        catch (error) { agent.leaving = false; throw error; }
        this.monitor.stats.cashOuts += 1;
        agent.awayUntil = Date.now() + this.options.tickMs * (wandering ? 6 : 1);
        return;
      }
      if (view.config.straddle && spec.style === 'shover' && !agent.straddleAsked) {
        agent.straddleAsked = true;
        await client.send({ type: 'table.straddle', tableId, straddle: true });
      }
    } catch (error) {
      if (error instanceof Refused && error.code === 'closed') return;
      // At the end of a run everyone is told to get up at once; a request already on its way then finds no seat.
      if (this.stopping) return;
      this.monitor.problem(`${agent.table.name}: ${spec.name} could not look after its seat: ${(error as Error).message}`);
    } finally {
      agent.tending = false;
    }
  }

  /** True when the robot's wallet covers a buy-in, asking for more play money if it does not. */
  private async hasMoneyFor(agent: Agent): Promise<boolean> {
    const wallet = await agent.client.api<WalletView>('GET', '/wallet');
    if (wallet.balance >= this.buyIn) return true;
    try {
      await agent.client.api<WalletView>('POST', '/wallet/grant');
      this.granted += this.grantSize;
      return true;
    } catch (error) {
      if (!this.outOfPlayMoney) {
        this.outOfPlayMoney = true;
        this.options.log(`${agent.spec.name} has used up today's play money (${(error as Error).message}). It will wait.`);
      }
      return false;
    }
  }

  /** In the hands-off check nothing waits on a person, so a table that stops moving is a fault. */
  private watchForStalls(): void {
    if (this.options.mode !== 'check' || this.stopping) return;
    const limit = this.options.actionSeconds * 1000 + 20_000;
    for (const agent of this.agents) {
      const view = agent.client.views.get(agent.tableId);
      const seen = this.lastChange.get(agent.tableId);
      if (!view || !seen || this.stuckReported.has(view.id)) continue;
      const ready = view.seats.filter((seat) => seat.user !== null && seat.status === 'seated' && seat.stack > 0).length;
      if (ready >= 2 && Date.now() - seen.at > limit) {
        this.stuckReported.add(view.id);
        this.monitor.problem(`${view.config.name}: nothing has happened for ${Math.round((Date.now() - seen.at) / 1000)} seconds with ${ready} players ready.`);
      }
    }
  }
}
