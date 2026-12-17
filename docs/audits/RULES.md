Audited SHA `ef729ec9ae999c65c2750ed14ae6af6752f0992b`

# RULES

| ID | Claim | Verification | Evidence | Severity | Gate |
|---|---|---|---|---|---|
| RULES-01 | First, clockwise, dead, heads-up and restart button and blinds follow choices 38–43 over 400 sessions | packages/engine/test/table.test.ts + packages/engine/test/blinds.test.ts | Position examples and sample size | High | G1 |
| RULES-02 | New-player entry in server and engine agrees with both READMEs, sit-out return debt and post-or-wait correct | packages/engine/test/table.test.ts + apps/server/src/tables/manager.ts | Which rule wins | Medium | G1 |
| RULES-03 | Antes and short live/dead posts follow choices 12–17 and 19 | packages/engine/test/blinds.test.ts | Order and side pot eligibility | High | G1 |
| RULES-04 | UTG-only full straddle with three or more follows choice 18, no heads-up | packages/engine/test/straddle.test.ts | Arm, amount and stack cases | Medium | G1 |
| RULES-05 | Bomb pot trigger and opt-out preserve debts, only ante, game override and one/two boards per 22–25 | packages/engine/test/bombpot.test.ts + apps/server/src/tables/manager.ts | Plan and run-outs | High | G1 |
| RULES-06 | Full minimum and cumulative reopening including checks and short opens per choices 1–5 | packages/engine/test/betting.test.ts | Raise-to totals | High | G1 |
| RULES-07 | Nominal blind, capped calls, legal shoves and uncalled returns precede reveals per 6–10 | packages/engine/test/betting.test.ts + packages/engine/test/pots.test.ts | Cents and events | High | G1 |
| RULES-08 | PLO maximum includes dead money and call, floor and all-in cap | packages/engine/test/potlimit.test.ts | Worked sums | High | G1 |
| RULES-09 | Main, side, uncontested, tied and two-board odd chips follow 10–15 | packages/engine/test/pots.test.ts + packages/engine/test/oracle.ts | Eligibility, board and clockwise split | High | G1 |
| RULES-10 | River aggressor or clockwise order, auto-muck and voluntary show per 31–35 | packages/engine/test/showdown.test.ts | Order and awards | High | G1 |
| RULES-11 | RIT preferences, live seats, single veto, expiry and result per 26–30 including 10s prompt | packages/engine/test/rit.test.ts + apps/server/src/tables/manager.ts | Vote and timeout behavior | High | G1 |
| RULES-12 | Server clock options 10/20/30/45, bank 30 plus 5 per ten capped 60, platform check else fold | packages/engine/test/timeouts.test.ts + apps/server/src/tables/manager.ts | Deadline, refill and expiry | Medium | G2 |
| RULES-13 | Three simultaneous tables maximum, 2/6/9 seats, NLH and PLO, documented stakes include $5/$10 | apps/server/src/config.ts loadConfig + apps/server/test/app/table.test.ts | Allowed list and enforcement | Medium | G1 |
| RULES-14 | Table buy-in 40–200 BB default 100, valid blinds, positive enabled ante and integral straddle and bomb amounts | apps/server/src/config.ts + packages/engine/test/blinds.test.ts + apps/server/src/tables/manager.ts | Limits and rejections | High | G1 |
| RULES-15 | All five-card counts and 7462 strengths, NLH and Omaha exactly two plus three, partial labels and ties correct | packages/engine/test/evaluate.test.ts | Reference totals and samples | High | G1 |
| RULES-16 | Pure deterministic engine, safe cents, typed rejection, immutable JSON roundtrip, legal moves, void restores stacks and final net zero with oracle over 6000 hands and 40 sessions | packages/engine/test/fuzz.test.ts + packages/engine/test/timeouts.test.ts + packages/engine/test/oracle.ts | Invariants and counts | High | G1 |
