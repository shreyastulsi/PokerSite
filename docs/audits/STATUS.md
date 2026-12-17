Audited SHA `ef729ec9ae999c65c2750ed14ae6af6752f0992b`

# Audit status

| Area | Pass | Fail | Blocked | Not run | N⁄A |
|---|---|---|---|---|---|
| [BASE](BASE.md) | 7 | 3 | 0 | 0 | 0 |
| [MONEY](MONEY.md) | 0 | 0 | 0 | 20 | 0 |
| [CARDS](CARDS.md) | 0 | 0 | 0 | 14 | 0 |
| [RULES](RULES.md) | 0 | 0 | 0 | 16 | 0 |
| [ACCOUNTS](ACCOUNTS.md) | 0 | 0 | 0 | 10 | 0 |
| [SOCIAL](SOCIAL.md) | 0 | 0 | 0 | 13 | 0 |
| [UI](UI.md) | 0 | 0 | 0 | 12 | 0 |
| [PLAY](PLAY.md) | 0 | 0 | 0 | 19 | 0 |
| [OPS](OPS.md) | 0 | 0 | 0 | 10 | 0 |
| [BRAND](BRAND.md) | 0 | 0 | 0 | 10 | 0 |
| [PROCESS](PROCESS.md) | 0 | 0 | 0 | 10 | 0 |

## Open findings

| ID | Severity | Finding |
|---|---|---|
| BASE-06 | High | Default parallelism timed out. Full suite blocked by money-enabled fixtures |
| BASE-08 | Medium | 210 errors and 10 warnings after resolver retry |
| BASE-10 | High | Six moderate dependency findings |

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
| MONEY-01 | Not run |  |  |  |
| MONEY-02 | Not run |  |  |  |
| MONEY-03 | Not run |  |  |  |
| MONEY-04 | Not run |  |  |  |
| MONEY-05 | Not run |  |  |  |
| MONEY-06 | Not run |  |  |  |
| MONEY-07 | Not run |  |  |  |
| MONEY-08 | Not run |  |  |  |
| MONEY-09 | Not run |  |  |  |
| MONEY-10 | Not run |  |  |  |
| MONEY-11 | Not run |  |  |  |
| MONEY-12 | Not run |  |  |  |
| MONEY-13 | Not run |  |  |  |
| MONEY-14 | Not run |  |  |  |
| MONEY-15 | Not run |  |  |  |
| MONEY-16 | Not run |  |  |  |
| MONEY-17 | Not run |  |  |  |
| MONEY-18 | Not run |  |  |  |
| MONEY-19 | Not run |  |  |  |
| MONEY-20 | Not run |  |  |  |

## CARDS

| ID | Status | Run | Evidence | Finding or dependency |
|---|---|---|---|---|
| CARDS-01 | Not run |  |  |  |
| CARDS-02 | Not run |  |  |  |
| CARDS-03 | Not run |  |  |  |
| CARDS-04 | Not run |  |  |  |
| CARDS-05 | Not run |  |  |  |
| CARDS-06 | Not run |  |  |  |
| CARDS-07 | Not run |  |  |  |
| CARDS-08 | Not run |  |  |  |
| CARDS-09 | Not run |  |  |  |
| CARDS-10 | Not run |  |  |  |
| CARDS-11 | Not run |  |  |  |
| CARDS-12 | Not run |  |  |  |
| CARDS-13 | Not run |  |  |  |
| CARDS-14 | Not run |  |  |  |

## RULES

| ID | Status | Run | Evidence | Finding or dependency |
|---|---|---|---|---|
| RULES-01 | Not run |  |  |  |
| RULES-02 | Not run |  |  |  |
| RULES-03 | Not run |  |  |  |
| RULES-04 | Not run |  |  |  |
| RULES-05 | Not run |  |  |  |
| RULES-06 | Not run |  |  |  |
| RULES-07 | Not run |  |  |  |
| RULES-08 | Not run |  |  |  |
| RULES-09 | Not run |  |  |  |
| RULES-10 | Not run |  |  |  |
| RULES-11 | Not run |  |  |  |
| RULES-12 | Not run |  |  |  |
| RULES-13 | Not run |  |  |  |
| RULES-14 | Not run |  |  |  |
| RULES-15 | Not run |  |  |  |
| RULES-16 | Not run |  |  |  |

## ACCOUNTS

| ID | Status | Run | Evidence | Finding or dependency |
|---|---|---|---|---|
| ACCOUNTS-01 | Not run |  |  |  |
| ACCOUNTS-02 | Not run |  |  |  |
| ACCOUNTS-03 | Not run |  |  |  |
| ACCOUNTS-04 | Not run |  |  |  |
| ACCOUNTS-05 | Not run |  |  |  |
| ACCOUNTS-06 | Not run |  |  |  |
| ACCOUNTS-07 | Not run |  |  |  |
| ACCOUNTS-08 | Not run |  |  |  |
| ACCOUNTS-09 | Not run |  |  |  |
| ACCOUNTS-10 | Not run |  |  |  |

## SOCIAL

| ID | Status | Run | Evidence | Finding or dependency |
|---|---|---|---|---|
| SOCIAL-01 | Not run |  |  |  |
| SOCIAL-02 | Not run |  |  |  |
| SOCIAL-03 | Not run |  |  |  |
| SOCIAL-04 | Not run |  |  |  |
| SOCIAL-05 | Not run |  |  |  |
| SOCIAL-06 | Not run |  |  |  |
| SOCIAL-07 | Not run |  |  |  |
| SOCIAL-08 | Not run |  |  |  |
| SOCIAL-09 | Not run |  |  |  |
| SOCIAL-10 | Not run |  |  |  |
| SOCIAL-11 | Not run |  |  |  |
| SOCIAL-12 | Not run |  |  |  |
| SOCIAL-13 | Not run |  |  |  |

## UI

| ID | Status | Run | Evidence | Finding or dependency |
|---|---|---|---|---|
| UI-01 | Not run |  |  |  |
| UI-02 | Not run |  |  |  |
| UI-03 | Not run |  |  |  |
| UI-04 | Not run |  |  |  |
| UI-05 | Not run |  |  |  |
| UI-06 | Not run |  |  |  |
| UI-07 | Not run |  |  |  |
| UI-08 | Not run |  |  |  |
| UI-09 | Not run |  |  |  |
| UI-10 | Not run |  |  |  |
| UI-11 | Not run |  |  |  |
| UI-12 | Not run |  |  |  |

## PLAY

| ID | Status | Run | Evidence | Finding or dependency |
|---|---|---|---|---|
| PLAY-01 | Not run |  |  |  |
| PLAY-02 | Not run |  |  |  |
| PLAY-03 | Not run |  |  |  |
| PLAY-04 | Not run |  |  |  |
| PLAY-05 | Not run |  |  |  |
| PLAY-06 | Not run |  |  |  |
| PLAY-07 | Not run |  |  |  |
| PLAY-08 | Not run |  |  |  |
| PLAY-09 | Not run |  |  |  |
| PLAY-10 | Not run |  |  |  |
| PLAY-11 | Not run |  |  |  |
| PLAY-12 | Not run |  |  |  |
| PLAY-13 | Not run |  |  |  |
| PLAY-14 | Not run |  |  |  |
| PLAY-15 | Not run |  |  |  |
| PLAY-16 | Not run |  |  |  |
| PLAY-17 | Not run |  |  |  |
| PLAY-18 | Not run |  |  |  |
| PLAY-19 | Not run |  |  |  |

## OPS

| ID | Status | Run | Evidence | Finding or dependency |
|---|---|---|---|---|
| OPS-01 | Not run |  |  |  |
| OPS-02 | Not run |  |  |  |
| OPS-03 | Not run |  |  |  |
| OPS-04 | Not run |  |  |  |
| OPS-05 | Not run |  |  |  |
| OPS-06 | Not run |  |  |  |
| OPS-07 | Not run |  |  |  |
| OPS-08 | Not run |  |  |  |
| OPS-09 | Not run |  |  |  |
| OPS-10 | Not run |  |  |  |

## BRAND

| ID | Status | Run | Evidence | Finding or dependency |
|---|---|---|---|---|
| BRAND-01 | Not run |  |  |  |
| BRAND-02 | Not run |  |  |  |
| BRAND-03 | Not run |  |  |  |
| BRAND-04 | Not run |  |  |  |
| BRAND-05 | Not run |  |  |  |
| BRAND-06 | Not run |  |  |  |
| BRAND-07 | Not run |  |  |  |
| BRAND-08 | Not run |  |  |  |
| BRAND-09 | Not run |  |  |  |
| BRAND-10 | Not run |  |  |  |

## PROCESS

| ID | Status | Run | Evidence | Finding or dependency |
|---|---|---|---|---|
| PROCESS-01 | Not run |  |  |  |
| PROCESS-02 | Not run |  |  |  |
| PROCESS-03 | Not run |  |  |  |
| PROCESS-04 | Not run |  |  |  |
| PROCESS-05 | Not run |  |  |  |
| PROCESS-06 | Not run |  |  |  |
| PROCESS-07 | Not run |  |  |  |
| PROCESS-08 | Not run |  |  |  |
| PROCESS-09 | Not run |  |  |  |
| PROCESS-10 | Not run |  |  |  |
