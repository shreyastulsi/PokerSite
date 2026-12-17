Audited SHA `ef729ec9ae999c65c2750ed14ae6af6752f0992b`

# PROCESS

| ID | Claim | Verification | Evidence | Severity | Gate |
|---|---|---|---|---|---|
| PROCESS-01 | Main contains audited application | git ls-tree --name-only origin/main | Tree and ancestry | High | G1 |
| PROCESS-02 | App work has a review PR | CLAUDE.md + gh pr list --state all | PR coverage | High | G1 |
| PROCESS-03 | Branch roles identifiable | git branch -avv + git log --oneline -1 per ref | Work, drafts and mocks | Medium | G1 |
| PROCESS-04 | Wallet and payment changes have tests and Ryan review | CLAUDE.md + git log -- apps/server/src/wallet | Scope and review record | High | G1 |
| PROCESS-05 | Shuffle and visibility changes have tests and Ryan review | CLAUDE.md + git log -- packages/engine | Scope and review record | High | G1 |
| PROCESS-06 | Login, identity and location changes have tests and Ryan review | CLAUDE.md + git log -- apps/server/src/app/accounts.ts | Scope and review record | High | G1 |
| PROCESS-07 | All reachable history free of committed secrets and private player or ID data under documented scan | git rev-list --objects --all + .gitignore | Redacted scan counts and limits | High | G1 |
| PROCESS-08 | Ignore rules exclude local data and credentials | git check-ignore apps/server/data/example .env node_modules/example | Matched paths | Medium | G1 |
| PROCESS-09 | Root README matches implemented features and defaults | README.md vs apps/server/src/config.ts + apps/bots/src/tables.ts | Drift | Medium | G1 |
| PROCESS-10 | Founder guidance describes actual project stage and stack | CLAUDE.md vs package.json | Drift and review rules | Medium | G1 |
