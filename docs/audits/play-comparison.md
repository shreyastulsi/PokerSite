Audited SHA `ef729ec9ae999c65c2750ed14ae6af6752f0992b`

# What a regular player sees

[Local timing, methods and scorecard](runs/2026-12-16-play.md) · [Screen captures](runs/shots/)

Polar observations are first-hand simulator checks or code paths identified in the run. **Every linked competitor cell is public material**, read during this audit. No external account, game, deposit or live session. Testing was limited to local play money. A dash means the sources reviewed did not establish the feature. It says nothing about availability. Help can vary by client, region and game type. No competitor speed was measured.

| Feature | Polar | Pure Poker | Poker Now | GGPoker | PokerBROS | PokerStars | Gap | What a player would notice |
|---|---|---|---|---|---|---|---|---|
| Bet sizing | Presets, track and decimal entry | — | — | [Suggested amounts][gb] | — | [Blind-step slider settings][ps] | Entry and confirmation can disagree | A typed 40¢ became a 66¢ decision |
| Pre-actions | Fixed-price Call, persistent Fold | — | — | [Range-based auto-fold, different scope][gz] | — | — | A price change can leave an old choice live | No chance to rethink the fold |
| Timer and bank | Ring solo, seconds in split | [+30 s control][pu] | [Reserve time][pn] | [Bank cards][gf] | [Automatic bank option][pb] | [Cash clock][pt] | Precision changes with layout | A solo player has to estimate seconds |
| Stack and pot | BB toggle, mixed units in split | [Pot above board, stacks under names][pu] | — | [BB or currency][gc] | — | [Tap to change stack units][pd] | Some amounts stay in dollars | Comparing stacks to price takes arithmetic |
| Cards | Large solo ranks, four suit colours | [Solid suit-colour faces][pu] | — | [Deck faces and backs][gd] | [Card settings][pb] | [Four-colour deck][pc] | Small overlapping Omaha fan | Inner suits take a second look |
| Multiple tables | Split or automatic focus | [Three game tabs with cards][pu] | — | [Highlights urgent tables][gm] | — | [Up to four on web][pm] | Focus can shift under the finger | A menu can open on the incoming game |
| History and replay | Menu leads to all hands | — | [Replay and export][pn] | [Ongoing history][gf] | — | [Graphical playback][pr] | Last hand mixed with other tables | Finding a recent pot takes attention away from play |
| All-in | Winnings and short labels | [Seat label and chip tower][pu] | — | [Multiple runouts][gf] | [Optional insurance][pb] | [All-in board option][ptw] | Identification can disappear on departure | A result can say “Winner wins” |
| Run twice | Once or twice, server deadline | — | [Agreement required][pnt] | [Multiple runs][gf] | [One to three][pb] | [Player preference][ptw] | Choice has a hidden deadline | It is hard to know how long to decide |
| Straddle and bomb pots | Table option, switch and frequency | — | [Both, plus double board][pn] | — | — | — | Rules are in the menu | It takes a trip away from the felt to check the cadence |
| Sit out and rebuy | Menu, return button and Add chips | — | — | — | [Top-up slider][pb] | [Automatic replenishment][pa] | Returning and funding are separate paths | At zero chips it takes another search |
| Chat and reactions | Reactions float above controls, chat covers them | [Table chat][pu] | [Video and voice][pn] | [Chat and voice messages][gf] | — | — | Opening chat hides the decision | A close tap comes before the bet |
| Table customisation | Light, dark, weather and motion | — | — | [Felt and decks][gd] | [Per-game theme and buttons][pb] | [Felt and cards][pc] | Visibility settings are spread across screens | Harder to tune the compact layout independently |
| Speed | Timed windows in run, 4 s base pause | — | [Host can pause and choose restart][pn] | — | — | [Fast fold in pool format][pz] | Fold and showdown have different dwell times | Fast folds expose the wait, complex results can still vanish too soon |

## Ten changes ranked by expected impact in regular play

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

[pu]: https://apps.apple.com/us/app/pure-poker-mahjong/id6741335064
[pn]: https://www.pokernow.com/?trk=public_post-text
[pnt]: https://www.pokernow.com/blog/what-is-the-run-it-twice-feature
[pb]: https://pokerbros.net/en/faq
[gb]: https://pt-br.help.ggpoker.com/en-US/article/Smart-Betting---Frequently-Asked-Questions
[gf]: https://pt-br.help.ggpoker.com/en-US/categories/Poker/Features
[gc]: https://help.ggpoker.com/article/Moeda-de-Fichas-1717473584790
[gd]: https://help.ggpoker.com/bs/article/Sto-Funkcije-i-Pode%C5%A1avanja---%C4%8Cesto-Postavljana-Pitanja-bs
[gm]: https://pt-br.help.ggpoker.com/en-US/article/What-is-the-Smart-Focus-option-on-the-GGPoker-mobile-app
[ps]: https://www.pokerstars.com/is/help/articles/bet-slider-options/11042/?ooac=1
[pt]: https://www.pokerstars.com/help/articles/ring-time-ma/220419/?modal=%2Faccount%2Fice%2Fchallenges
[pd]: https://www.pokerstars.com/help/articles/show-stacks-bb/186481/?modal=%2Faccount%2Fice%2Fchallenges
[pc]: https://www.pokerstars.com/help/articles/table-appearance-feature/232149/
[pr]: https://www.pokerstars.com/help/articles/replay-feature/
[ptw]: https://www.pokerstars.com/help/articles/run-it-twice-new/15582/
[pa]: https://www.pokerstars.com/help/articles/auto-rebuy/42445/
[gz]: https://help.ggpoker.com/article/Auto-Fold---Frequently-Asked-Questions
[pz]: https://www.pokerstars.com/poker/zoom/?siteId=ae4af851-27e4-4a7b-b240-fd7eed084f55
[pm]: https://www.pokerstars.com/poker/learn/news/pokerstars-release-notes-2026/
