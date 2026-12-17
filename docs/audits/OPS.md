Audited SHA `ef729ec9ae999c65c2750ed14ae6af6752f0992b`

# OPS

| ID | Claim | Verification | Evidence | Severity | Gate |
|---|---|---|---|---|---|
| OPS-01 | Restart mid-hand voids and restores escrow exactly once | apps/server/src/start.ts startServer + apps/server/src/tables/manager.ts → local stop and reopen | Balances and open seats | High | G2 |
| OPS-02 | Dropped connection grace 60s, sit-out 600s and rebuy 60s enforced | apps/server/src/tables/manager.ts + apps/server/test/app/table.test.ts | Timers | Medium | G2 |
| OPS-03 | Thousand-hand check completes | BOTS_HANDS=1000 npm run bots:check | Hands and totals | High | G2 |
| OPS-04 | No stalled table, refused offered move or server error | apps/bots/src/monitor.ts + apps/bots/src/check.ts | Watchdog and errors | High | G2 |
| OPS-05 | Default pause 4s plus reveal 1s and 1.1s per runout street, practice timings match published ranges | apps/server/test/app/run-out.test.ts + apps/bots/test/pace.test.ts | Timing assertions | Medium | G2 |
| OPS-06 | Migrations work from empty and twice, preserve old shares | apps/server/test/db/migrate.test.ts + apps/server/test/app/social-migration.test.ts | Applied and skipped | High | G2 |
| OPS-07 | Logs omit cards, credentials and player data | apps/server/src/main.ts + apps/server/src/gateway.ts + apps/server/src/tables/manager.ts | Logging sinks | High | G2 |
| OPS-08 | Invalid socket messages refused without losing healthy connection | apps/server/src/gateway.ts + apps/server/test/app/table.test.ts | Validation and follow-up | Medium | G2 |
| OPS-09 | Backup and restore demonstrated | apps/server/src/db/pg.ts + apps/server/README.md | Restore drill | High | G3 |
| OPS-10 | Monitoring and deployment proven | apps/server/src/main.ts + apps/server/README.md | Alert and release evidence | High | G2 |
