---
name: remember
description: Turn a lasting lesson, convention or correction into a change to the right CLAUDE.md so both founders' Claudes follow it from now on. Use when the user says "remember this", "from now on", "always/never do X in this repo", when the same correction has been given twice, or after a decision that changes the stack or a standing rule.
argument-hint: "<the rule or fact to remember>"
---

# Remember

`CLAUDE.md` steers both founders' Claudes, so changes go through a pull request the other founder sees. Do not publish it through `scripts/context.sh`.

1. **Does it belong?** It belongs if it would change what Claude does in future sessions for both people: a command, a convention, a boundary, a non-obvious fact about the codebase. It does not belong if it is status ("X is half done": use `/handoff`), a one-off choice with reasoning (use `/decide`), a personal preference of one founder (their own `CLAUDE.local.md`), or something Claude would do correctly anyway.

2. **Where.** The most specific folder that the rule applies to. A rule about the game server goes in that folder's `CLAUDE.md`, creating it if needed. Only project-wide rules go in the root file.

3. **Write it.** One or two lines, with the reason, in the existing section it fits. Edit or replace a line that it contradicts rather than adding a second rule. If the root file passes roughly 100 lines, move area-specific content down into folder files in the same change.

4. **Ship it.** If a task branch is open and the rule relates to that work, commit it there so it travels with the PR. Otherwise:

```bash
git switch -c "$(scripts/context.sh whoami)/claude-md-<slug>" origin/<default-branch>
# edit, then
git commit -am "docs: CLAUDE.md - <rule in a few words>"
git push -u origin HEAD
gh pr create --fill
```

5. Tell the user the line added, the file, and the PR link. Mention it in the next handoff under "Watch out" so the other founder knows the rules changed.

Never put secrets or credentials in any `CLAUDE.md`.
