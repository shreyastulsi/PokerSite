---
name: decide
description: Record a project decision and its reasoning in the shared decision log so the other founder and their Claude know what was decided and why. Use when a founder settles a choice (technology, product rule, legal approach, process), when asked to "log this decision" or "write an ADR", or when reversing an earlier decision.
argument-hint: "<the decision, in a sentence>"
---

# Record a decision

Only record what a founder actually decided. If Claude recommended something and the user has not agreed, it is a proposal: put it in the handoff note as a question instead.

1. Check for an earlier decision on the same subject: `scripts/context.sh read 365` lists decision titles; read any that overlap. If this one reverses or narrows an earlier one, say so in both files.
2. `W=$(scripts/context.sh open)`
3. Create `$W/docs/context/decisions/<YYYY-MM-DD>-<short-slug>.md`:

```markdown
# <The decision, as a statement: "Use X for Y">

- **Date:** <YYYY-MM-DD>
- **Decided by:** <handle(s)>
- **Status:** decided | needs the other founder's agreement | replaced by <file>
- **Area:** technical | legal | product | outreach | funding | process

## Why
<The reasons that carried it, in two to six sentences. Cite the planning doc or source relied on.>

## Options rejected
<Each alternative and the specific reason it lost.>

## What this changes
<Files, plans or habits that must follow. Anything the other founder has to do.>

## Revisit if
<The fact that would reopen this, or "not expected".>
```

4. If the decision is by one founder but binds both (stack, money handling, legal posture, anything in `CLAUDE.md`), set status to "needs the other founder's agreement" and add a question to this founder's `now` file.
5. If an earlier decision is replaced, edit that file's status line to `replaced by <new file>`.
6. `scripts/context.sh publish "decision: <slug>"` (skip if running inside `/handoff`, which publishes once at the end).
7. If the decision changes a standing rule or the stack, offer `/remember` so `CLAUDE.md` is updated by pull request.
