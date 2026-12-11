---
name: start-task
description: Begin a piece of work in the two-founder poker app repo without colliding with the other founder. Checks the shared notes and open pull requests for overlap, creates or claims a GitHub issue, makes a correctly named branch from the latest default branch, and announces the claim. Use before starting any new feature, fix or document.
argument-hint: "<issue number, or a description of the task>"
---

# Start a task

1. **Who and what.** `H=$(scripts/context.sh whoami)`. Work out the task from the argument: an issue number, or a description.

2. **Check for overlap.** Run `scripts/context.sh read 14` and, if `gh` works, `gh pr list --state open` and `gh issue list --state open --json number,title,assignees`. Stop and tell the user if:
   - the other founder's `now` file lists this task, or lists the affected files under "Do not touch without asking";
   - an open PR already changes the same area;
   - the area belongs to the other founder in `docs/context/team.md` (proceeding is fine, but they must review; say so);
   - a recorded decision rules the approach out.

3. **Issue.** If given a description and `gh` works, create an issue with a one-paragraph goal and a short "done when" list, then assign it to this user (`gh issue create --assignee @me`). If given a number, `gh issue edit <n> --add-assignee @me`. Without `gh`, continue, leave the number out of the branch name, and note that no issue was made.

4. **Branch.** From an up-to-date default branch:

```bash
git fetch origin
git switch -c "$H/<issue-number>-<short-slug>" origin/<default-branch>
```

   If the working tree has uncommitted changes, ask before doing anything with them.

5. **Claim.** Update the "Working on" line of this founder's `now` file (`scripts/context.sh open`, edit, `scripts/context.sh publish "<handle> starts <slug>"`).

6. **Plan before building.** Read the planning doc for the area and the `CLAUDE.md` in the folder being changed. If the task touches the message contract between app and server, change the shared contract file first and flag it for the other founder, since their side depends on it.

7. **Sensitive areas.** If the task touches money, shuffling and randomization, hole-card visibility, login, identity checks or location checks: write the tests first, and open the PR as a draft with "needs <other founder> review" in the description.
