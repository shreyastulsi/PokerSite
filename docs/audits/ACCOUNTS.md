Audited SHA `ef729ec9ae999c65c2750ed14ae6af6752f0992b`

# ACCOUNTS

| ID | Claim | Verification | Evidence | Severity | Gate |
|---|---|---|---|---|---|
| ACCOUNTS-01 | Codes expire, consumed once, production caps both phone and IP at five per ten minutes, dev default 200 | apps/server/test/app/sign-in-limit.test.ts + apps/server/src/app/accounts.ts | Boundary assertions | High | G1 |
| ACCOUNTS-02 | Normalized phones stored as peppered hashes, no raw phone in responses or logs | apps/server/src/app/accounts.ts + apps/server/src/http.ts | Storage and projection | High | G1 |
| ACCOUNTS-03 | Fresh session tokens required for protected HTTP, expired and revoked sessions refused | apps/server/src/app/accounts.ts + apps/server/test/app/api.test.ts | Issuance and lookup | High | G1 |
| ACCOUNTS-04 | Socket authenticates before subscriptions and actions and respects suspension | apps/server/src/gateway.ts + apps/server/test/app/table.test.ts | Session lifecycle | High | G1 |
| ACCOUNTS-05 | Production missing either secret refuses startup and dev code response is disabled | apps/server/src/config.ts loadConfig + apps/server/src/app/accounts.ts | Local config matrix | High | G1 |
| ACCOUNTS-06 | Production excludes declared location and dev friendship setup, admin actions authenticated and console exposes no secrets | apps/server/src/http.ts + apps/server/src/admin-page.ts + apps/server/test/app/social.test.ts | Page vs API guards | High | G1 |
| ACCOUNTS-07 | DOB, identity fail/review stand-in and action eligibility follow documented gates (needs attorney) | apps/server/src/adapters.ts + apps/server/src/app/accounts.ts + apps/server/test/app/cashier.test.ts | Age and status branches | High | G3 |
| ACCOUNTS-08 | Declared or nearest-centre stand-in, WA seed, state switches, 12h freshness and disabled-state refusal (needs attorney) | apps/server/src/adapters.ts + apps/server/test/app/api.test.ts + apps/server/src/config.ts | State and age checks | High | G2 |
| ACCOUNTS-09 | Forwarded addresses trusted only by opt-in and CORS origins restricted | apps/server/src/config.ts loadConfig + apps/server/src/http.ts | Defaults and headers | Medium | G2 |
| ACCOUNTS-10 | SMS, identity and border/anti-spoof vendors verified (needs attorney) | apps/server/src/adapters.ts | Per-vendor availability | High | G3 |
