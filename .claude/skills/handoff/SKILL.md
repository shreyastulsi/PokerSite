---
name: handoff
description: End-of-session handoff for the two-founder poker app repo. Writes a handoff note, updates this founder's status file, records any decisions made, publishes them to the default branch and refreshes the Google Drive copy, so the other founder's Claude can pick up the context. Use at the end of every working session, before switching tasks, or when asked to "hand off", "wrap up", "save context" or "update the shared context".
argument-hint: "[optional short title for this session]"
---

# Hand off

The reader is the other founder's Claude, starting cold tomorrow. Write for someone who was not in this conversation: full sentences, real file paths, no labels invented during this session.

## 1. Collect

- `H=$(scripts/context.sh whoami)` (if it fails, run `setup-shared-context`).
- What this session actually did: review the conversation, `git status --short --branch`, `git log --oneline @{u}.. 2>/dev/null` or the session's commits, and open PRs for this branch (`gh pr view` if available).
- Decisions made by a founder during the session that are not yet recorded. For each, follow the `decide` skill's file format (write them in step 3; do not publish separately).
- Lasting rules learned ("always run X before Y"). Do not put these in the handoff; mention them and offer `/remember`.

If uncommitted code changes exist, say so and ask whether to commit and push the branch first. A handoff that points at work only on this machine is not a handoff.

## 2. Open the shared copy

```bash
W=$(scripts/context.sh open)
```

All edits below go under `$W/docs/context/`. Do not edit `docs/context/` in the working tree directly.

## 3. Write

**a. Handoff note** — new file `$W/docs/context/handoffs/<YYYY-MM-DD>-<HHMM>-<handle>-<slug>.md`:

```markdown
# <What this session was about>

- **Who / when:** <handle>, <date and time with timezone>
- **Branch / PR:** <branch name, PR link, or "none">

## Done
<What now exists that did not before. Say what was verified and how (tests run, app launched), and what was not verified.>

## Half-finished
<Exact state: what works, what does not, where to resume, the next command to run.>

## Next
<Ordered list. Mark which items are for the other founder.>

## Questions for <other founder's handle>
<Things only they can answer. Omit the section if none.>

## Watch out
<Surprises, dead ends already tried, things that look wrong but are intentional. Omit if none.>
```

Keep it under about 40 lines. Leave out anything the diff or the PR description already says well; link to it instead.

**b. Status file** — rewrite `$W/docs/context/now/<handle>.md` in full (it is a snapshot, not a log):

```markdown
# <handle>

_Updated <date time>_

- **Working on:** <task, issue link, branch>
- **Next:** <what comes after>
- **Blocked on:** <or "nothing">
- **Questions for <other>:** <open ones only; remove answered ones>
- **Do not touch without asking:** <files or areas mid-change, or "nothing">
```

**c. Decisions** — one new file each under `$W/docs/context/decisions/`, in the `decide` skill's format.

**d. Inbox** — delete lines in `$W/docs/context/inbox.md` that this session dealt with.

Never write secrets, keys, personal identity details or player data into any of these.

## 4. Publish

```bash
scripts/context.sh publish "<handle> handoff: <slug>"
```

If it reports a conflict, resolve it in `$W` as the message says and publish again. If the push is refused, tell the user; do not leave it silently local.

## 5. Drive

If Google Drive tools are available and `drive.json` has a `folderId`, follow the `sync-drive` skill. If not, skip and say so.

## 6. Confirm

Tell the user in three or four lines: the handoff file path, decisions recorded, anything not published, and whether Drive was refreshed.
