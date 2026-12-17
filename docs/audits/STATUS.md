Audited SHA `ef729ec9ae999c65c2750ed14ae6af6752f0992b`

# Audit status

| Area | Pass | Fail | Blocked | Not run | N⁄A |
|---|---|---|---|---|---|
| [BASE](BASE.md) | 7 | 3 | 0 | 0 | 0 |
| [MONEY](MONEY.md) | 12 | 4 | 4 | 0 | 0 |
| [CARDS](CARDS.md) | 11 | 3 | 0 | 0 | 0 |
| [RULES](RULES.md) | 12 | 4 | 0 | 0 | 0 |
| [ACCOUNTS](ACCOUNTS.md) | 4 | 5 | 1 | 0 | 0 |
| [SOCIAL](SOCIAL.md) | 9 | 4 | 0 | 0 | 0 |
| [UI](UI.md) | 6 | 6 | 0 | 0 | 0 |
| [PLAY](PLAY.md) | 6 | 11 | 2 | 0 | 0 |
| [OPS](OPS.md) | 6 | 2 | 2 | 0 | 0 |
| [BRAND](BRAND.md) | 6 | 2 | 2 | 0 | 0 |
| [PROCESS](PROCESS.md) | 3 | 7 | 0 | 0 | 0 |

## Open findings

| ID | Severity | Finding |
|---|---|---|
| BASE-06 | High | Default parallelism timed out. Full suite blocked by money-enabled fixtures |
| BASE-08 | Medium | 210 errors and 10 warnings after resolver retry |
| BASE-10 | High | Six moderate dependency findings |
| MONEY-08 | High | Cash-out discrepancy handling differs across layers. |
| MONEY-09 | High | Settlement recovery differs from the documented contract. |
| MONEY-12 | High | The robot check does not enforce every advertised accounting check. |
| MONEY-13 | High | Eligibility documentation and implementation disagree. Needs attorney. |
| CARDS-04 | Blocker | The outbound projection differs from the specified engine contract. |
| CARDS-09 | High | The documented deck commitment and custody requirements are not fully met. |
| CARDS-13 | High | Variant and visibility coverage falls short of the documented guarantees. |
| RULES-02 | Medium | New players enter next hand without extra post. Root README says wait for BB. Returning players cannot choose post now on server |
| RULES-05 | High | Scheduled bomb hands work. Server supplies no opt-out list to the engine |
| RULES-13 | Medium | Three-table cap holds. Seven stake levels include $5/$10 despite README.md:113 listing six. Server allows 2 through 9 seats |
| RULES-14 | High | 40–200 BB with default 100 is guidance. Server accepted 20 and 500 BB |
| ACCOUNTS-03 | High | Session lifetime control falls short of the audit criterion. |
| ACCOUNTS-04 | High | Connection lifecycle controls differ across account states. |
| ACCOUNTS-06 | High | Development and administrative surfaces do not meet all environment restrictions. |
| ACCOUNTS-07 | High | Identity validation differs across checkpoints. Needs attorney. |
| ACCOUNTS-09 | Medium | Network trust controls only partly meet the audit criteria. |
| SOCIAL-03 | Medium | Membership, replies, mentions, stickers and unread state exist. Ordinary chat lacks the story wording filter. Shared filtering is an audit criterion |
| SOCIAL-04 | Medium | Composer and practice players use two kinds. Service still accepts six |
| SOCIAL-07 | Medium | Rate controls exist. The older hand-sharing flow can publish a first story without community-rule acceptance |
| SOCIAL-11 | Medium | Live table story creation and rendering remain in the product |
| UI-01 | Medium | Screens use literal shadow colors and components include hardcoded white |
| UI-02 | Medium | Club rank text is green in both themes. This is a four-color deck convention |
| UI-05 | High | Queued Fold persists through a changed price. Check and Call cancel |
| UI-07 | High | Add-table flow became unresponsive on one attempt. Automatic replacement makes menu targeting uncertain despite the 600 ms action guard |
| UI-08 | Medium | Leave is first. The displayed amount changed by 0.05 across the hand boundary |
| UI-09 | Medium | High-stakes buy-in ranges, table title and showdown description truncate. Board generally remains clear |
| PLAY-03 | Medium | An illegal input stays visible beside a higher enabled amount. No evidence that a different amount than the button was sent |
| PLAY-05 | Medium | Solo player must infer remaining time and reserve from a ring |
| PLAY-06 | Medium | Stack and decisions can be in blinds while compact felt amounts stay in dollars |
| PLAY-07 | High | A single mistaken tap can fold facing a price. Entire-stack choice has confirmation |
| PLAY-08 | Medium | Kept Fold survives a price increase. Price-specific Call has a guard |
| PLAY-09 | Medium | Latest badges leave gaps in the action sequence before a hand finishes |
| PLAY-10 | Medium | Winnings visible but identity can be lost and winning hand text cut short |
| PLAY-11 | Medium | Deal me in at zero leads to an error. Rebuy is under Add chips in the menu |
| PLAY-12 | Medium | Straddle is a standing switch. The 10 s vote has clipped instructions and no visible countdown in solo play |
| PLAY-13 | Medium | Chat covers the controls during play |
| PLAY-17 | Medium | Turn vibration requested but physical delivery unverified. No turn sound found |
| OPS-02 | Medium | Server README line 33 describes protected turn rights. The action clock can sit a disconnected player out before the grace period ends |
| OPS-07 | High | Development logging does not meet the no-sensitive-data requirement |
| BRAND-01 | Medium | Exact name overlap in a public listing and example iOS identifier. Affiliation, priority and clearance unknown. Needs attorney |
| BRAND-10 | High | No complete asset and font licence inventory located. Presence in source does not establish distribution or infringement. Needs attorney |
| PROCESS-01 | High | Application work has not been merged to main |
| PROCESS-02 | High | No review PR for the application exists in the repository snapshot |
| PROCESS-04 | High | Ryan approval unverified for ledger, cashier, payment adapters, eligibility, seat settlement and recovery |
| PROCESS-05 | High | Ryan approval unverified for shuffle, dealing, views, table updates, history, sharing and story visibility |
| PROCESS-06 | High | Ryan approval unverified for login, sessions, development access, identity, eligibility and location gates |
| PROCESS-09 | Medium | README lists six levels and a bear editor. There are seven levels and a person editor. Deal-in instructions also differ |
| PROCESS-10 | Medium | Guidance still says no code and stack undecided despite five TypeScript workspaces and a working Expo client |

## BASE

| ID | Status | Run | Evidence | Finding or dependency |
|---|---|---|---|---|
| BASE-01 | Pass | [run](runs/2026-12-16-base.md) | npm install exited 0 on Node 24.24.0, no tracked diff |  |
| BASE-02 | Pass | [run](runs/2026-12-16-base.md) | npm run typecheck exited 0, five scripts |  |
| BASE-03 | Pass | [run](runs/2026-12-16-base.md) | npm test engine 206 passed |  |
| BASE-04 | Pass | [run](runs/2026-12-16-base.md) | npm test bots 36 passed. apps/bots/test/check.test.ts:5–12 asserts ≥60, balance and chips |  |
| BASE-05 | Pass | [run](runs/2026-12-16-base.md) | npm test mobile 168 passed |  |
| BASE-06 | Fail | [run](runs/2026-12-16-base.md) | npm test server 103 passed, 1 failed, 38 skipped. Retry 142 passed plus 29 isolated passes | Default parallelism timed out. Full suite blocked by money-enabled fixtures |
| BASE-07 | Pass | [run](runs/2026-12-16-base.md) | npm test protocol 8 passed |  |
| BASE-08 | Fail | [run](runs/2026-12-16-base.md) | expo lint --no-cache exited 1 | 210 errors and 10 warnings after resolver retry |
| BASE-09 | Pass | [run](runs/2026-12-16-base.md) | npm run bots:check exited 0, 760 hands, Problems: none |  |
| BASE-10 | Fail | [run](runs/2026-12-16-base.md) | npm audit exited 1 | Six moderate dependency findings |

## MONEY

| ID | Status | Run | Evidence | Finding or dependency |
|---|---|---|---|---|
| MONEY-01 | Pass | [run](runs/2026-12-16-money.md) | L/ledger.ts:267–284,347 and migration 001:153–178. W/ledger.test.ts:57,104,173 verifies both layers |  |
| MONEY-02 | Pass | [run](runs/2026-12-16-money.md) | 001:94–146 and W/ledger.test.ts:162–171 reject direct edits, identity changes and deletes |  |
| MONEY-03 | Pass | [run](runs/2026-12-16-money.md) | 001:190–224, 002:43, 003:122 install all listed triggers. W/ledger.test.ts:137–160 exercises core three |  |
| MONEY-04 | Pass | [run](runs/2026-12-16-money.md) | 001:39–44,109–114, L/ledger.ts:198–211,316–335 and W/ledger.test.ts:93,126,200. W/tables.test.ts:95,233 cover overdraw |  |
| MONEY-05 | Pass | [run](runs/2026-12-16-money.md) | 001:70, L/ledger.ts:239–249,307 and L/tables.ts:108–133,193–218,285. W/tables.test.ts:64–94,150,203,362 prove one posting |  |
| MONEY-06 | Pass | [run](runs/2026-12-16-money.md) | 001:163–177 and W/tables.test.ts:310–361 verify escrow legs and rejected fee movement. src/tables/manager.ts:448–462 and src/config.ts:108 estimate only |  |
| MONEY-07 | Pass | [run](runs/2026-12-16-money.md) | W/ledger.test.ts:224–265 checks both layers. L/tables.ts:136–142 fixes currency, L/views.ts:74 disallows PLAY withdrawals. Separate assertion above |  |
| MONEY-08 | Fail | [run](runs/2026-12-16-money.md) |  | Cash-out discrepancy handling differs across layers. |
| MONEY-09 | Fail | [run](runs/2026-12-16-money.md) |  | Settlement recovery differs from the documented contract. |
| MONEY-10 | Pass | [run](runs/2026-12-16-money.md) | Recovery drill above, src/tables/manager.ts:843,985–999 and src/wallet-port.ts:326–339. Both restarts returned all funds once |  |
| MONEY-11 | Pass | [run](runs/2026-12-16-money.md) | L/reconcile.ts:34–210 covers twelve discrepancy classes, src/http.ts:377 and wallet-port.ts:384–390 supply complete live stacks. Two negative controls above |  |
| MONEY-12 | Fail | [run](runs/2026-12-16-money.md) |  | The robot check does not enforce every advertised accounting check. |
| MONEY-13 | Fail | [run](runs/2026-12-16-money.md) |  | Eligibility documentation and implementation disagree. Needs attorney. |
| MONEY-14 | Pass | [run](runs/2026-12-16-money.md) | src/config.ts:110, wallet-port.ts:134, L/tables.ts:470–530, W/play-money.test.ts:55–120 and five-grant drill above |  |
| MONEY-15 | Pass | [run](runs/2026-12-16-money.md) | L/responsiblePlay.ts:95–151,219–308,381–495, src/http.ts:114–120 and manual clock checks above. Needs attorney |  |
| MONEY-16 | Blocked | [run](runs/2026-12-16-money.md) | L/cashier.ts:350,462,1006,1162,1315,1631–1706. Draft, guard, refund and review branches present | Full transition and fee matrix requires excluded money-mode fixtures. Needs attorney |
| MONEY-17 | Blocked | [run](runs/2026-12-16-money.md) | L/cashier.ts:630–666,1564–1612,1852–1930 and adapters.ts:230,260,295,307 omit token from mock call records | Processor recovery, late delivery and failover require excluded fixtures and provider validation |
| MONEY-18 | Pass | [run](runs/2026-12-16-money.md) | L/holds.ts:177–254, admin.ts:114–226,273–367, views.ts:40–110, W/ledger.test.ts:126,267, test/app/table.test.ts:327 and hold drill above |  |
| MONEY-19 | Blocked | [run](runs/2026-12-16-money.md) | Embedded PGlite serializes transactions. W/helpers.ts:19–51 | No isolated Postgres fixture for concurrent locks |
| MONEY-20 | Blocked | [run](runs/2026-12-16-money.md) | L/README.md §20 and list above | Twelve readiness dependencies remain. Needs attorney |

## CARDS

| ID | Status | Run | Evidence | Finding or dependency |
|---|---|---|---|---|
| CARDS-01 | Pass | [run](runs/2026-12-16-cards.md) | S/tables/manager.ts:1,562, packages/engine/src/cards.ts:85 and E/cards.test.ts:34–63 confirm crypto source and 51 bounded swaps |  |
| CARDS-02 | Pass | [run](runs/2026-12-16-cards.md) | 52 index round trips. E/cards.test.ts:6–29, E/blinds.test.ts:58–70, packages/engine/src/start.ts:211–219 and E/rit.test.ts:37–66 |  |
| CARDS-03 | Pass | [run](runs/2026-12-16-cards.md) | S/tables/manager.ts:181–264,472,776,799,924, gateway.ts:120–140 and app.ts:48,98. A/table.test.ts:55–97,292 check serialized outputs and unexpected logs |  |
| CARDS-04 | Fail | [run](runs/2026-12-16-cards.md) |  | The outbound projection differs from the specified engine contract. |
| CARDS-05 | Pass | [run](runs/2026-12-16-cards.md) | packages/engine/src/view.ts:14–25,63–83, S/tables/manager.ts:203–224 and E/view.test.ts:10–46, E/rit.test.ts:187–200 |  |
| CARDS-06 | Pass | [run](runs/2026-12-16-cards.md) | S/tables/manager.ts:232–234,920–924, A/table.test.ts:195–237, M/lib/liveTable.ts:12–13, components/TableCard.tsx:133 and social/GameTile.tsx:20 |  |
| CARDS-07 | Pass | [run](runs/2026-12-16-cards.md) | E/showdown.test.ts:20–41,156–165, E/view.test.ts:72–85 and E/rit.test.ts:19–36 |  |
| CARDS-08 | Pass | [run](runs/2026-12-16-cards.md) | E/view.test.ts:86–97, E/rit.test.ts:37–66,138–155, E/bombpot.test.ts:107–124 assert exact board order |  |
| CARDS-09 | Fail | [run](runs/2026-12-16-cards.md) |  | The documented deck commitment and custody requirements are not fully met. |
| CARDS-10 | Pass | [run](runs/2026-12-16-cards.md) | S/app/history.ts:45–83 limits list and detail by user and projects own or public cards. A/table.test.ts:55–97 |  |
| CARDS-11 | Pass | [run](runs/2026-12-16-cards.md) | A/snapshot.test.ts:85–173 (1000 fixtures), A/posted-hands.test.ts:179,273,314,347,391,426 check author, outsiders, frozen data and delayed access |  |
| CARDS-12 | Pass | [run](runs/2026-12-16-cards.md) | M/lib/replay.ts:257 passes visible cards into handOdds.ts:100. apps/mobile/test/hand-odds.test.ts:18–82 and showdown.test.ts:20–61 cover both games |  |
| CARDS-13 | Fail | [run](runs/2026-12-16-cards.md) |  | Variant and visibility coverage falls short of the documented guarantees. |
| CARDS-14 | Pass | [run](runs/2026-12-16-cards.md) | apps/bots/src/crew.ts:457,465 passes offer, style, game and RNG. apps/bots/test/brain.test.ts:23–42 bounds actions |  |

## RULES

| ID | Status | Run | Evidence | Finding or dependency |
|---|---|---|---|---|
| RULES-01 | Pass | [run](runs/2026-12-16-rules.md) | E/table.test.ts:14–125,284,397–452 covers 400 sessions. E/blinds.test.ts:29,129,143 |  |
| RULES-02 | Fail | [run](runs/2026-12-16-rules.md) | README.md:61, E/table.test.ts:140–191,207–278, manager:535–557,647 and A:253–290 | New players enter next hand without extra post. Root README says wait for BB. Returning players cannot choose post now on server |
| RULES-03 | Pass | [run](runs/2026-12-16-rules.md) | E/blinds.test.ts:156–254, packages/engine/src/start.ts:71–106. Per-seat ante first, BB ante after blind and dead SB last |  |
| RULES-04 | Pass | [run](runs/2026-12-16-rules.md) | E/straddle.test.ts:15–92 and manager:572,938–942. Full UTG only, 2 BB default, persistent switch |  |
| RULES-05 | Fail | [run](runs/2026-12-16-rules.md) | E/table.test.ts:309, E/bombpot.test.ts:10–175, A:238, manager:120–121,541–548 | Scheduled bomb hands work. Server supplies no opt-out list to the engine |
| RULES-06 | Pass | [run](runs/2026-12-16-rules.md) | E/betting.test.ts:21–56,92–148,185. Bet 30 to 100 sets 170 minimum. Cumulative shorts reopen |  |
| RULES-07 | Pass | [run](runs/2026-12-16-rules.md) | E/blinds.test.ts:73–120, E/betting.test.ts:193–209, E/pots.test.ts:172 and packages/engine/src/betting.ts:21–22 |  |
| RULES-08 | Pass | [run](runs/2026-12-16-rules.md) | E/potlimit.test.ts:13–67 covers 7,24,80, antes and stack. packages/engine/src/betting.ts:57–75 uses current bet plus pot plus call with floor |  |
| RULES-09 | Pass | [run](runs/2026-12-16-rules.md) | E/pots.test.ts:6–72,86–183, E/rit.test.ts:156. First board gets extra cent, tied winners clockwise left of button |  |
| RULES-10 | Pass | [run](runs/2026-12-16-rules.md) | E/showdown.test.ts:20–165 covers checks, aggressor, ties, side pots, automatic muck and voluntary show |  |
| RULES-11 | Pass | [run](runs/2026-12-16-rules.md) | E/rit.test.ts:19–122,179–218 and manager:342,383–390,572. One veto or expiry settles once |  |
| RULES-12 | Pass | [run](runs/2026-12-16-rules.md) | E/timeouts.test.ts:6–38, A:114, S/config.ts:95–96, manager:349–375,436–438,647,754 establish action clock and bank |  |
| RULES-13 | Fail | [run](runs/2026-12-16-rules.md) | S/config.ts:87–94, manager:633,863–868, A:317 and local seating drill | Three-table cap holds. Seven stake levels include $5/$10 despite README.md:113 listing six. Server allows 2 through 9 seats |
| RULES-14 | Fail | [run](runs/2026-12-16-rules.md) | S/config.ts:94, manager:631,869–871, E/blinds.test.ts:264–285 and packages/engine/src/config.ts:14–52 | 40–200 BB with default 100 is guidance. Server accepted 20 and 500 BB |
| RULES-15 | Pass | [run](runs/2026-12-16-rules.md) | E/evaluate.test.ts:104–146,159–206,213–298. 2598960 hands, 7462 strengths, reference comparisons, labels and exact Omaha selection |  |
| RULES-16 | Pass | [run](runs/2026-12-16-rules.md) | E/blinds.test.ts:264–296, E/betting.test.ts:155–171, E/timeouts.test.ts:46, E/fuzz.test.ts:153–190,219–250,278–326,409 and E/oracle.ts:30 verify inputs and payouts |  |

## ACCOUNTS

| ID | Status | Run | Evidence | Finding or dependency |
|---|---|---|---|---|
| ACCOUNTS-01 | Pass | [run](runs/2026-12-16-accounts.md) | A/sign-in-limit.test.ts:15–48 asserts both sixth refusals and dev allowance. S/app/accounts.ts:28,57–72,84–91,120 guards expiry and consumed state on sequential verification |  |
| ACCOUNTS-02 | Pass | [run](runs/2026-12-16-accounts.md) | S/app/accounts.ts:30–36,65–72,106–109,164 stores peppered digest and suffix, projects suffix only. S/adapters.ts:26–30 uses suffix |  |
| ACCOUNTS-03 | Fail | [run](runs/2026-12-16-accounts.md) |  | Session lifetime control falls short of the audit criterion. |
| ACCOUNTS-04 | Fail | [run](runs/2026-12-16-accounts.md) |  | Connection lifecycle controls differ across account states. |
| ACCOUNTS-05 | Pass | [run](runs/2026-12-16-accounts.md) | Local configuration matrix above, S/config.ts:74–79 and S/app/accounts.ts:72,109 gate code return and first-user development behavior |  |
| ACCOUNTS-06 | Fail | [run](runs/2026-12-16-accounts.md) |  | Development and administrative surfaces do not meet all environment restrictions. |
| ACCOUNTS-07 | Fail | [run](runs/2026-12-16-accounts.md) |  | Identity validation differs across checkpoints. Needs attorney. |
| ACCOUNTS-08 | Pass | [run](runs/2026-12-16-accounts.md) | S/adapters.ts:48–64, S/app/accounts.ts:38–42,148–156,229–236, S/config.ts:98,111 and A/table.test.ts:302–316 cover stand-in, 12h expiry and removal. Needs attorney |  |
| ACCOUNTS-09 | Fail | [run](runs/2026-12-16-accounts.md) |  | Network trust controls only partly meet the audit criteria. |
| ACCOUNTS-10 | Blocked | [run](runs/2026-12-16-accounts.md) | S/adapters.ts:26–64 and S/app.ts:54–56 provide stand-ins | SMS delivery, identity proof and border precision with anti-spoofing each require vendor evidence. Needs attorney |

## SOCIAL

| ID | Status | Run | Evidence | Finding or dependency |
|---|---|---|---|---|
| SOCIAL-01 | Pass | [run](runs/2026-12-16-social.md) | A/api.test.ts:121–134, social.test.ts:46–90 and social-safety.test.ts:36–62 prove normal consent, close-list privacy and private-game filtering. Setup exception assessed separately |  |
| SOCIAL-02 | Pass | [run](runs/2026-12-16-social.md) | S/accounts.ts:111–113 and A/api.test.ts:83–109,181 cover enrollment, roles, invites and closure |  |
| SOCIAL-03 | Fail | [run](runs/2026-12-16-social.md) | A/api.test.ts:110–134, social-safety.test.ts:102, M/components/ChatPanel.tsx:25–26,68–112, S/social.ts:88–97 and gateway.ts:105–108 | Membership, replies, mentions, stickers and unread state exist. Ordinary chat lacks the story wording filter. Shared filtering is an audit criterion |
| SOCIAL-04 | Fail | [run](runs/2026-12-16-social.md) | M/app/post.tsx:133–139 and apps/bots/src/crew.ts:347–355 vs S/stories.ts:23 and A/story-kinds.test.ts:65–192 | Composer and practice players use two kinds. Service still accepts six |
| SOCIAL-05 | Pass | [run](runs/2026-12-16-social.md) | S/stories.ts:44–60,113–120, A/story-audience.test.ts:206–369 tests re-evaluation after removals, suspension and blocks including socket notifications |  |
| SOCIAL-06 | Pass | [run](runs/2026-12-16-social.md) | P:632–636,730, S/stories.ts:465,488,556,660 and A/story-kinds.test.ts:95,243,314,412 plus story-audience.test.ts:384 cover caps, poster activity and pinned exception |  |
| SOCIAL-07 | Fail | [run](runs/2026-12-16-social.md) | A/story-kinds.test.ts:51,330,476,513, S/stories.ts:91–94,362–363,390–394,410,557,587,603 and S/safety.ts:106–113 | Rate controls exist. The older hand-sharing flow can publish a first story without community-rule acceptance |
| SOCIAL-08 | Pass | [run](runs/2026-12-16-social.md) | A/social-safety.test.ts:125,185,223–295,308–350 checks mutual block, deduplication, hiding, moderation and audit |  |
| SOCIAL-09 | Pass | [run](runs/2026-12-16-social.md) | Mute drill above, S/stories.ts:299,390, S/safety.ts:109–113 and A/social-safety.test.ts:273–289. Private chat remains available |  |
| SOCIAL-10 | Pass | [run](runs/2026-12-16-social.md) | apps/mobile/test/feed-wall.test.ts:47–80, M/app/(main)/social.tsx:47,115 and M/components/social/GameTile.tsx:20. First-screen estimate before visibility callback |  |
| SOCIAL-11 | Fail | [run](runs/2026-12-16-social.md) | P:622,682,724, S/stories.ts:345–349, A/story-kinds.test.ts:192 and M/components/story/StoryCard.tsx:107 | Live table story creation and rendering remain in the product |
| SOCIAL-12 | Pass | [run](runs/2026-12-16-social.md) | P:591, S/stories.ts:382–396, S/social.ts:53–66, A/stories.test.ts:41–81, A/story-kinds.test.ts:279 and M/components/ShareHandSheet.tsx:57 |  |
| SOCIAL-13 | Pass | [run](runs/2026-12-16-social.md) | S/profiles.ts:36–45, A/social-safety.test.ts:63–101 and A/api.test.ts:52–69 cover mutual groups, allowed pins, no monetary fields and look validation |  |

## UI

| ID | Status | Run | Evidence | Finding or dependency |
|---|---|---|---|---|
| UI-01 | Fail | [run](runs/2026-12-16-ui.md) | git grep -nE '#[0-9a-fA-F]{3,8}' -- apps/mobile/src/app gave zero. M/app/table/[id].tsx:670,676 and M/components/PlayingCard.tsx:60,101,134 | Screens use literal shadow colors and components include hardcoded white |
| UI-02 | Fail | [run](runs/2026-12-16-ui.md) | turn.jpg and omaha.jpg, M/palettes.ts:118,185 and PlayingCard.tsx:144,153. T/theme.test.ts:20–51 checks contrast | Club rank text is green in both themes. This is a four-color deck convention |
| UI-03 | Pass | [run](runs/2026-12-16-ui.md) | git grep -inE '\\b(bot | bots robot robots)\\b' -- apps/mobile/src returned no matches. friends.jpg, tables.jpg, watch.jpg show ordinary names |
| UI-04 | Pass | [run](runs/2026-12-16-ui.md) | M/components/table/Controls.tsx:129–167 uses grey inert Raise off-turn. T/pre-action.test.ts:106–122 prevents automatic bets |  |
| UI-05 | Fail | [run](runs/2026-12-16-ui.md) | M/lib/preAction.ts:70–87 and T/pre-action.test.ts:129–149 | Queued Fold persists through a changed price. Check and Call cancel |
| UI-06 | Pass | [run](runs/2026-12-16-ui.md) | T/bet-sizing.test.ts:8–30, Controls.tsx:79–89,199–231, M/app/table/[id].tsx:253. turn.jpg → raise.jpg gives 0.30 total after 0.20 pot |  |
| UI-07 | Fail | [run](runs/2026-12-16-ui.md) | three-turns.jpg, menu-swap.jpg, M/components/table/MultiTable.tsx:115–122,167–175,237,261 and M/app/table/[id].tsx:200–239 | Add-table flow became unresponsive on one attempt. Automatic replacement makes menu targeting uncertain despite the 600 ms action guard |
| UI-08 | Fail | [run](runs/2026-12-16-ui.md) | M/app/table/[id].tsx:539–540 and leave.jpg vs wallet-return.jpg | Leave is first. The displayed amount changed by 0.05 across the hand boundary |
| UI-09 | Fail | [run](runs/2026-12-16-ui.md) | tables.jpg, turn.jpg, showdown.jpg and split.jpg at 390 points | High-stakes buy-in ranges, table title and showdown description truncate. Board generally remains clear |
| UI-10 | Pass | [run](runs/2026-12-16-ui.md) | welcome.jpg, dark.jpg, motion-off.jpg, split.jpg, double-result.jpg, M/app/table/[id].tsx:63 and M/lib/weather.ts:26. OS default checked in source, manual Off exercised |  |
| UI-11 | Pass | [run](runs/2026-12-16-ui.md) | Walkthrough above. 1000 − 10 + 9.65 = 999.65 after two results totaling −0.35 |  |
| UI-12 | Pass | [run](runs/2026-12-16-ui.md) | watch.jpg, history.jpg, rules.jpg, story.jpg, block.jpg, blocked.jpg. Friend count fell from 16 to 15 |  |

## PLAY

| ID | Status | Run | Evidence | Finding or dependency |
|---|---|---|---|---|
| PLAY-01 | Pass | [run](runs/2026-12-16-play.md) | Timed seat sessions and completed hand cross-check above. [Two games at once](runs/shots/light-both.jpg) |  |
| PLAY-02 | Pass | [run](runs/2026-12-16-play.md) | Pass · [One-tap choices](runs/shots/start-live2.jpg). Amount printed on Call. Stopwatch above |  |
| PLAY-03 | Fail | [run](runs/2026-12-16-play.md) | Weak · [Typed amount](runs/shots/start-typed.jpg), M/components/table/Controls.tsx:198–214,230–249 | An illegal input stays visible beside a higher enabled amount. No evidence that a different amount than the button was sent |
| PLAY-04 | Blocked | [run](runs/2026-12-16-play.md) | Weak · [Light](runs/shots/light-both.jpg), [dark](runs/shots/dual-live4.jpg), [solo](runs/shots/start-live2.jpg). Outer ranks clear, inner Omaha suits crowded | Physical distance and visual acuity require a device and reader |
| PLAY-05 | Fail | [run](runs/2026-12-16-play.md) | Weak · [Ring at low time](runs/shots/clock.jpg) vs [seconds in split](runs/shots/dual-live4.jpg), S/tables/manager.ts:358–371 | Solo player must infer remaining time and reserve from a ring |
| PLAY-06 | Fail | [run](runs/2026-12-16-play.md) | Weak · [BB mode](runs/shots/three-turns.jpg) and [switch](runs/shots/straddle.jpg) | Stack and decisions can be in blinds while compact felt amounts stay in dollars |
| PLAY-07 | Fail | [run](runs/2026-12-16-play.md) | Fail · [Fold](runs/shots/start-live2.jpg), [confirm](runs/shots/start-allin.jpg), [no free fold](runs/shots/reaction.jpg) | A single mistaken tap can fold facing a price. Entire-stack choice has confirmation |
| PLAY-08 | Fail | [run](runs/2026-12-16-play.md) | Fail · [Ahead](runs/shots/dual-ahead.jpg), T/pre-action.test.ts:140 and M/lib/preAction.ts | Kept Fold survives a price increase. Price-specific Call has a guard |
| PLAY-09 | Fail | [run](runs/2026-12-16-play.md) | Weak · [Current street](runs/shots/clock.jpg), [history](runs/shots/history.jpg) | Latest badges leave gaps in the action sequence before a hand finishes |
| PLAY-10 | Fail | [run](runs/2026-12-16-play.md) | Weak · [Awards](runs/shots/dual-award.jpg), [departure](runs/shots/winner.jpg), [showdown](runs/shots/showdown.jpg) | Winnings visible but identity can be lost and winning hand text cut short |
| PLAY-11 | Fail | [run](runs/2026-12-16-play.md) | Weak · [Sit out](runs/shots/out-solo.jpg), [top-up](runs/shots/topped.jpg), [bust](runs/shots/bust.jpg), [error](runs/shots/rebuy.jpg), [refilled](runs/shots/refilled.jpg). Add 1 moved 5.29 to 6.29. Add 4 restored the zero seat | Deal me in at zero leads to an error. Rebuy is under Add chips in the menu |
| PLAY-12 | Fail | [run](runs/2026-12-16-play.md) | Weak · [Straddle setting](runs/shots/straddle.jpg), [posted](runs/shots/straddled.jpg), [vote](runs/shots/ask-rit.jpg), S/config.ts:103, M/app/table/[id].tsx:484–486 | Straddle is a standing switch. The 10 s vote has clipped instructions and no visible countdown in solo play |
| PLAY-13 | Fail | [run](runs/2026-12-16-play.md) | Fail · [Reactions](runs/shots/reaction.jpg) leave Check and Bet visible. [Chat](runs/shots/table-chat.jpg) replaces the lower part of the screen | Chat covers the controls during play |
| PLAY-14 | Pass | [run](runs/2026-12-16-play.md) | Pass · [Table menu](runs/shots/straddle.jpg) → [Hand history](runs/shots/history.jpg) → [replay](runs/shots/replayer.jpg), M/app/hands/index.tsx:25–26 |  |
| PLAY-15 | Blocked | [run](runs/2026-12-16-play.md) | Weak · [Sizing](runs/shots/last-slide.jpg), [both games](runs/shots/light-both.jpg). Menu at y≈75, lower actions near 774, upper actions near 420 | Physical one-thumb comfort requires a real grip |
| PLAY-16 | Pass | [run](runs/2026-12-16-play.md) | Pass in measured windows · [Two clocks](runs/shots/dual-live4.jpg) and [light layout](runs/shots/light-both.jpg). See timeout count above. Manual exploration outside those windows did time out |  |
| PLAY-17 | Fail | [run](runs/2026-12-16-play.md) | Weak · [Visual cue](runs/shots/clock.jpg), M/app/table/[id].tsx:150–153. git grep -in -e Haptics -e Audio -e vibrat -- apps/mobile/src showed haptics only | Turn vibration requested but physical delivery unverified. No turn sound found |
| PLAY-18 | Pass | [run](runs/2026-12-16-play.md) | Pass for one interruption · [Before](runs/shots/pre-drop.jpg) and [after](runs/shots/post-drop.jpg). Client termination and reopen via simctl, back to seat in 9.39 s. Same Omaha hand, 9.35 stack, 0.10 call, 17 to 10 seconds on sampled screens. No reset observed. No packet-loss simulation |  |
| PLAY-19 | Pass | [run](runs/2026-12-16-play.md) | [Public comparison](play-comparison.md). Five products, 14 rows and ten ranked recommendations. Missing evidence marked explicitly |  |

## OPS

| ID | Status | Run | Evidence | Finding or dependency |
|---|---|---|---|---|
| OPS-01 | Pass | [run](runs/2026-12-16-ops.md) | [MONEY restart](runs/2026-12-16-money.md). Fresh processes and durable local DB, disconnect with 198000 cash and 2000 escrow cents. Abrupt exit and graceful shutdown each followed by two reopens. Both checks in both cases showed 200000 cash, zero escrow, zero open seats, balanced |  |
| OPS-02 | Fail | [run](runs/2026-12-16-ops.md) | S/config.ts:99–101, S/tables/manager.ts:350–380,815–837. Idle seat observed seated → sittingOut → empty around 60 s and 600 s. Busted 0 stack held then removed around 60 s. Active case reported grace 60000 sat out after 1049 ms with 1 s action clock | Server README line 33 describes protected turn rights. The action clock can sit a disconnected player out before the grace period ends |
| OPS-03 | Pass | [run](runs/2026-12-16-ops.md) | 2,407 completed. B/soak.ts:99 also requires ≥100 per table. Range 100–303 |  |
| OPS-04 | Pass | [run](runs/2026-12-16-ops.md) | Problems none. B/crew.ts:472,494,613–620 catches refused offered moves and stalled ready tables. No unexplained stops observed |  |
| OPS-05 | Pass | [run](runs/2026-12-16-ops.md) | S/config.ts:102–108, packages/protocol/src/index.ts:838 defaults 4000, 1000 and 1100 ms. A/app/run-out.test.ts:48–70 checks shorter fixture intervals. B/pace.ts:17–24 and test/pace.test.ts:65–80 test six ranges with 5000 draws each. [PLAY intervals](runs/2026-12-16-play.md) |  |
| OPS-06 | Pass | [run](runs/2026-12-16-ops.md) | A/db/migrate.test.ts:47,135 and A/app/social-migration.test.ts:14 onward. Nine applied on empty and zero on each restart, old stories and links covered. Embedded database only |  |
| OPS-07 | Fail | [run](runs/2026-12-16-ops.md) | S/app.ts:48–54,98,112 and startup and messaging sinks. No normal-path private card dump observed. Exceptions reviewed statically | Development logging does not meet the no-sensitive-data requirement |
| OPS-08 | Pass | [run](runs/2026-12-16-ops.md) | Player.send with below-minimum buy-in and an ordinary command typo → two invalid responses, ping succeeded after each, zero server errors. S/gateway.ts:129–141 drops malformed envelopes without acknowledgement |  |
| OPS-09 | Blocked | [run](runs/2026-12-16-ops.md) | S/db/pg.ts and local startup coverage only | No backup or independent restore environment supplied |
| OPS-10 | Blocked | [run](runs/2026-12-16-ops.md) | S/main.ts and local watchdog coverage only | No deployment or production monitoring drill available in scope |

## BRAND

| ID | Status | Run | Evidence | Finding or dependency |
|---|---|---|---|---|
| BRAND-01 | Fail | [run](runs/2026-12-16-brand.md) | apps/mobile/app.json:3–11, S = apps/server/src/config.ts:80 and commit 7ca0ee1. [Third-party directory](https://all-pokerclubs.com/clubs/polar-poker/) lists the same words for a poker club | Exact name overlap in a public listing and example iOS identifier. Affiliation, priority and clearance unknown. Needs attorney |
| BRAND-02 | Pass | [run](runs/2026-12-16-brand.md) | M/components/Logo.tsx:9–18 equals logo.svg. Inspected iOS, splash, favicon and Android foreground, background and silhouette via app.json:7–41. Same bear, cards and sky across applicable layers. Commit 768cc49 |  |
| BRAND-03 | Pass | [run](runs/2026-12-16-brand.md) | M/components/Bear.tsx:5–8 equals bear.svg. M/components/table/Art.tsx:29,68,109 draws the rim and shards. Commits 3e7dd30, ee087cb, 173a7e8 and 9345915 show development. Source provenance only |  |
| BRAND-04 | Blocked | [run](runs/2026-12-16-brand.md) | M/app/welcome.tsx:29, M/components/table/Controls.tsx:205–214, M/components/ShareHandSheet.tsx:27 onward. Commits e0f9f0e and f0c9e91. Group, full-pot, bet and sharing copy compared with public samples | No distinctive copied passage identified in sample. Independent authorship of all wording cannot be established from commit history |
| BRAND-05 | Pass | [run](runs/2026-12-16-brand.md) | [Table comparison](runs/shots/turn.jpg) and first row above. Different surround, card treatment and controls |  |
| BRAND-06 | Pass | [run](runs/2026-12-16-brand.md) | [Board comparison](runs/shots/omaha.jpg) and second row above. Different seat and felt presentation |  |
| BRAND-07 | Pass | [run](runs/2026-12-16-brand.md) | [Story comparison](runs/shots/story-view.jpg) and third row above. Different content and bottom actions |  |
| BRAND-08 | Blocked | [run](runs/2026-12-16-brand.md) | [Avatar comparison](runs/shots/avatar.jpg) and fourth row above. Different illustration styles | No corresponding editor screen in the public samples reviewed |
| BRAND-09 | Pass | [run](runs/2026-12-16-brand.md) | [Feed comparison](runs/shots/feed.jpg) and fifth row above. Tray similarity, distinct body and actions |  |
| BRAND-10 | Fail | [run](runs/2026-12-16-brand.md) | git ls-files returned no tracked font binaries or licence or notice index. git grep -n -e fontFamily -e useFonts -- apps/mobile found no custom face selection. expo-font dependency present. Expo and React images, tab icons and tutorial art in tree since scaffold era | No complete asset and font licence inventory located. Presence in source does not establish distribution or infringement. Needs attorney |

## PROCESS

| ID | Status | Run | Evidence | Finding or dependency |
|---|---|---|---|---|
| PROCESS-01 | Fail | [run](runs/2026-12-16-process.md) | origin/main 1a6a4fa tree contains only .gitignore. Application begins at 350f971 | Application work has not been merged to main |
| PROCESS-02 | Fail | [run](runs/2026-12-16-process.md) | GitHub and gh all-state checks both returned zero | No review PR for the application exists in the repository snapshot |
| PROCESS-03 | Pass | [run](runs/2026-12-16-process.md) | Branch inventory above. Draft, four mock branches, integration snapshots, prior palette experiment, application work and audit identified |  |
| PROCESS-04 | Fail | [run](runs/2026-12-16-process.md) | Wallet history starts at 350f971, tests include apps/server/test/wallet/tables.test.ts. See MONEY and BASE for limitations | Ryan approval unverified for ledger, cashier, payment adapters, eligibility, seat settlement and recovery |
| PROCESS-05 | Fail | [run](runs/2026-12-16-process.md) | Engine 350f971 and 7f35776. Table and sharing scope includes e0f9f0e, 9704b18, 0c8fc05, 570b9b9 and 670e83d. Tests in packages/engine/test/view.test.ts, fuzz.test.ts and server app tests | Ryan approval unverified for shuffle, dealing, views, table updates, history, sharing and story visibility |
| PROCESS-06 | Fail | [run](runs/2026-12-16-process.md) | apps/server/src/app/accounts.ts history 350f971, fed4bda, dabf1dd, 570b9b9. Tests in apps/server/test/app/api.test.ts and sign-in-limit.test.ts | Ryan approval unverified for login, sessions, development access, identity, eligibility and location gates |
| PROCESS-07 | Pass | [run](runs/2026-12-16-process.md) | 91 commits scanned including merges. No confirmed secret or private player record found within scan limits above |  |
| PROCESS-08 | Pass | [run](runs/2026-12-16-process.md) | .gitignore:12–19,24–28 matched .env, apps/server/.env.local, test.pem, node_modules/example and apps/server/data/example. No claim for arbitrary file names |  |
| PROCESS-09 | Fail | [run](runs/2026-12-16-process.md) | README.md:39,110,113–114 vs [avatar](runs/shots/avatar.jpg), [stakes](runs/shots/stakes.jpg) and RULES-02,13. PLAY defaults and 13 practice tables confirmed | README lists six levels and a bear editor. There are seven levels and a person editor. Deal-in instructions also differ |
| PROCESS-10 | Fail | [run](runs/2026-12-16-process.md) | CLAUDE.md:5,34,40–42 vs root package.json workspaces and apps/mobile/app.json | Guidance still says no code and stack undecided despite five TypeScript workspaces and a working Expo client |
