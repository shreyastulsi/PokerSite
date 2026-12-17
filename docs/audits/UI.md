Audited SHA `ef729ec9ae999c65c2750ed14ae6af6752f0992b`

# UI

| ID | Claim | Verification | Evidence | Severity | Gate |
|---|---|---|---|---|---|
| UI-01 | All mobile colors from palettes, no screen hex | git grep -nE '#[0-9a-fA-F]{3,8}&#124;rgba?[(]' -- apps/mobile/src | Exceptions by file | Medium | G2 |
| UI-02 | No green text and both palettes legible | apps/mobile/test/theme.test.ts + apps/mobile/src/palettes.ts + Appearance → both | Contrast and captures | Medium | G2 |
| UI-03 | No visible bot or robot labels with fresh fixtures | apps/bots/src/tables.ts + Home → Social → table | Copy and image | Medium | G2 |
| UI-04 | Off-turn Raise grey, no automatic bet, disabled when folded or all-in | apps/mobile/src/components/table/Controls.tsx → wait then act | Offer and actual action | High | G1 |
| UI-05 | Kept Fold/Check/Call toggles and expires on changed bet or street, Check/Fold revalidates, no tap race | apps/mobile/test/pre-action.test.ts + apps/mobile/src/lib/preAction.ts resolve | Changed price and real offer | High | G1 |
| UI-06 | Min/half/three-quarter/pot/all-in, typed and BB steps bounded, PLO hides shove and send amount exact, stale sizing closes | apps/mobile/test/bet-sizing.test.ts + Raise → Back → send | Amount and stale cases | High | G1 |
| UI-07 | Two and three tables route every tap to correct hand, keep independent sizing, respect 600ms swap and open sheet | apps/mobile/test/multi-table.test.ts + apps/mobile/src/components/table/MultiTable.tsx → Add table | Routing and swap shots | High | G1 |
| UI-08 | Leave first in menu and amount equals cash-out | apps/mobile/src/app/table/[id].tsx → menu → Leave | Displayed and credited totals | Medium | G2 |
| UI-09 | Pot and board clear, dock fixed and text unclipped at 390pt in both themes | apps/mobile/src/components/table/Felt.tsx → open sizes and split tables | 390pt images | Medium | G2 |
| UI-10 | Reduced motion defaults, weather switch and Full/Fast/Off, split winner and board highlights before next deal | apps/mobile/src/lib/showdown.ts + Appearance → table menu | Theme and motion evidence | Medium | G2 |
| UI-11 | Walkthrough signup → wallet → grant → join → play → raise → leave restores balance net of hand | apps/mobile/src/app/(main)/wallet.tsx → apps/mobile/src/app/table/[id].tsx | Step captures and totals | High | G2 |
| UI-12 | Walkthrough friend preview → watch → share played hand to story → block | apps/mobile/src/app/(main)/social.tsx → apps/mobile/src/components/ShareHandSheet.tsx → profile | Screens and visibility | Medium | G2 |
