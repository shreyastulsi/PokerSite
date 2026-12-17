# Polar Poker

A mobile-first, no-rake social poker app: private cash tables for friends and groups, with a wallet, hand history and an admin console. The plans and research are in `planning-docs/`. This README covers the code.

**State of the build.** Everything runs on play money by default. Real money is off and stays off until the legal work in `planning-docs/non-technical/legal/` is done and real payment, identity and location vendors replace the stand-ins. The TypeScript stack and the default numbers in this README are provisional; no founder decision has been recorded for them yet.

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

## Browse the poker floor

On Home, swipe up on **Floor** to climb to higher stakes and down for lower stakes. The arrows in the bottom bar do the same thing. Tap the blinds in the center to jump to another level. Swipe sideways or tap the arrows beside the table count to see more games at the same blinds. Each page holds up to four games with the same buy-in range.

**List** shows the same games grouped by blinds and buy-in. Table numbers are local to each blind level and stay the same when filtering. Choose **All**, **Hold’em** or **PLO** at the top. Beside the buy-in, **Filters** narrows the results and **Friends** shows everyone playing at a table you can preview, even outside the current filters. Tap a friend for a live preview. If they play several games, pick one first. The button below the grid limits the directory to friends’ games. Search by table name, number (such as `#03`), group, friend name or @handle in either view. Tap a table to open it or use the eye to preview a hand. **New table** offers three buy-in ranges based on the selected big blind.

For a populated local play-money floor, start the development server and run `npm run bots:floor` in another terminal. This adds 37 Main Room games across seven blind levels, including Hold’em and Omaha. At $1/$2 you can compare $40–$100, $80–$400 and $200–$600 buy-ins. The floor crew uses separate demo accounts and can run alongside `npm run bots`. Set `BOTS_URL` if the server runs on a port other than 8787. Ctrl+C stops this crew.

### Keep the demo running on a Mac

With the local play-money server already running on port 8899, run these from this checkout.

```sh
npm run bots:local             # start any missing crews
npm run bots:local -- status   # show which crews are managed here and recent output
npm run bots:local -- stop     # stop only the jobs started by this command
```

For another port, prefix each command with e.g. `BOTS_PORT=8787`. The launcher checks the local server and leaves separately started crews alone. It runs the regular crew and the 37 additional games under macOS launchd until logout. Closing Terminal or Codex is fine. The game server must stay running. After logging back in, start the same server and run the start command again. Logs are in `~/Library/Logs/PolarPoker/`.

The launcher uses the default development settings. If your server uses a custom admin token and you want automatic friendships for new users, start the regular crew separately with `BOTS_URL` and `ADMIN_TOKEN` in its environment first. Existing friends remain linked. A bot at its play-money cap uses an affordable legal buy-in or waits for chips while the other games continue.

## Play against robots

With the server running, fill the app with robots: thirteen tables at six blind levels, three public groups, and a ready-made friends list.

```bash
npm run bots
```

| Group | Table | Game and blinds | Robots |
|---|---|---|---|
| Main Room | Friday Night Hold'em | Hold'em $0.05/$0.10 | 4 of 6 seats |
| Main Room | Heads-up Grudge Match | Hold'em $0.05/$0.10 | 1 of 2 seats |
| Main Room | Four Card Friday | Omaha $0.05/$0.10 | 3 of 6 seats |
| Main Room | Action Only | Hold'em $0.05/$0.10 with straddles, bomb pots and run it twice | 4 of 6 seats |
| Main Room | Quarter Game | Hold'em $0.25/$0.50 | 3 of 6 seats |
| Main Room | High Stakes Hold'em | Hold'em $5/$10 | 4 of 6 seats |
| Main Room | High Stakes Omaha | Omaha $5/$10 | 4 of 6 seats |
| Night Owls | Owls: Hold'em | Hold'em $0.10/$0.20 | 3 of 6 seats |
| Night Owls | Owls: Omaha | Omaha $0.10/$0.20 | 3 of 6 seats |
| Omaha Club | Club: Pot-Limit | Omaha $0.25/$0.50 | 3 of 6 seats |
| Omaha Club | Club: Heads-up | Omaha $0.50/$1 | 2 of 2 seats (always full) |
| High Tide | Tide: Full ring | Hold'em $0.50/$1 | 5 of 9 seats |
| High Tide | Tide: Deep | Hold'em $1/$2 with straddles | 3 of 6 seats |

Open the client and sign in. Within a few seconds sixteen robots are your friends: twelve at tables across the four groups, two online and not playing, two offline, so the two rows of friends on the home screen show friends at a table and friends who are only online (the bar under them opens the grid out to the offline ones). Three of the robots, Ada, Jo and Cal, sit at two tables at once (`guests` in `apps/bots/src/tables.ts`), so a friend at several tables can be seen. The home screen lists the Main Room tables; join Night Owls, Omaha Club or High Tide from the Social tab to see theirs. Sit in any open seat. Like any new player, you are dealt in when the big blind reaches you, so you may watch a hand or two first.

The friends are added through a set-up route on the server (`POST /admin/api/dev/friendships`) that needs the admin token and is refused while real money is on. `ADMIN_TOKEN` tells the robots the token (default: the development one). Nothing on screen says "bot": the robots show by first name ("Ada", "Bo" and so on), sign up with ordinary-looking usernames (`ada07`, `bo22`; `botUsername` in `apps/bots/src/tables.ts`) and sit at tables with ordinary names, so the app can be judged as it would look with real players. A data folder made before this change keeps its old `bot_` usernames and table names; start with a fresh one to see the new ones. The robots say something in their group's chat about once a minute.

The robots sign in, hold a wallet and send table messages exactly as a phone does; there is no back door for them. They do not look at their cards and pick among the moves the server offers at random, each with a temperament (mostly calls, mixed, or shoves often). They move at the pace of people (below), buy back in when they bust and occasionally chat. Ctrl+C sends them home and returns their chips. They refuse to start against a server with real money switched on, and they are not started by `npm run server`.

`BOTS_URL` points them at another server (default `http://localhost:8787`). Left alone, each robot settles on its move and then waits as long as that move would take a person: one to three seconds to fold before the flop, two to five to fold later or to a raise of more than four big blinds, one and a half to four to check, two to six to call, three to eight to bet or raise, and six to fifteen when everything is going in or the bet to call is large (at least five big blinds and two thirds of the pot). Most moves fall near the short end of the range, one move in twenty is a twelve-to-eighteen-second think whatever it is, and a move is always sent at least three seconds before the clock runs out. A hand at a six-seat table comes to roughly a minute. These numbers are an estimate of ordinary online play, not measurements; they are in `apps/bots/src/pace.ts`. `BOTS_THINK_MS=250-700` swaps this for a fixed quick range (three times as long while no person is seated), for checking something without waiting, and `BOTS_THINK_MS=50-150` makes them close to instant. The pause between hands is the server's, not the robots': start the server with `BETWEEN_HANDS_MS=1500` to shorten it from four seconds. Their accounts are signed in with phone numbers from the 555-01xx range that is set aside for fiction.

## Check it

```bash
npm test
```

```bash
npm run typecheck
```

A hands-off run of the robots, a few hundred hands in about twenty seconds:

```bash
npm run bots:check
```

It starts its own private server on a throwaway database, so it neither needs nor touches the one you are developing against, and it fails if any of these is false:

- the robots end with exactly the chips they were given (nothing created, nothing lost, no rake);
- the ledger's own reconciliation finds every account in balance;
- no robot was sent another player's cards while betting was still open, or any cards of a hand it was not in;
- every move the server offered was accepted when sent;
- every pot paid out exactly what went in, and no card appeared twice in a hand;
- no table stopped moving, and the server logged no errors.

`BOTS_HANDS=1000` plays more hands, `BOTS_SEED=42` repeats the robots' choices (the cards still differ), and `BOTS_URL=...` checks a running server instead. A 60-hand version runs as part of `npm test`.

What it does not show: the robots play at random, so it says nothing about strategy or collusion, and it sees only what a player's phone sees. The exact rules of each hand are checked separately by the engine's own tests.

## What is where

| Folder | What it holds |
|---|---|
| `packages/engine` | The rules of a hand as pure functions: No-Limit Hold'em and Pot-Limit Omaha, blinds, antes, straddle, bomb pots, side pots, run it twice, showdown, and the per-player view that hides other players' cards. No network, no database, no clock. See its README for the rule choices. |
| `packages/protocol` | The message and data shapes shared by server and client. |
| `apps/server` | Accounts, groups, friends, chat, tables, the wallet ledger, hand history and the admin console. See `apps/server/README.md`. |
| `apps/bots` | The test robots: `npm run bots` to play against them, `npm run bots:check` to let them play alone and check the results. Their groups, tables and friendly robots are listed in `src/tables.ts`. |
| `apps/mobile` | The Expo (React Native) client. Screens are in `src/app`, the table in `src/components/table`, the home screen in `src/app/(main)/home.tsx`: first your friends, as two rows of faces and nothing else (lit when they are at a table, with a small number when they are at more than one; the bar under the rows opens the grid out to everyone and folds it back, and the choice is remembered; tap a face for a popout of every table that friend is at, `src/components/FriendsStrip.tsx`, layout rules in `src/lib/lobby.ts`), then your own tables and the open tables with filters (`src/components/TableBrowser.tsx`). A table you are sitting at is a plain row that keeps itself up to date (your cards while you hold some, your stack, the pot, whether it is your turn). Every other table in a list, on Home, in a group and in a friend's popout, is a standard card that draws nothing of the game: name, game, blinds, a dot per seat, the friends there, and two buttons (`src/components/TableCard.tsx`). Preview opens the table playing live in a popout, and that popout is the table itself, not a sketch: the same felt, seats, avatars, cards, chips and motion as the table screen, in the same theme, drawn smaller (`src/components/table/ScaledFelt.tsx`), from the same view the table screen would get (`src/lib/liveTable.ts`). A table is only followed while its preview is open. Tables in a group you have not joined have no Preview. Also there: friends and groups together in `src/app/(main)/social.tsx`, the filter and ordering rules in `src/lib/lobby.ts`, every colour in `src/palettes.ts`: a dark theme after the northern lights and a light one after a glacier (Northern Lights and Glacier under Me > Appearance, or the phone's setting decides). The sky behind the welcome screen and a player's profile, the lights or the ice, is drawn by `Sky` in `src/components/Logo.tsx`. The weather moves it: in the dark theme the northern lights shift, stars twinkle and a shooting star crosses now and then; in the light theme snow falls. The home screen is quiet instead (`WeatherThrough` in `src/components/Weather.tsx`): one soft wash of the sky's colour with a glow in one corner and nothing drawn behind the words, with fine snow falling down the whole page in both themes (the few larger flakes kept to the edges, off the cards) and a few stars at the edges at night. The same weather shows round the table. It is drawn in `src/components/Weather.tsx`, placed by `src/lib/weather.ts`, and switched off under Me > Appearance or in the table menu (it starts off when the phone asks for reduced motion). `test/theme.test.ts` fails if a colour change makes text, the table or the cards hard to read in either. The logo is `assets/images/logo.svg` (the bear looking over its two hole cards, under an aurora), also drawn by `src/components/Logo.tsx`; the app icons are rendered from it. The mascot, a polar bear with a spade for a nose, is `assets/images/bear.svg` and `src/components/Bear.tsx`; it appears on the home screen and wherever a list is empty. You can play up to three tables at once (`MAX_TABLES_PER_PLAYER` on the server). The plus button at the top of a table you are seated at opens "Add a table": the same list as the home screen (`src/components/TableBrowser.tsx`, used by both), with the search box, the game, the filters, the same table cards with their live preview, and a row of the friends who are playing (a tap on a face shows only that friend's tables). Join there goes straight to the buy-in for that table and seats you without leaving the table you are playing. With two or more tables, two of them share the page (`TableHalves` in `src/components/table/MultiTable.tsx`): one over the other on a phone, side by side on a wide screen. Each half is the real table drawn to the shape of its half (`fitWideFelt`), with its name, blinds and what you are doing there along its top, and under it a bar with your cards there drawn large, the hand you hold and your stack on one line, and that table's own buttons, kept shorter than on a table by itself. Raise puts that table's own sizes just above the bar and swaps the three buttons for Back and the button that sends, so your cards and your stack stay on show while you size. A half that is waiting on you lights its frame in its table's colour and counts down. Every tap names its table, so a move tapped at one table is sent to that table, with that table's hand, and to no other. A third table waits in a strip along the top: a tap puts it on the page in place of the table that needs you least, and when it is waiting on you it comes on by itself, but never in place of a table that is waiting on you too and never from under an open sheet; a table's buttons wait 0.6 seconds after it takes a place so a tap meant for the table that was there cannot land on them. The button at the top right switches to one table at a time, with your tables as tabs along the top (a tab shows your cards there, fills in and counts down when that table is waiting on you, and the table that needs you comes forward by itself); the choice is remembered, and the table menu switches the coming-forward off. These rules are in `src/lib/multiTable.ts` with tests. Under a table shown by itself, while you are in a hand, is a dock of one fixed height (`src/app/table/[id].tsx`): your cards, drawn large, the hand you hold and your stack, and under them one row of three large buttons: fold, check or call, and raise (or bet). Nothing else is on show. Raise opens the sizes in a strip just above the dock, so the table never resizes and your cards and stack stay on show (the stack turns bold): the amount (it can be typed), the ready-made sizes (the smallest raise, half the pot, three quarters, the pot and all in; a pot-limit game has no all in), and a slider with a step of one big blind either side. In the dock the three buttons give way to Back and the button that sends, which always reads the exact amount it will send and what it comes to in big blinds. The sizes close by themselves when the bet, the street, the hand or the turn changes. The buttons are there for the whole hand, and nothing says "waiting". On your turn one tap sends fold, check or call. Before your turn a tap on Fold, Check or Call keeps it: the button fills in with a tick, a second tap lets it go, and the move is sent the moment the turn reaches you, but only if the bet it answered has not changed. A kept call is for one amount, so if anybody bets or raises in between it is dropped and you decide again. Raise is grey until it is your turn: a bet is never sent for you. The set of sizes and the sums follow the ones players know from Poker Now (a pot-sized raise is the bet to call plus the pot once you have called), drawn in this app's own style; "Check/Fold" (in a half, "Check or Fold") checks when checking is free and folds otherwise, and nothing carries over to the next round. For a moment after the bet changes the buttons do not take taps, so a tap aimed at Check cannot land on the Call that replaced it. With nothing to decide (folded, all in, between hands) the same buttons are drawn dim. Before the turn the app works out what you would be offered from the table it can see (`offerAhead` in `src/lib/preAction.ts`); that is an estimate used only for drawing, and every kept move is checked against the server's real offer before it goes (`resolve`). Each table you sit at keeps its own move and its own bet size (`useRaise`). `src/components/table/Controls.tsx` draws the buttons, the sizes and the send row and `src/lib/betSizing.ts` keeps every offered amount inside the bounds. Table motion (cards dealt and turned over, bets and the pot moving, a winner's burst, things thrown across the table) is planned in `src/lib/tableMotion.ts` and drawn in `src/components/table/Motion.tsx`; the table menu switches it between Full, Fast and Off. A hand that ends at a showdown is revealed in steps (`src/lib/showdown.ts`, timed by `REVEAL_AT`): the table goes dark, the winner's cards light up and stand out by their seat, the five cards that make the hand are picked out (the board cards that play lift and glow, the rest dim), then the win is celebrated, the pot is paid and the lights come back up, in about three seconds and before the next deal. A split pot lights every winner; a board run twice is picked out board by board; a hand won without a showdown has no reveal; with motion Off the five are simply marked. Which five cards play is worked out on the phone from cards the server has already shown, and a test checks it against the game engine; it decides nothing. The table and chips are drawn in `src/components/table/Art.tsx`, one table per theme: in the light theme a table cut from ice (a rail of pale ice blocks round a playing surface of deep glacier blue, so the white cards and name plates stand out; the middle left clear for the board and the pot, a few small snow crystals and cracks near the rim, shards growing in the gaps between seats; frosted card backs, a gold ring round the seat to act, and a dock tinted blue instead of white), in the dark theme a star chart (the Big Dipper and the North Star on midnight felt, a band of aurora light round the rail). The geometry for placing things round the rail is in `src/lib/tableShape.ts`. The cards are drawn in `src/components/PlayingCard.tsx`. A player's avatar is a person they build of themselves under Me (skin, hair, face, glasses, hat, outfit; the screen is `src/app/avatar.tsx`). The server keeps it as a short code, one character per choice (`look` on a user; it only checks the code's shape), `src/lib/look.ts` turns the code into choices and back and makes up a steady avatar for anyone who has not built one, and `src/lib/personArt.ts` draws it, with the faces it can pull. At the table the avatar stands behind its name plate with no frame, the clock runs round the plate, and the face follows the game: pleased to win, glum to lose, asleep when sitting out, whatever reaction it just sent. In chat a player can send a sticker, their own avatar pulling a face with a caption (`src/lib/stickers.ts`); it travels as an ordinary chat message. Friends' avatars show what they are doing: asleep when offline. A finished hand is replayed on the real table (`src/components/replay/Replayer.tsx`): `src/lib/replay.ts` turns the hand's recorded events into the moments worth stopping at and into the table as it stood at each one, in the shape the live table is drawn from, so the same felt, avatars and motion play it back. Under the table are each shown hand's chance to win at that moment (`src/lib/handOdds.ts`, worked out on the phone from the cards the server sent this viewer and checked against the engine's hand ranking in the tests), and the whole hand as one picture you can drag along: the pot growing, a mark per action, the streets with their cards and a diamond where a different hand became the favourite (`src/components/replay/Timeline.tsx`). Breakdown shows the hand as a grid, a row per player and a column per street, in place of a list of lines. The hand history list (`src/app/hands/index.tsx`, rules in `src/lib/handList.ts`) opens with a chart of how the listed hands went. A hand you played can be sent on from the table as soon as it ends and from its page in the hand history. At the table the Share hand button shows under your cards only from the end of the hand until the next deal (`src/lib/shareOffer.ts`); "Don't ask" beside it, or the switch in the table menu, stops the asking, and "Share my last hand" stays in the menu either way. `src/components/ShareHandSheet.tsx` sends a hand to up to eight friends as a direct message, puts it on your story, or both. A story is the hands a player posted in the last 24 hours; friends see them in the row of cards along the top of Home and Social (`src/components/StoriesRow.tsx`) and watch them in `src/app/story/[id].tsx`. In a chat a shared hand shows as a small card of the hand (`src/components/HandCard.tsx`); it travels as a chat message that is only the share code. Social has a Messages tab listing your conversations, newest first, with a dot on the unread ones; what has been read is remembered on the phone (`src/lib/seen.ts`). All of the artwork is ours. The reactions and throws the server accepts are `EMOTES` and `THROWS` in `packages/protocol`; their pictures and the one-tap chat lines are in `src/lib/reactions.ts`. |

## What the app does today

- Sign up with a phone number and a code; pick a name and a bear avatar (Me > Your bear).
- Location check before play, with states an admin can switch on and off.
- Wallet: balance, money on tables, transaction list, play-money top-up. With real money switched on in a sandbox: deposit and withdrawal with a fee quote, deposit limits, self-exclusion.
- Private tables: Hold'em or Omaha, six stake levels, 2, 6 or 9 seats, optional straddle, bomb pots and run it twice. Invite by link or code.
- At the table: action clock (the ring round each bear) and time bank, sit out, top up, leave, hand strength label, the last hand's result. Talking: table chat with speech bubbles by the speaker's seat, one-tap lines, reactions over your own seat, and things sent across the table to another player (tap their seat).
- No rake. The profile shows an estimate of what a 5% rake capped at $3 would have cost.
- Hand history as pictures (a chart of your results, each hand as its cards and outcome) with a replayer that plays the hand again on the real table, and a share link; a hand can also be sent to friends or posted to a 24-hour story. What is sent is a frozen copy with the sharer's cards and the cards shown at the table, nothing more; someone who was not in the hand or its group, and anyone not signed in, sees "Player 1, Player 2" and big blinds instead of names and dollars; each hand records a fingerprint of the shuffled deck before the deal; the deck order itself is kept on the server and is never sent to a phone, because with it anyone could work out the folded cards.
- Groups with owner and admin roles, group tables and group chat with replies and @-mentions; friends and direct messages. Every new player starts in one open main room.
- The Social tab (`apps/mobile/src/app/(main)/social.tsx`): your friends' stories along the top, then the feed as a wall of tiles, three across and edge to edge (`src/components/social/GameTile.tsx`, sized and chosen by `src/lib/feedWall.ts`). The feed has no posts. Each tile is a game a friend is sitting in, playing as it happens: the real table drawn small, from the view the server gives anyone watching that table, so no hole cards are face up until the table turns them over at a showdown. A table is on the wall once however many friends are at it, a table you are sitting at yourself is left out, and a table is only followed while its tile is on screen. A table in a group you have not joined cannot be watched, so its tile says which group to join. A tap opens the table. Chats (`src/app/chats.tsx`) and People (`src/app/people.tsx`: search, requests, friends, groups) open from the two buttons at the top right, each with a count when something is waiting. The middle button of the tab bar opens the story composer while you are on this tab.
- Stories (`src/app/story/[id].tsx`): the app makes two kinds, a hand you played and an invitation to a game (`src/app/post.tsx`), for friends, a close-friends list or one group. It no longer offers a line of text, a recap of the day, a poll or "at this table": the composer does not make them and the robots do not post them, though the server still accepts all six kinds and the viewer can still draw an old one. A hand story plays the hand by itself on the real table in about twenty seconds (`src/lib/storyPlay.ts`, `src/components/story/HandPlay.tsx`), in big blinds unless the poster chose dollars. Tap for the next, the left edge for the one before, hold to pause, swipe sideways for the next person and down to close. React with one of six faces, answer with a message that quotes the story in the chat, take a seat from an invitation. Your own story shows who opened it, and can be pinned to your profile or taken down.
- Posting (`src/app/post.tsx`): pick the kind, see it as your friends will, choose who sees it. A hand comes from your recent ones with the best win and the biggest pot offered first; switches for dollars and for hiding the other players' names. The community rules are shown once, before the first post.
- Profiles (`src/app/player/[id].tsx`): avatar, hands played, friends and groups in common, pinned stories, add or message, close friend, and block and report (`src/components/story/SafetySheet.tsx`). No money is shown on a profile.
- The robots at tables post stories too, hands and invitations only (`apps/bots/src/crew.ts`), and the Social feed fills with their games as soon as they are your friends.
- Admin console: state switches, user search with suspend and hold funds, withdrawals in review, reports of stories, messages and people (dismiss, remove, mute from posting), live tables with close, groups with close and reopen, ledger reconciliation, audit log.

## Social routes

Added by migration `104_social.sql`. The shapes are in `packages/protocol/src/index.ts` (the section "sharing hands, stories, conversations"); the rule for who may see a story is one function in `apps/server/src/app/stories.ts`, and the only code that decides which cards a posted hand shows is `apps/server/src/app/snapshot.ts`.

| Route | What it does |
|---|---|
| `POST /stories` | Post a story: `hand`, `text`, `poll`, `recap`, `invite` or `live`, for `friends`, `close` or one `group` |
| `GET /stories/feed` | The feed: what the people I may see posted in the last day, newest first, each with its poster; invitations, hands, recaps and short posts, never my own, at most 40 |
| `GET /stories/tray?cursor=` | The row of posters: me, people at a table, unseen newest first, seen; 30 to a page |
| `GET /stories/user/:id` | One person's story, as far as the viewer may see it |
| `GET /stories/:id/hand` | The hand of a hand story |
| `POST /stories/views` | Mark up to 50 stories opened |
| `GET /stories/:id/viewers` | Who opened it and how they reacted (the poster only) |
| `POST`, `DELETE /stories/:id/reaction` | One reaction per person, from the table reactions |
| `POST /stories/:id/vote` | One vote in a poll; the count comes back |
| `POST /stories/:id/reply` | A direct message to the poster that quotes the story (friends only) |
| `PUT`, `DELETE /stories/:id/pin` | Keep a story on the profile after its day, up to 12 |
| `GET /stories`, `POST /hands/:id/send`, `DELETE /stories/:id` | As before: the hand-story feed today's app reads, send a hand, take a story down |
| `POST /hands/:id/share`, `GET /shared/:token` | As before, now with `amounts` (`bb` or `exact`) and `hideNames`; a link opens without signing in, as the anonymous big-blind copy |
| `GET /people/:id` | A profile: relation, hands played, groups in common, mutual friends, pinned stories. No money |
| `GET /close-friends`, `PUT`, `DELETE /close-friends/:id` | The close-friends list |
| `GET /blocks`, `PUT`, `DELETE /blocks/:id` | Block and unblock |
| `POST /reports` | Report a story, a message or a person |
| `GET /me/social`, `POST /me/social-rules` | Whether the community rules were accepted and whether the account may post; accept them |
| `POST /chat/:channel/read` | Mark a conversation read; `GET /messages` now carries `unread` |
| `GET /admin/api/reports`, `POST /admin/api/reports/:id` | The reports, and dismiss, remove or mute |
| `POST /admin/api/users/:id/social-status` | Stop an account posting, or allow it again |

The socket sends `{ "type": "stories.changed" }` to connected people who may see a story that changed, at most once every ten seconds each; the client then asks for the tray.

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
