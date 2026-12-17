Audited SHA `ef729ec9ae999c65c2750ed14ae6af6752f0992b`

# PLAY

| ID | Claim | Verification | Evidence | Severity | Gate |
|---|---|---|---|---|---|
| PLAY-01 | Complete 60+ personal NLH/PLO hands single and dual in both themes with practice players | npm run bots + apps/mobile/src/app/table/[id].tsx → seat → leave | Hands by mode, open to deal, interdeal and hands/hour | Medium | G2 |
| PLAY-02 | Fold and call quick and unambiguous | apps/mobile/src/components/table/Controls.tsx → Fold then Call next offer | Stopwatch seconds and taps | Medium | G2 |
| PLAY-03 | Pot, typed raise and all-in quick, slider and presets send exact intended amounts | apps/mobile/src/lib/betSizing.ts → Raise → each size → confirm | Seconds, taps and paid amounts | Medium | G2 |
| PLAY-04 | Ranks and suits readable at arm’s length | apps/mobile/src/components/PlayingCard.tsx → NLH and PLO | Distance and theme | Medium | G2 |
| PLAY-05 | Turn and remaining time clear at a glance | apps/mobile/src/components/table/Felt.tsx → wait for bank | Clock cues | Medium | G2 |
| PLAY-06 | Pot, bets and stacks readable with BB option | apps/mobile/src/app/table/[id].tsx → menu → display | Units and legibility | Medium | G2 |
| PLAY-07 | Mistap cannot fold or shove accidentally | apps/mobile/src/components/table/Controls.tsx → free check and shove | Safeguards | High | G2 |
| PLAY-08 | Pre-actions cancel at changed price | apps/mobile/src/lib/preAction.ts → keep then face raise | Tick and cancellation | Medium | G2 |
| PLAY-09 | Missed action easy to reconstruct | apps/mobile/src/app/table/[id].tsx → look away then return | Action trace | Medium | G2 |
| PLAY-10 | All-in and showdown show winner, hand and amount | apps/mobile/src/lib/showdown.ts → all-in runout | Sequence and payout | Medium | G2 |
| PLAY-11 | Sit out, return, top up and rebuy easy to find | apps/mobile/src/app/table/[id].tsx → menu and bust | Discovery | Medium | G2 |
| PLAY-12 | RIT and straddle prompts clear and fairly timed | apps/mobile/src/app/table/[id].tsx → Action Only | Prompt seconds | Medium | G2 |
| PLAY-13 | Chat and reactions leave buttons clear | apps/mobile/src/components/table/Felt.tsx → react while acting | Overlap | Medium | G2 |
| PLAY-14 | Last hand review reachable | apps/mobile/src/components/replay/Replayer.tsx → replay from table | Path | Medium | G2 |
| PLAY-15 | One-thumb reach comfortable | apps/mobile/src/components/table/Controls.tsx → size and confirm | Reach | Medium | G2 |
| PLAY-16 | Dual play avoids missed turns | apps/mobile/src/components/table/MultiTable.tsx → concurrent turns | Timeout count | Medium | G2 |
| PLAY-17 | Sound and vibration signal turn | apps/mobile/src/app/table/[id].tsx → wait for turn | Audio and device evidence | Medium | G2 |
| PLAY-18 | Drop recovers seat and clock | apps/mobile/src/app/table/[id].tsx → reconnect | Before and after | Medium | G2 |
| PLAY-19 | Fourteen features compared across five products using public or free evidence, ten original recommendations ranked | apps/mobile/src/components/table/Controls.tsx + public help and listings → play-comparison.md | Links, source type, gap and player impact | Medium | G2 |
