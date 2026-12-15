# Server

One Node process: an HTTP API, a WebSocket for live tables and chat, and the admin console page. It runs with `tsx`, straight from TypeScript.

```bash
npm run server
```

## Settings

All settings are environment variables. `.env.example` at the repo root lists them. None is needed for local play-money use.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8787` | Port to listen on |
| `HOST` | `0.0.0.0` | Address to listen on |
| `NODE_ENV` | unset | `production` turns development shortcuts off and requires `PHONE_PEPPER` and `ADMIN_TOKEN` |
| `DATABASE_URL` | unset | Postgres connection string. Unset means the embedded database |
| `PGLITE_DATA_DIR` | `apps/server/data/pglite` | Where the embedded database keeps its files |
| `PHONE_PEPPER` | development value | Secret mixed into stored phone-number hashes |
| `ADMIN_TOKEN` | `dev-admin-token` | Token for the admin console and `/admin/api/*` |
| `DEV_SIGN_IN_CODES` | `200` | Sign-in codes one phone number or network address may request in ten minutes, in development only, so the test robots can all sign in from one machine. Production is always 5 and ignores this |
| `TRUST_PROXY` | `false` | Set `true` only behind a proxy that sets `x-forwarded-for` |
| `REAL_MONEY_ENABLED` | `false` | Adds the USD wallet. See below |
| `ALLOW_MOCK_PROCESSOR` | `false` | Lets real-money mode start with the mock processor, outside production only |
| `APP_NAME` | `Polar Poker` | Name shown in the client |
| `PLAY_MONEY_GRANT_CENTS` | `100000` | Size of one play-money top-up; five allowed per 24 hours |
| `MAX_TABLES_PER_PLAYER` | `3` | Tables a player may sit at together |
| `BETWEEN_HANDS_MS` | `4000` | Pause between hands |
| `RUN_IT_TWICE_MS` | `10000` | Time to answer the run-it-twice prompt |
| `RUN_OUT_REVEAL_MS` | `1000` | All-in boards: how long the face-up hands are shown before the first new street. Clients read this from `/config` |
| `RUN_OUT_STREET_MS` | `1100` | All-in boards: how long each new street is shown. The next hand is held back by the reveal time plus this for every street run out |
| `DISCONNECT_GRACE_MS` | `60000` | Time a dropped player keeps their turn rights before sitting out |
| `SIT_OUT_MAX_MS` | `600000` | Time a player may sit out before the seat is given up |
| `REBUY_PAUSE_MS` | `60000` | Time a busted player has to rebuy |
| `LOCATION_MAX_AGE_MS` | `43200000` | How long a location check stays good |
| `SEED_DISABLED_STATES` | `WA` | States switched off when the database is first seeded. A test default, not a legal finding |

## The real-money switch

`REAL_MONEY_ENABLED=true` does three things: adds a USD wallet beside play money, refuses declared locations, and requires a passed identity check, an allowed state and no active self-exclusion for every deposit, withdrawal and sit-down.

The server refuses to start in that mode unless `ALLOW_MOCK_PROCESSOR=true` and `NODE_ENV` is not `production`, because the only payment processor in this repo is a mock. To go live, write real adapters for the interfaces in `src/adapters.ts` and `src/wallet/adapters.ts`, then change `src/start.ts` to use them.

## Layout

| Path | What it holds |
|---|---|
| `src/main.ts` | The `npm run server` command: reads the settings, opens the database, calls `startServer` |
| `src/start.ts` | `startServer`: the real-money gate, migrations, wallet, app, shutdown. Also used by the robot check to run a private server |
| `src/app.ts` | Wires the parts together; also used by the tests |
| `src/http.ts` | The HTTP routes |
| `src/gateway.ts` | The WebSocket: sign-in, table and chat messages, pushes |
| `src/tables/manager.ts` | Live tables: seats, clocks, dealing, timeouts, settlement, sit-out and disconnect rules |
| `src/wallet/` | The ledger: double-entry postings in whole cents, seat escrow, deposits, withdrawals, limits, self-exclusion, holds, audit log, reconciliation |
| `src/wallet-port.ts` | Adapts the ledger to what the rest of the server calls, and turns ledger errors into messages for players |
| `src/app/` | Accounts and eligibility, groups, friends and chat, hand history; stories (`stories.ts`), the frozen copy of a posted hand (`snapshot.ts`, `snapshots.ts`), blocks and the wording filter (`safety.ts`), reports (`reports.ts`), profiles (`profiles.ts`) |
| `src/adapters.ts` | Interfaces and stand-ins for text messages, identity and location |
| `src/admin-page.ts` | The admin console page |
| `src/db/` | Database access for the embedded database and Postgres, and the migration runner |
| `migrations/` | SQL, applied in file-name order at start-up. Never edit one that has been applied; add a new file |

## How money moves at a table

1. Sitting down moves the buy-in from the player's wallet to an escrow account for that seat session.
2. During a hand nothing is posted. The engine tracks chips in memory.
3. When a hand ends, one balanced posting moves each player's win or loss between the seat escrows. The total is always zero: there is no rake account.
4. Leaving moves what is left in the seat's escrow back to the wallet.
5. If the server stops, it returns every seat's escrow to its wallet on the way down, and again at the next start for anything left over. A hand in progress at that moment is voided and nobody's chips from it move.

The ledger's own guarantees, account model and API are in `src/wallet/README.md`.

`/admin/api/reconcile` checks that every posting balances, that no account is negative, and that the ledger's escrow matches the chips the live tables think they hold.

## Tests

```bash
npm test -w @poker/server
```

- `test/wallet`, `test/db`: the ledger and database on their own.
- `test/app/table.test.ts`: full hands over the real WebSocket, run once against the real ledger and once against an in-memory wallet.
- `test/app/api.test.ts`: sign-up, groups, friends, chat, history, the admin console including closing tables and groups.
- `test/app/social.test.ts`: which table a friend is at (and that a private game is not shown to outsiders), people search, suggestions, and the set-up route that makes two accounts friends.
- `test/app/cashier.test.ts`: the real-money sandbox: eligibility, deposits, limits, exclusion, withdrawals.
- `test/app/snapshot.test.ts`, `test/app/posted-hands.test.ts`: a posted or shared hand never carries a card that was not shown at the table, the deck, or (for a reader outside the hand and its group) names and dollar amounts. The first runs the builder over a thousand made-up hands with leaks planted in them; the second plays real hands through the server and reads every response.
- `test/app/story-audience.test.ts`: who may see a story (friend, close friend, group member, stranger, blocked, unfriended, removed, suspended, hidden, removed, expired) on every route that returns one, and over the socket.
- `test/app/story-kinds.test.ts`: each kind of story, views, reactions, votes, replies, the tray and its paging, pinning, limits and the community rules.
- `test/app/social-safety.test.ts`: close friends, profiles, unread counts, blocks, reports and what an administrator does with them, the wording filter, the admin page's Reports tab.
- `test/app/social-migration.test.ts`: migration 104 on a database that already has stories and shared links.
