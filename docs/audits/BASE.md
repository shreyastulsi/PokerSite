Audited SHA `ef729ec9ae999c65c2750ed14ae6af6752f0992b`

# BASE

| ID | Claim | Verification | Evidence | Severity | Gate |
|---|---|---|---|---|---|
| BASE-01 | Clean dependency install with supported Node and unchanged tracked inputs | node -v && npm -v && npm install && git diff --stat -- package-lock.json | Versions and exit | High | G1 |
| BASE-02 | All configured workspaces typecheck | npm run typecheck | Scripts and errors | High | G1 |
| BASE-03 | Engine suite passes | npm test | packages/engine count and exit | High | G1 |
| BASE-04 | Bot suite including private 60-hand check passes | npm test | apps/bots count and assertion | High | G1 |
| BASE-05 | Client tests pass | npm test | apps/mobile count | High | G1 |
| BASE-06 | Server tests pass on embedded DB | npm test | apps/server count and exclusions | High | G1 |
| BASE-07 | Protocol tests run if configured | npm test | packages/protocol/package.json script and count | Medium | G1 |
| BASE-08 | Mobile lint is clean | npm run lint -w @poker/mobile | Warning and error totals | Medium | G1 |
| BASE-09 | Default robot check completes on throwaway DB | npm run bots:check | Hands, tables and checks | High | G1 |
| BASE-10 | Dependency audit reports zero issues | npm audit | Severity counts and exit only | High | G2 |
