---
name: catchup
description: Start-of-session briefing for the two-founder poker app repo. Reads the shared notes, the other founder's latest handoffs, recent decisions, new commits, open pull requests and issues, and the Google Drive inbox, then summarizes what changed and what to do next. Use at the start of every working session, or when asked "what did my cofounder do", "catch me up", or "where are we".
argument-hint: "[days to look back, default 7]"
---

# Catch up

Goal: in under a minute of reading, the user knows what changed since they last worked, what the other founder is doing, and what to pick up.

## Gather

1. `scripts/context.sh whoami`. If it fails, run the `setup-shared-context` skill first.
2. `scripts/context.sh read <days>` (default 7; use the argument if given). This prints both founders' status files, handoff notes, decision titles, the inbox and recent commits, all from the default branch.
3. If `gh` works:
   - `gh pr list --state open --json number,title,author,headRefName,updatedAt,reviewDecision,isDraft`
   - `gh issue list --state open --limit 30 --json number,title,assignees,labels,updatedAt`
4. If Google Drive tools are available and `docs/context/drive.json` has an `inboxDocId`: follow the "Pull the inbox" section of the `sync-drive` skill, which decides what is new and imports it.
5. Local state: `git status --short --branch`, and whether the current branch is behind the default branch.
6. For any decision whose title bears on today's likely work, read the file, not just the title.

Read handoff notes written by the other founder in full. Skim your own.

## Brief

Reply in this shape, short, no filler:

- **Since you were last here** — what the other founder did and decided. Link files and PRs.
- **Waiting on you** — questions addressed to this user in the other founder's `now` file or handoffs, PRs awaiting their review, inbox items.
- **Your open threads** — what this user's last handoff said was half-finished or next.
- **Heads-up** — overlaps (both people in the same area), a decision that changes this user's plan, a stale branch, anything that disagrees with `CLAUDE.md`.
- **Suggested next step** — one recommendation.

If something in the notes conflicts with what the code or the planning docs say, point it out instead of picking one silently.

Do not change any files during catch-up except the inbox import in step 4.
