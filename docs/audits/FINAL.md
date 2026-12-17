Audited SHA `ef729ec9ae999c65c2750ed14ae6af6752f0992b`

# Polar Poker · Run 1 decision record

**Hold the merge and outside testing.** The audit found 51 failed criteria and 11 checks that need more evidence. One failure carries the checklist’s Blocker severity. That rating sets review priority. No confirmed live incident interrupted the local run. No real-money readiness or legal conclusion follows from these tests.

[Status and evidence](STATUS.md) · [Checklists and scope](README.md) · [Timing and screenshots](runs/2026-12-16-play.md) · [Public comparison](play-comparison.md) · [Branch inventory](runs/2026-12-16-process.md)

## 1. Ten improvements ranked by player impact

1. **Keep typed and confirmed prices identical.** Show the legal interval beside the field and require correction before sending an out-of-range size. [Two amounts at once](runs/shots/start-typed.jpg) made one raise hard to verify.
2. **Cancel old choices when the price changes.** Clear every tick, including Fold, and briefly indicate the new price. The [queued controls](runs/shots/dual-ahead.jpg) and pre-action test at line 140 show why this matters before the next tap.
3. **Keep each table fixed through a touch.** Highlight the urgent game but hold its position until release. [Two live decisions](runs/shots/light-both.jpg) can coincide and the [menu after a switch](runs/shots/menu-swap.jpg) was disorienting.
4. **Show seconds and reserve separately in every layout.** Carry the same countdown into runout votes. Compare the [solo ring](runs/shots/clock.jpg) with [two explicit deadlines](runs/shots/dual-live4.jpg).
5. **Protect the first touch after controls change.** Suppress a carried-over tap when a new Fold appears. Keep a deliberate final step for an entire stack. [Fold](runs/shots/start-live2.jpg) takes one touch and [the shove](runs/shots/start-allin.jpg) already has a final confirmation.
6. **Keep decisions in reach during chat.** Collapse the conversation when action arrives and preserve the draft. [Chat](runs/shots/table-chat.jpg) hides all actions while [quick reactions](runs/shots/reaction.jpg) leave them usable.
7. **Use one unit across the felt.** Apply the display preference to bets, pot, stacks and call price together, with a clear unit suffix. [Three tables](runs/shots/three-turns.jpg) mix units.
8. **Keep a readable result until the next deal.** Preserve the name through departure, give hand rank its own line and distinguish net change from pot won. See [lost name](runs/shots/winner.jpg) and [truncated result](runs/shots/dual-award.jpg).
9. **Put the previous hand one tap away.** Open the last result for the current table with a short street-by-street summary and a way to return immediately. The [global list](runs/shots/history.jpg) competes with [simultaneous turns](runs/shots/light-both.jpg).
10. **Bring return and add-chips actions together.** At an empty or inactive seat show the legal refill range, when chips arrive and whether another tap is needed to resume. [Return](runs/shots/dual-out.jpg) and [table settings](runs/shots/straddle.jpg) separate those decisions.

## 2. All findings in recommended review order

Blocker precedes High and Medium. Within a severity, priority reflects potential harm, frequency and dependence on other checks. The checklist gate is a deadline. Merge state is an observation, never a direction to merge. Similar symptoms keep their separate IDs so that each original criterion can be retested. Sensitive failure details stay outside Git.

| Rank | ID | Severity | Finding |
|---:|---|---|---|
| 1 | CARDS-04 | Blocker | The outbound projection differs from the specified engine contract. |
| 2 | MONEY-09 | High | Settlement recovery differs from the documented contract. |
| 3 | MONEY-08 | High | Cash-out discrepancy handling differs across layers. |
| 4 | CARDS-09 | High | The documented deck commitment and custody requirements are not fully met. |
| 5 | ACCOUNTS-06 | High | Development and administrative surfaces do not meet all environment restrictions. |
| 6 | ACCOUNTS-04 | High | Connection lifecycle controls differ across account states. |
| 7 | ACCOUNTS-03 | High | Session lifetime control falls short of the audit criterion. |
| 8 | ACCOUNTS-07 | High | Identity validation differs across checkpoints. Needs attorney. |
| 9 | MONEY-13 | High | Eligibility documentation and implementation disagree. Needs attorney. |
| 10 | OPS-07 | High | Development logging does not meet the no-sensitive-data requirement |
| 11 | CARDS-13 | High | Variant and visibility coverage falls short of the documented guarantees. |
| 12 | MONEY-12 | High | The robot check does not enforce every advertised accounting check. |
| 13 | RULES-14 | High | 40–200 BB with default 100 is guidance. Server accepted 20 and 500 BB |
| 14 | RULES-05 | High | Scheduled bomb hands work. Server supplies no opt-out list to the engine |
| 15 | UI-05 | High | Queued Fold persists through a changed price. Check and Call cancel |
| 16 | UI-07 | High | Add-table flow became unresponsive on one attempt. Automatic replacement makes menu targeting uncertain despite the 600 ms action guard |
| 17 | PLAY-07 | High | A single mistaken tap can fold facing a price. Entire-stack choice has confirmation |
| 18 | BASE-06 | High | Default parallelism timed out. Full suite blocked by money-enabled fixtures |
| 19 | BASE-10 | High | Six moderate dependency findings |
| 20 | PROCESS-02 | High | No review PR for the application exists in the repository snapshot |
| 21 | PROCESS-05 | High | Ryan approval unverified for shuffle, dealing, views, table updates, history, sharing and story visibility |
| 22 | PROCESS-04 | High | Ryan approval unverified for ledger, cashier, payment adapters, eligibility, seat settlement and recovery |
| 23 | PROCESS-06 | High | Ryan approval unverified for login, sessions, development access, identity, eligibility and location gates |
| 24 | BRAND-10 | High | No complete asset and font licence inventory located. Presence in source does not establish distribution or infringement. Needs attorney |
| 25 | PROCESS-01 | High | Application work has not been merged to main |
| 26 | PLAY-03 | Medium | An illegal input stays visible beside a higher enabled amount. No evidence that a different amount than the button was sent |
| 27 | PLAY-08 | Medium | Kept Fold survives a price increase. Price-specific Call has a guard |
| 28 | ACCOUNTS-09 | Medium | Network trust controls only partly meet the audit criteria. |
| 29 | SOCIAL-07 | Medium | Rate controls exist. The older hand-sharing flow can publish a first story without community-rule acceptance |
| 30 | SOCIAL-03 | Medium | Membership, replies, mentions, stickers and unread state exist. Ordinary chat lacks the story wording filter. Shared filtering is an audit criterion |
| 31 | SOCIAL-04 | Medium | Composer and practice players use two kinds. Service still accepts six |
| 32 | SOCIAL-11 | Medium | Live table story creation and rendering remain in the product |
| 33 | OPS-02 | Medium | Server README line 33 describes protected turn rights. The action clock can sit a disconnected player out before the grace period ends |
| 34 | UI-08 | Medium | Leave is first. The displayed amount changed by 0.05 across the hand boundary |
| 35 | PLAY-05 | Medium | Solo player must infer remaining time and reserve from a ring |
| 36 | PLAY-12 | Medium | Straddle is a standing switch. The 10 s vote has clipped instructions and no visible countdown in solo play |
| 37 | PLAY-13 | Medium | Chat covers the controls during play |
| 38 | PLAY-06 | Medium | Stack and decisions can be in blinds while compact felt amounts stay in dollars |
| 39 | PLAY-10 | Medium | Winnings visible but identity can be lost and winning hand text cut short |
| 40 | PLAY-09 | Medium | Latest badges leave gaps in the action sequence before a hand finishes |
| 41 | PLAY-11 | Medium | Deal me in at zero leads to an error. Rebuy is under Add chips in the menu |
| 42 | PLAY-17 | Medium | Turn vibration requested but physical delivery unverified. No turn sound found |
| 43 | UI-09 | Medium | High-stakes buy-in ranges, table title and showdown description truncate. Board generally remains clear |
| 44 | RULES-02 | Medium | New players enter next hand without extra post. Root README says wait for BB. Returning players cannot choose post now on server |
| 45 | RULES-13 | Medium | Three-table cap holds. Seven stake levels include $5/$10 despite README.md:113 listing six. Server allows 2 through 9 seats |
| 46 | BRAND-01 | Medium | Exact name overlap in a public listing and example iOS identifier. Affiliation, priority and clearance unknown. Needs attorney |
| 47 | BASE-08 | Medium | 210 errors and 10 warnings after resolver retry |
| 48 | PROCESS-10 | Medium | Guidance still says no code and stack undecided despite five TypeScript workspaces and a working Expo client |
| 49 | PROCESS-09 | Medium | README lists six levels and a bear editor. There are seven levels and a person editor. Deal-in instructions also differ |
| 50 | UI-01 | Medium | Screens use literal shadow colors and components include hardcoded white |
| 51 | UI-02 | Medium | Club rank text is green in both themes. This is a four-color deck convention |

### Results by area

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
| **Total** | **82** | **51** | **11** | **0** | **0** |

The 144 checks include 63 distinct simulator hands with a player decision, plus a separate 2,407-hand practice run. The local chip totals balanced. PLAY rates include automation and exclude human decision time. The server suite was restricted to play-safe cases. The repeat with two workers passed the selected tests. Physical checks, vendor integrations and operational drills remain limited as below.

### Blocked checks

| ID | Missing evidence |
|---|---|
| MONEY-16 | Full transition and fee matrix requires excluded money-mode fixtures. Needs attorney |
| MONEY-17 | Processor recovery, late delivery and failover require excluded fixtures and provider validation |
| MONEY-19 | No isolated Postgres fixture for concurrent locks |
| MONEY-20 | Twelve readiness dependencies remain. Needs attorney |
| ACCOUNTS-10 | SMS delivery, identity proof and border precision with anti-spoofing each require vendor evidence. Needs attorney |
| PLAY-04 | Physical distance and visual acuity require a device and reader |
| PLAY-15 | Physical one-thumb comfort requires a real grip |
| OPS-09 | No backup or independent restore environment supplied |
| OPS-10 | No deployment or production monitoring drill available in scope |
| BRAND-04 | No distinctive copied passage identified in sample. Independent authorship of all wording cannot be established from commit history |
| BRAND-08 | No corresponding editor screen in the public samples reviewed |

### Final comparison with local/all-latest

Metadata and diff summary only. The local integration tip `efea4fab5ecf0c5d07d5d67848d2e3895569fbbd` adds four commits relative to the audited baseline. `git diff --shortstat ef729ec..local/all-latest` reports 15 files, 159 insertions and 32 deletions. None of these additions is covered by the audit.

- `07f5b19` adds the Blue Crevasse Glacier lobby background. `15fa73c` extends it across screens and behind the table, including backdrop art, weather, shared components and palette work.
- `fa06486` limits the wallet history presentation to money entering or leaving the app. The delta includes the mobile wallet, server interface, wallet views, types, documentation and tests.
- `efea4fa` merges the wallet history work into the integration branch.
