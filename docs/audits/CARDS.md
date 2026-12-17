Audited SHA `ef729ec9ae999c65c2750ed14ae6af6752f0992b`

# CARDS

| ID | Claim | Verification | Evidence | Severity | Gate |
|---|---|---|---|---|---|
| CARDS-01 | Crypto randomInt drives Fisher-Yates with bounds 52 through 2, invalid source refused, no Math.random in deal | packages/engine/test/cards.test.ts + packages/engine/src/cards.ts shuffleDeck + apps/server/src/tables/manager.ts | Source and bounds | Blocker | G1 |
| CARDS-02 | Exactly 52 distinct valid cards, index roundtrip, fixed top, clockwise one at a time, no burns or duplicate cards | packages/engine/test/cards.test.ts + packages/engine/test/blinds.test.ts + apps/bots/src/monitor.ts | Validation and observed deal assertions | High | G1 |
| CARDS-03 | HandState, raw events, private preferences and undealt deck stay out of client payloads and logs | apps/server/src/tables/manager.ts + apps/server/src/gateway.ts + apps/server/src/http.ts | Egress and logging inventory | Blocker | G1 |
| CARDS-04 | Snapshots, reconnects, updates and events use viewFor or redactEvents for the actual viewer | apps/server/src/tables/manager.ts + apps/server/src/gateway.ts | Every send path | Blocker | G1 |
| CARDS-05 | Only actor sees legal actions, private labels and own choices, no other RIT answers | packages/engine/test/view.test.ts + packages/engine/src/view.ts | Owner vs spectator | High | G1 |
| CARDS-06 | Watchers, previews and visible feed tiles get only public shows, group restrictions enforced | apps/mobile/src/lib/liveTable.ts + apps/mobile/src/components/social/GameTile.tsx + apps/server/src/tables/manager.ts | Subscription and membership boundary | Blocker | G1 |
| CARDS-07 | Folded and mucked cards hidden in result and events until voluntary show, all-in shows only after betting closes | packages/engine/test/showdown.test.ts + packages/engine/test/view.test.ts | Reveal timing and result | High | G1 |
| CARDS-08 | Second run uses only common prefix then fresh cards after board zero, double bomb alternates, no early release | packages/engine/test/rit.test.ts + packages/engine/test/bombpot.test.ts + packages/engine/test/leaks.ts | Sequence and hidden state | High | G1 |
| CARDS-09 | Fingerprint before deal, deck_reveal retained privately and never sent, isolated encrypted custody assessed | apps/server/src/tables/manager.ts + apps/server/src/app/history.ts | Commit and release point | High | G1 |
| CARDS-10 | History restricted to entitled viewer with redacted events and results | apps/server/test/app/api.test.ts + apps/server/src/app/history.ts | Seat mapping and response fields | High | G1 |
| CARDS-11 | Shared hands and stories freeze only author and public shows, outsider or anonymous sees anonymous BB only, hide-name and dollar switches honored | apps/server/test/app/snapshot.test.ts + apps/server/test/app/posted-hands.test.ts + apps/server/src/app/snapshot.ts | Sample count and access cases | High | G1 |
| CARDS-12 | Replay odds and five-card highlights use received cards only, match engine rankings and cannot affect payouts | apps/mobile/src/lib/handOdds.ts + apps/mobile/test/hand-odds.test.ts + apps/mobile/test/showdown.test.ts | Inputs and cross-checks | Medium | G1 |
| CARDS-13 | Leak assertions cover serialized views and log at every step including Omaha and RIT, both bot and engine checks match claims | packages/engine/test/fuzz.test.ts + packages/engine/test/view.test.ts + packages/engine/test/leaks.ts + apps/bots/src/monitor.ts | Variants and actual assertions | High | G1 |
| CARDS-14 | Practice players see ordinary client offers only and choose without cards | apps/bots/test/brain.test.ts + apps/bots/src/brain.ts | Decision inputs | Medium | G2 |
