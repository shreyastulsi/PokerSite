import { EMOTES, THROWS, type AdminUserRow, type GroupDetail, type GroupSummary, type HandHistorySummary, type Id, type Me, type PlatformConfig, type TableConfig, type TableSummary, type TableView, type WalletView } from '@poker/protocol';
import { chooseAction, type Rng } from './brain';
import { BotClient, Refused, callApi } from './client';
import { Monitor } from './monitor';
import { humanThinkMs, runItTwiceMs } from './pace';
import { BUSY_FLOOR_GAMES, EXTRA_FLOOR_GAMES, FLOOR_TABLES, RANGE_FLOOR_GAMES, GROUPS, LOUNGERS, TABLES, botDisplayName, botPhone, botUsername, isBotUsername, type BotSpec, type TableSpec } from './tables';

export interface CrewOptions {
  /** The server, for example http://localhost:8787. */
  url: string;
  floorOnly?: boolean;
  subset?: 'ranges' | 'extra' | 'busy';
  /** 'check' also seats the robots that stand in for people, so every table plays with nobody watching. */
  mode: 'play' | 'check';
  /**
   * 'human': each move takes as long as it would take a person (see pace.ts), and the two ranges below are not used.
   * 'fixed': every move takes a time between the two ends of thinkMs, for tests and quick looks.
   */
  pace: 'human' | 'fixed';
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
  /**
   * The server's admin token. With it (play mode only), the friendly robots are made friends of every person
   * who signs up, so a new account opens to a friends list with people at tables. Left out: nobody is befriended.
   */
  adminToken?: string;
  /** Roughly how often a robot says something in a group's chat, in milliseconds (play mode only). Left out: never. */
  groupChatEveryMs?: number;
  /**
   * Roughly how often one of the friendly robots posts to its story, in milliseconds (play mode only): a hand it
   * just played, an invitation to its table, a line, where it is sitting. The first few go up quickly so the app does not open empty.
   * Left out: never.
   */
  storyEveryMs?: number;
  rng?: Rng;
  log: (line: string) => void;
}

interface Agent {
  spec: BotSpec;
  table: TableSpec;
  client: BotClient;
  tableId: Id;
  /** What this robot sits down with: more big blinds at the small tables, fewer at the big ones. */
  buyIn: number;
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
const GROUP_LINES = [
  'Seat open at my table if anyone wants in.', 'Anyone up for Omaha?', 'Good game tonight.', 'Who is starting the next table?',
  'Running it twice again, apparently.', 'Back in five.', 'That river card. Unreal.', 'Room for one more here.',
];

/** What a robot writes over a hand it posts, by how the hand went for it. */
const WIN_CAPTIONS = ['Had to call.', 'Never in doubt.', 'Read it all the way.', 'One time!', 'Slow-played it and it worked.', ''];
const LOSS_CAPTIONS = ['How do you fold this?', 'Pain.', 'Was I supposed to get away from this?', 'Cooler.', ''];
const INVITE_CAPTIONS = ['Two seats open. Come sit.', 'Need one more for a good game.', 'Pull up a chair.', 'Easy game tonight, promise.', 'Who is in?', ''];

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
  private readonly granting = new Set<Id>();
  private readonly nextGrant = new Map<Id, number>();
  /** Robots that never sit: signed in so that friends lists show people online and offline. */
  private readonly loungers: BotClient[] = [];
  private readonly groupIds = new Map<string, Id>();
  private readonly friendIds: Id[] = [];
  private readonly befriended = new Set<Id>();
  private befriending = false;
  private friendsOff = false;
  private ticks = 0;
  private nextGroupChat = 0;
  private nextStory = 0;
  private storiesPosted = 0;
  private storiesOff = false;
  private readonly rulesAccepted = new Set<Id>();
  private readonly postedHands = new Set<Id>();

  constructor(private readonly options: CrewOptions) {
    this.rng = options.rng ?? Math.random;
  }

  private get lineup() {
    if (!this.options.floorOnly) return TABLES;
    if (this.options.subset === 'extra') return EXTRA_FLOOR_GAMES;
    if (this.options.subset === 'busy') return BUSY_FLOOR_GAMES;
    return this.options.subset === 'ranges' ? RANGE_FLOOR_GAMES : FLOOR_TABLES;
  }
  get tableNames(): string[] { return this.lineup.map((t) => t.name); }
  get robotCount(): number { return new Set(this.agents.map((agent) => agent.client)).size; }

  async start(): Promise<void> {
    const { url, mode, log } = this.options;
    const platform = await callApi<PlatformConfig>(url, 'GET', '/config');
    if (platform.realMoney) throw new Error('Robots only run on a play-money server. This one has real money switched on.');
    if (platform.stakes.length === 0) throw new Error('The server offers no stakes.');
    const stakeOf = (table: TableSpec) => platform.stakes[Math.min(table.stake ?? 0, platform.stakes.length - 1)]!;
    const limits = (table: TableSpec) => table.buyInBB ?? [platform.buyIn.minBigBlinds, platform.buyIn.maxBigBlinds] as const;
    // A full 100 big blinds at the small tables; at the big ones a short buy-in, so play money lasts.
    const buyInOf = (table: TableSpec): number => {
      const stake = stakeOf(table);
      const [min, max] = limits(table);
      const preferred = stake.bigBlind >= 100 ? 50 : platform.buyIn.defaultBigBlinds;
      return stake.bigBlind * Math.min(max, Math.max(min, preferred));
    };
    const introduce = async (client: BotClient, name: string, index: number): Promise<void> => {
      const displayName = botDisplayName(name);
      if (client.me.user.displayName !== displayName) await client.api('POST', '/me/profile', { displayName, avatar: index % 8 });
    };

    // Sign in, pass the location check, and make sure each robot has play money.
    let index = 0;
    for (const table of this.lineup) {
      for (const spec of table.bots) {
        // Counted even when skipped, so a robot keeps the same phone number in both modes. A robot with a number of its own is not counted.
        if (spec.phone === undefined) index += 1;
        const phone = spec.phone ?? index;
        if (spec.checkOnly && mode !== 'check') continue;
        // The floor crew uses its own fictional 555 block so it can run
        // alongside the regular crew and local player accounts.
        const number = this.options.floorOnly ? '303' + botPhone(phone).slice(3) : botPhone(phone);
        const client = await BotClient.signIn(url, number, botUsername(spec.name));
        if (this.options.floorOnly && client.name !== botUsername(spec.name)) {
          throw new Error('A floor demo number already belongs to another account.');
        }
        await introduce(client, spec.name, phone);
        const me = await client.api<Me>('POST', '/me/location', { latitude: 36.78, longitude: -119.42, accuracyMeters: 10, devState: 'CA' });
        if (!me.eligibility.canPlay) throw new Error(`${spec.name} may not play: ${me.eligibility.reason ?? 'the server refused its location'}`);
        const buyIn = buyInOf(table);
        const wallet = await client.api<WalletView>('GET', '/wallet');
        this.startingMoney += wallet.balance + wallet.inPlay;
        // Keep the ledger check strict. In play mode fund a seat only when
        // it needs chips, so one capped wallet cannot abort the entire lobby.
        if (mode === 'check' && wallet.balance + wallet.inPlay < buyIn * 5) {
          const after = await client.api<WalletView>('POST', '/wallet/grant');
          this.granted += after.balance - wallet.balance;
        }
        await client.connect();
        client.onLost = () => this.connectionLost();
        this.botIds.add(client.id);
        if (spec.friend) this.friendIds.push(client.id);
        this.agents.push({
          spec, table, client, tableId: '', buyIn, busy: false, handled: null, ritAnswered: new Set(), chattedHand: null,
          tending: false, awayUntil: 0, straddleAsked: false, leaving: false,
        });
      }
    }
    // Robots who play a second table. They share the one sign-in, so the server sees one player at two tables.
    if (mode === 'play' && !this.options.floorOnly) {
      for (const table of this.lineup) {
        for (const name of table.guests ?? []) {
          const home = this.agents.find((agent) => agent.spec.name === name);
          if (!home) throw new Error(`${table.name} has a guest that is not a robot at another table: ${name}`);
          this.agents.push({
            spec: home.spec, table, client: home.client, tableId: '', buyIn: buyInOf(table), busy: false, handled: null, ritAnswered: new Set(),
            chattedHand: null, tending: false, awayUntil: 0, straddleAsked: false, leaving: false,
          });
        }
      }
    }
    // The robots that never sit. Only where people are expected: the hands-off check has no use for them.
    if (mode === 'play' && !this.options.floorOnly) {
      for (const lounger of LOUNGERS) {
        index += 1;
        const client = await BotClient.signIn(url, botPhone(index), botUsername(lounger.name));
        await introduce(client, lounger.name, index);
        if (lounger.online) { await client.connect(); client.onLost = () => this.connectionLost(); }
        this.botIds.add(client.id);
        this.friendIds.push(client.id);
        this.loungers.push(client);
      }
    }

    const first = this.agents[0];
    if (!first) throw new Error('No robots are defined.');
    const mainRoom = (await first.client.api<{ mine: GroupSummary[] }>('GET', '/groups')).mine.find((group) => group.isDefault);
    if (!mainRoom) throw new Error('The server has no main room.');

    // Find each of the robots' public groups, or create it, and have the robots who play there join.
    for (const group of GROUPS) {
      const members = this.agents.filter((agent) => agent.table.group === group.name);
      const owner = members[0];
      if (!owner) continue;
      const known = await owner.client.api<{ mine: GroupSummary[]; discover: GroupSummary[] }>('GET', '/groups');
      let id = [...known.mine, ...known.discover].find((g) => g.name === group.name)?.id;
      if (!id) {
        id = (await owner.client.api<GroupDetail>('POST', '/groups', { name: group.name, description: group.description, rules: 'Be kind. Sit down any time.', privacy: 'public' })).id;
      }
      this.groupIds.set(group.name, id);
      for (const agent of members) await agent.client.api('POST', `/groups/${id}/join`, {});
    }

    // Find each ready-made table in its group, or create it.
    for (const table of this.lineup) {
      const seated = this.agents.filter((agent) => agent.table === table);
      const owner = seated[0];
      if (!owner) continue;
      const groupId = table.group ? this.groupIds.get(table.group) : mainRoom.id;
      if (!groupId) throw new Error(`${table.name} belongs to a group that is not defined: ${table.group}`);
      const lobby = await owner.client.api<TableSummary[]>('GET', '/tables');
      let id = lobby.find((t) => t.config.name === table.name && t.groupId === groupId && t.status === 'open')?.id;
      if (!id) {
        const stake = stakeOf(table);
        const [min, max] = limits(table);
        const config: TableConfig = {
          ...platform.defaults, ...table.settings, name: table.name, smallBlind: stake.smallBlind, bigBlind: stake.bigBlind,
          minBuyIn: stake.bigBlind * min, maxBuyIn: stake.bigBlind * max,
          actionSeconds: this.options.actionSeconds,
        };
        id = (await owner.client.api<TableSummary>('POST', `/groups/${groupId}/tables`, config)).id;
      }
      for (const agent of seated) {
        agent.tableId = id;
        // A robot at two tables gets both tables' views on the one connection: each goes to the seat it is for.
        const client = agent.client;
        client.onView = (view) => { for (const other of this.agents) if (other.client === client && other.tableId === view.id) this.handleView(other, view); };
        await agent.client.send({ type: 'table.subscribe', tableId: id });
      }
      log(`  ${table.name}${table.group ? ` (${table.group})` : ''}: ${seated.length} robot${seated.length === 1 ? '' : 's'} (${table.purpose})`);
    }

    this.nextGroupChat = Date.now() + (this.options.groupChatEveryMs ?? 0);
    // The first story waits until a few hands have been played, so there is a hand to post.
    this.nextStory = Date.now() + 25_000;
    this.timer = setInterval(() => {
      for (const agent of this.agents) void this.tend(agent);
      this.watchForStalls();
      this.ticks += 1;
      if (this.options.mode === 'play' && !this.options.floorOnly) {
        if (this.ticks % 5 === 0) void this.befriendPeople();
        void this.chatInAGroup();
        void this.postAStory();
      }
    }, this.options.tickMs);
    for (const agent of this.agents) void this.tend(agent);
    if (this.options.mode === 'play' && !this.options.floorOnly) void this.befriendPeople();
  }

  /**
   * Makes the friendly robots friends of every person on the server, so a new account has friends to watch.
   * Uses the server's set-up route, which exists only on play-money servers and needs the admin token.
   */
  private async befriendPeople(): Promise<void> {
    const token = this.options.adminToken;
    if (!token || this.befriending || this.friendsOff || this.stopping || this.lost) return;
    this.befriending = true;
    try {
      const admin = { 'x-admin-token': token };
      const users = await callApi<AdminUserRow[]>(this.options.url, 'GET', '/admin/api/users?q=', undefined, admin);
      for (const row of users) {
        const person = row.user;
        if (this.botIds.has(person.id) || isBotUsername(person.username) || this.befriended.has(person.id)) continue;
        for (const friendId of this.friendIds) {
          await callApi(this.options.url, 'POST', '/admin/api/dev/friendships', { userId: person.id, friendId }, admin);
        }
        this.befriended.add(person.id);
        this.options.log(`  ${person.username} now has ${this.friendIds.length} robot friends.`);
      }
    } catch (error) {
      if (this.stopping || this.lost) return;
      this.friendsOff = true;
      this.options.log(`The robots could not add themselves as friends (${(error as Error).message}). Set ADMIN_TOKEN to the server's admin token to turn this on.`);
    } finally {
      this.befriending = false;
    }
  }

  /** Now and then one robot says something in a group it plays in, so group chats are not empty. */
  private async chatInAGroup(): Promise<void> {
    const every = this.options.groupChatEveryMs;
    if (!every || this.stopping || this.lost || Date.now() < this.nextGroupChat) return;
    this.nextGroupChat = Date.now() + every * (0.5 + this.rng());
    const agent = this.agents[Math.floor(this.rng() * this.agents.length)];
    if (!agent) return;
    const groupId = agent.table.group ? this.groupIds.get(agent.table.group) : null;
    if (!groupId) return;
    try {
      await agent.client.send({ type: 'chat.send', channel: `group:${groupId}`, text: GROUP_LINES[Math.floor(this.rng() * GROUP_LINES.length)]! });
    } catch { /* chat is decoration: a refused line is not a fault in the game */ }
  }

  /**
   * Now and then a friendly robot at a table posts to its story, the way a person would: mostly a hand it just played,
   * sometimes an invitation to its table. Only the robots that are people's friends post, because a story is only shown to friends.
   */
  private async postAStory(): Promise<void> {
    const every = this.options.storyEveryMs;
    if (!every || this.storiesOff || this.stopping || this.lost || Date.now() < this.nextStory) return;
    // The first few follow each other closely; after that, at the pace asked for.
    this.nextStory = Date.now() + (this.storiesPosted < 6 ? 4_000 : every * (0.5 + this.rng()));
    const pick = <T>(list: readonly T[]): T => list[Math.floor(this.rng() * list.length)]!;
    const seated = this.agents.filter((agent) => agent.spec.friend && agent.tableId);
    const agent = seated.length > 0 ? pick(seated) : null;
    if (!agent) return;
    const client = agent.client;
    try {
      if (!this.rulesAccepted.has(client.id)) { await client.api('POST', '/me/social-rules', {}); this.rulesAccepted.add(client.id); }
      const roll = this.rng();
      // The second post of a run is an invitation, so both kinds are there to look at early on.
      const kind = this.storiesPosted === 1 ? 'invite' : roll < 0.7 ? 'hand' : 'invite';
      if (kind === 'hand') {
        const hands = await client.api<HandHistorySummary[]>('GET', '/hands');
        // The most interesting of its last few hands that it has not posted yet: the one that moved the most chips.
        const fresh = hands.slice(0, 12).filter((hand) => !this.postedHands.has(hand.handId) && hand.boards[0] && hand.boards[0].length >= 3);
        const best = fresh.sort((a, b) => Math.abs(b.myNet) - Math.abs(a.myNet))[0];
        if (!best) return;
        this.postedHands.add(best.handId);
        await client.api('POST', '/stories', { kind: 'hand', handId: best.handId, caption: pick(best.myNet >= 0 ? WIN_CAPTIONS : LOSS_CAPTIONS) || undefined });
      } else {
        await client.api('POST', '/stories', { kind: 'invite', tableId: agent.tableId, caption: pick(INVITE_CAPTIONS) || undefined });
      }
      this.storiesPosted += 1;
    } catch (error) {
      if (this.stopping || this.lost) return;
      // A story is decoration. One the server turns down (nothing to recap yet, not seated) is not a fault in the game;
      // a server with no stories at all is worth saying once.
      if (error instanceof Refused && error.message === 'HTTP 404' && !this.storiesOff) {
        this.storiesOff = true;
        this.options.log('The robots could not post stories: this server has no stories.');
      }
    }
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
    const clients = [...new Set(this.agents.map((agent) => agent.client))];
    const all = await Promise.all(clients.map((client) => client.api<WalletView>('GET', '/wallet')));
    return { balance: all.reduce((sum, w) => sum + w.balance, 0), inPlay: all.reduce((sum, w) => sum + w.inPlay, 0) };
  }

  close(): void {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const agent of this.agents) agent.client.close();
    for (const lounger of this.loungers) lounger.close();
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
      // At a human pace the move is settled first, because how long it takes depends on what it is.
      const planned = this.options.pace === 'human' && first.me?.legal
        ? chooseAction(first.me.legal, spec.style, first.hand!.game, this.rng) : null;
      await sleep(planned
        ? humanThinkMs({ action: planned, legal: first.me!.legal!, street: first.hand!.street, bigBlind: first.config.bigBlind, clockMs: first.config.actionSeconds * 1000 }, this.rng)
        : this.thinkTime(first));
      const view = stillMyTurn();
      if (!view || !view.me?.legal || agent.leaving || this.stopping) return;
      const legal = view.me.legal;
      // The offer cannot change while it is this seat's turn; if it somehow has, pick again from the new one.
      const action = planned && decisionKey(view) === decisionKey(first) ? planned : chooseAction(legal, spec.style, view.hand!.game, this.rng);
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
    await sleep(this.options.pace === 'human' ? runItTwiceMs(this.rng) : this.thinkTime(view) / 2);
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
      const roll = this.rng();
      const view = agent.client.views.get(agent.tableId);
      const others = (view?.seats ?? []).filter((seat) => seat.user && seat.seat !== view?.me?.seat).map((seat) => seat.seat);
      if (roll < 0.35) {
        await agent.client.send({ type: 'table.emote', tableId: agent.tableId, emote: EMOTES[Math.floor(this.rng() * EMOTES.length)]! });
      } else if (roll < 0.55 && others.length > 0) {
        // Something sent across the table: a snowball, a fish, a high five.
        await agent.client.send({
          type: 'table.emote', tableId: agent.tableId,
          emote: THROWS[Math.floor(this.rng() * THROWS.length)]!, target: others[Math.floor(this.rng() * others.length)]!,
        });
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
        const buyIn = await this.seatBuyIn(agent, view.config.minBuyIn);
        if (!buyIn || this.stopping) return;
        const pick = empty[Math.floor(this.rng() * empty.length)]!;
        try {
          agent.leaving = false;
          await client.send({ type: 'table.sit', tableId, seat: pick.seat, buyIn });
          agent.straddleAsked = false;
        } catch (error) {
          if (!(error instanceof Refused) || !HARMLESS_WHEN_SITTING.has(error.code)) throw error;
        }
        return;
      }
      // Asked to get up while a hand was starting: the seat goes when that hand ends. Until then, leave it alone.
      if (inHand || agent.leaving) return;

      if (seat.stack === 0) {
        // Free the seat while this robot waits for its next daily grant.
        if (Date.now() < agent.awayUntil) return;
        const buyIn = await this.seatBuyIn(agent, view.config.minBuyIn);
        if (this.stopping || buyIn === null) return;
        if (!buyIn) {
          await client.send({ type: 'table.leave', tableId });
          return;
        }
        await client.send({ type: 'table.topUp', tableId, amount: buyIn });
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
      if (seat.stack >= agent.buyIn * 3 || wandering) {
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

  /** A guest and its home seat share the same wallet and grant cooldown. */
  private async seatBuyIn(agent: Agent, minimum: number): Promise<number | null> {
    const { client, buyIn } = agent;
    const wallet = await client.api<WalletView>('GET', '/wallet');
    if (wallet.balance >= buyIn) return buyIn;
    let balance = wallet.balance;
    if (Date.now() >= (this.nextGrant.get(client.id) ?? 0)) {
      // The other seat can retry next tick with the updated wallet.
      if (this.granting.has(client.id)) return null;
      this.granting.add(client.id);
      try {
        const after = await client.api<WalletView>('POST', '/wallet/grant');
        this.granted += after.balance - balance;
        balance = after.balance;
      } catch (error) {
        if (this.options.mode !== 'play' || !(error instanceof Refused) || error.code !== 'limitExceeded') throw error;
        this.nextGrant.set(client.id, Date.now() + 60 * 60_000);
        this.options.log(`${agent.spec.name} hit the daily play-money cap. Using remaining chips where possible.`);
      } finally {
        this.granting.delete(client.id);
      }
    }
    if (balance >= minimum) return Math.min(balance, buyIn);
    // A second seat can still cash out, so recheck the wallet before the grant cooldown ends.
    agent.awayUntil = Date.now() + 60_000;
    return 0;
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
