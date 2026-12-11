---
name: setup-shared-context
description: One-time setup of the shared two-person workflow on this machine or cloud environment. Sets your handle, checks GitHub and Google Drive access, and creates or joins the shared Drive folder. Use when a founder first clones the repo, when another skill reports that no handle is set, or when asked to set up shared context.
---

# Set up shared context

Do these in order. Report each as done, skipped (with reason) or blocked.

## 1. Handle

Run `scripts/context.sh whoami`. If it fails, ask which founder this is (lowercase first name), then run `scripts/context.sh set-handle <name>`. In a cloud session the setting does not survive a new container, so tell the user that and suggest they add `CONTEXT_HANDLE=<name>` to their cloud environment's variables.

## 2. Team file

Read `docs/context/team.md` from the default branch. If this person's row is still `_tbd_`, ask for their GitHub username and which areas they own, and fill in the row (open, edit, publish as in step 5).

## 3. GitHub

Run `gh auth status`. If `gh` is missing or logged out, say what is needed and continue; `/catchup` and `/start-task` work without it but skip the PR and issue steps.

## 4. Google Drive

Check that Google Drive connector tools are available in this session (tool names contain `Google_Drive`; also `Google_Docs`). If they are not, tell the user to connect Google Drive in their Claude settings and continue without it.

If they are, read `docs/context/drive.json` and bring it to a complete state. Each item below is skipped when already done:

- **Folder.** If `folderId` is null, ask for confirmation, then create a Drive folder named "<project> Planning Docs" with the subfolders listed under `subfolders`, and save the IDs and the folder URL. If `folderId` is set, search Drive for it; if this account cannot see it, tell the user to ask the other founder to share it, and stop the Drive steps here.
- **Inbox and status docs.** If `inboxDocId` or `statusDocId` is null, create the missing Google Doc in the top folder: "00 Inbox (type notes here)" and "01 Live status (auto-generated, do not edit)". Save the IDs.
- **Publisher.** If `plansPublishedBy` is null and this account owns the folder, set it to this founder's handle. That founder is the one who republishes planning docs (see `sync-drive`).
- **Sharing.** Ask whether the folder is already shared with the other founder. If not, ask for their Google email and share the top folder with them as `writer`. Do not write that email anywhere in the repo.

## 5. Publish

If any file under `docs/context/` changed:

```bash
W=$(scripts/context.sh open)     # edit the files under "$W/docs/context/"
scripts/context.sh publish "setup for <handle>"
```

## 6. Finish

Run `/catchup` so the first session starts from the shared state.
