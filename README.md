# Homegame (working title)

A mobile-first, no-rake social poker app: private cash tables for friends and groups, with a wallet, hand history and an admin console. The plans and research are in `planning-docs/`. This README covers the code.

**State of the build.** Everything runs on play money by default. Real money is off and stays off until the legal work in `planning-docs/non-technical/legal/` is done and real payment, identity and location vendors replace the stand-ins. The name, the TypeScript stack and the default numbers in this README are provisional; no founder decision has been recorded for them yet.

## Run it

Needs Node 22 or newer.

```bash
npm install
```

Start the server (port 8787, embedded database in `apps/server/data/`, play money):

```bash
npm run server
```

Start the client in a browser:

```bash
npm run web
```

To run on a phone with Expo Go, point the client at your computer's address on the local network:

```bash
EXPO_PUBLIC_API_URL=http://192.168.1.20:8787 npm run mobile
```

In development the sign-in code is shown on screen (no text message is sent), location is declared by picking a state, and the Wallet tab has an "Add play money" button.

The admin console is at `http://localhost:8787/admin`. The development token is `dev-admin-token`.

## Check it

```bash
npm test
```

```bash
npm run typecheck
```

## What is where

| Folder | What it holds |
|---|---|
| `packages/engine` | The rules of a hand as pure functions: No-Limit Hold'em and Pot-Limit Omaha, blinds, antes, straddle, bomb pots, side pots, run it twice, showdown, and the per-player view that hides other players' cards. No network, no database, no clock. See its README for the rule choices. |
| `packages/protocol` | The message and data shapes shared by server and client. |
| `apps/server` | Accounts, groups, friends, chat, tables, the wallet ledger, hand history and the admin console. See `apps/server/README.md`. |
| `apps/mobile` | The Expo (React Native) client. Screens are in `src/app`, the table in `src/components/table`, every colour in `src/theme.ts`. |

## What the app does today

- Sign up with a phone number and a code; pick a name and avatar colour.
- Location check before play, with states an admin can switch on and off.
- Wallet: balance, money on tables, transaction list, play-money top-up. With real money switched on in a sandbox: deposit and withdrawal with a fee quote, deposit limits, self-exclusion.
- Private tables: Hold'em or Omaha, six stake levels, 2, 6 or 9 seats, optional straddle, bomb pots and run it twice. Invite by link or code.
- At the table: action clock and time bank, sit out, top up, leave, table chat, emotes, hand strength label, the last hand's result.
- No rake. The profile shows an estimate of what a 5% rake capped at $3 would have cost.
- Hand history with a replay and a share link; each hand records a commitment to the shuffled deck before the deal and reveals it afterwards so the shuffle can be checked.
- Groups with owner and admin roles, group tables and group chat with replies and @-mentions; friends and direct messages. Every new player starts in one open main room.
- Admin console: state switches, user search with suspend and hold funds, withdrawals in review, live tables with close, groups with close and reopen, ledger reconciliation, audit log.

## What is not real yet

| Piece | Today | Before launch |
|---|---|---|
| Text-message codes | Code shown on screen | A messaging vendor |
| Identity check | A stand-in that approves any name not containing "fail" or "review" | An identity vendor |
| Location | Declared state (play money) or the nearest state centre to the reported coordinates (sandbox) | A location vendor with border precision and spoofing detection |
| Payments | A mock processor, sandbox only | A processor that accepts this business, plus Apple Pay |
| iPhone build | Not built or tested on a device; the client has only been run in a browser | Build with Expo, test on devices, App Store review |

## Rules for changing this code

See `CLAUDE.md`. Anything touching money, shuffling, hole-card visibility, login, identity or location needs tests and the other founder's review before it merges. That covers most of `packages/engine` and `apps/server`.
