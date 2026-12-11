# Poker app (working title: TBD)

A mobile-first, real-money, no-rake social poker app for the US, modelled on Pure Poker and intended to beat it on gameplay, UI and marketing. iOS first; web and Android later. Two founders build it, each working with their own Claude.

**Stage: scoping.** No application code exists yet. The plans live in `planning-docs/`.

## How the two of us stay in sync

Claude conversations are private to each person, so the repo is the shared memory. Anything the other person needs to know must end up in a committed file.

| When | Run | What it does |
|---|---|---|
| Start of every session | `/catchup` | Reads the shared notes, recent commits, open PRs and the Drive inbox, then briefs you |
| Before starting a piece of work | `/start-task` | Checks nobody else is on it, makes the issue and branch |
| Whenever something is decided | `/decide` | Records the decision and the reasoning |
| When Claude learns a lasting rule | `/remember` | Proposes a change to the right `CLAUDE.md` |
| End of every session | `/handoff` | Writes the handoff note, updates your status, publishes, syncs Drive |
| After adding notes in Drive, or to refresh it | `/sync-drive` | Imports the Drive inbox, rewrites the live status doc, republishes changed planning docs |
| Once per person, per machine | `/setup-shared-context` | Sets your handle and checks GitHub and Drive access |

If a session is about to end and `/handoff` has not been run, offer to run it.

## Where things live

- `planning-docs/` — the scoping research and step-by-step plans (`technical/`, `non-technical/legal`, `outreach`, `funding`).
- `docs/context/` — the shared notes. See `docs/context/README.md`. Written only through `scripts/context.sh`, which puts them straight on the default branch.
- `research_notes/` — raw sourced research behind the planning docs.
- `.claude/skills/` — the shared workflows above. Change them by pull request.

## Rules

- Code, `planning-docs/`, `CLAUDE.md` files and `.claude/` change through a branch and a pull request that the other person sees. Only `docs/context/` goes straight to the default branch.
- One task, one branch, one small pull request. Branch names: `<handle>/<issue-number>-<short-slug>` (leave the number out when there is no issue).
- Anything touching money, card shuffling and randomization, hole-card visibility, login, identity checks or location checks needs tests and the other founder's review before merge. Say so in the PR description.
- Never commit secrets, API keys, personal identity documents or player data. Never paste them into `CLAUDE.md`, handoff notes or Drive.
- The legal docs are research to take to a gaming attorney, not legal advice. Do not present a legal conclusion as settled; cite the doc and its confidence level.
- Do not record a decision as made unless a founder made it. Proposals go in the handoff note as open questions.
- Keep this file short. Area-specific guidance belongs in a `CLAUDE.md` inside that folder.

## Stack

Not chosen yet. The recommendation and its alternatives are in `planning-docs/technical/`. Once a founder decides, record it with `/decide` and replace this section with the chosen stack and the build, test and run commands.
