---
name: sync-drive
description: Keep the shared Google Drive folder in step with the repo for the two-founder poker app. Imports notes typed into the Drive inbox doc, rewrites the live status doc, and republishes changed planning docs as readable Google Docs. Use at the end of /handoff, when asked to "sync Drive", "update the shared doc", "push the plans to Drive", or when the user has added notes in Drive.
argument-hint: "[inbox | status | plans | all (default)]"
---

# Sync Google Drive

Git is the source of truth. Drive is a readable copy plus an inbox. Never treat a Drive doc as newer than the repo, except the inbox.

Needs the Google Drive and Google Docs connector tools and a `folderId` in `docs/context/drive.json` (read it from the default branch: `git show origin/<default-branch>:docs/context/drive.json`). If either is missing, say which and stop; `setup-shared-context` creates the folder. If a `google-workspace` skill is available, read it before the first call that changes a Google file.

Do the parts named in the argument, or all three.

## Pull the inbox (Drive to repo)

1. Read the inbox doc (`inboxDocId`). New text is everything after the last line starting with `--- imported`. If the doc has no such line and `drive.json` has `inboxLastImportedText`, new text is everything after that exact text.
2. If there is nothing new, stop here.
3. For each new note, add a bullet to `docs/context/inbox.md` as `- <date> <handle if known>: <note>`, keeping the writer's words. Use `scripts/context.sh open`, edit under the path it prints, then `scripts/context.sh publish "inbox import"`.
4. With the Google Docs tools, append a line to the end of the Drive doc: `--- imported <date time> ---`. Do not delete what people wrote. If the append is refused, save the last 80 characters of the imported text as `inboxLastImportedText` in `drive.json` and publish it, so the next run knows where to start.
5. Tell the user what came in, and suggest which items should become an issue or a decision.

## Rewrite the live status doc (repo to Drive)

1. Build the text from `scripts/context.sh read 7`: both founders' status, the last few handoffs in brief, decisions from the last two weeks, open inbox items. Put "Generated <date time> from the repo. Edit the repo, not this doc." as the first line.
2. With the Google Docs tools, replace the whole body of the status doc (`statusDocId`) in place, so its link never changes. Do not create a new status doc unless `statusDocId` is null.

## Republish planning docs (repo to Drive)

Only one founder republishes planning docs: the one named in `plansPublishedBy` in `drive.json`, who owns the Drive copies. If that is null, the founder whose Google account owns the folder sets it to their handle. If you are the other founder, skip this part and list which docs are out of date (step 1 tells you) so the publisher can run it.

For each Markdown file under `planning-docs/` on the default branch:

1. Compute its hash: `git rev-parse origin/<default-branch>:<path>`. If it equals `mirror[<path>].blob` in `drive.json`, it is up to date; skip it.
2. Otherwise create a new Google Doc from the Markdown in the matching Drive subfolder (`subfolders` in `drive.json`), titled like the existing copies: the file's number, then the doc's title (for example "02 Fairness, RNG and game integrity"). A replacement keeps the title of the copy it replaces. Then trash the previous copy recorded in `mirror`. The link changes when a doc is republished; say so in the report.
3. Record `{ "fileId", "url", "blob" }` under `mirror[<path>]` and publish `drive.json` with `scripts/context.sh`.

Only republish from the default branch, so unreviewed drafts never reach Drive.

## When Drive refuses a change

A Google account's Drive connector can usually only rename, move or trash files that same account created through it. If a change is refused, do not retry and do not make a duplicate. Report the file and what was refused, so the founder who owns it can do it.

## Never send to Drive

Secrets, keys, identity documents, player data, or anything under `research_notes/` unless asked. The folder is shared only between the two founders; do not widen sharing or create public links unless a founder asks in this conversation.

## Report

One short list: notes imported, docs republished, docs skipped as unchanged, anything refused.
