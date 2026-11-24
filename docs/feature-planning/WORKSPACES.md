# Workspaces: plan

Workspaces let you keep projects apart. An RPG story, a logo and the day's one-off images each get their own Studio, Library and Trash, so each project stays uncluttered. That's the goal: a workflow concern. Per-project spend, export and hand-off are nice to have.

This file holds the decisions, how workspaces fit the library folder, and the order to build them in. The work is tracked in GitHub issues #3, #4, #5 and #17–#24. `docs/feature-planning/PLAN.md` describes the app as it is today.

## Decisions

| Area | Decision |
|---|---|
| Default | A real workspace for one-off tasks. It can be renamed but not deleted |
| Results | Per workspace, recorded as a `workspace` field in each result's `.json` record. Results stay in `outputs/<yyyy-mm>/`; there are no per-workspace result folders |
| Existing library | Opens as Default unchanged: a record without the field belongs to Default. Nothing is migrated |
| Workspace files | One small file per workspace: `workspaces/<id>/workspace.json` (name, created, trashed, source folder). Default needs none until it's renamed |
| Ids and names | Ids are short and random and never change. Names: required, trimmed, at most 60 characters, unique ignoring case and spaces, counting trashed workspaces |
| References, cleanup cache | Shared. References are stored once by content (`refs/<sha256>`) |
| Source artwork | Per workspace. Default keeps `source/`; a new workspace gets `source/<name at creation>/`, which keeps that name after a rename |
| Trash | One trash, shown per workspace (each workspace's Trash) and as a whole (**All trash**). Empty trash in a workspace empties only its results |
| Trashing | A flag in the record (`trashedAt`); images don't move |
| Deleting a workspace | Type its name to confirm. The workspace and its results go to the trash together and can be restored whole. Its name stays reserved until it's emptied |
| Moving | Allowed, a whole series at a time, by editing records. No copies |
| Series | A refined image always stays in its parent's workspace |
| Usage | One shared log; each line records its workspace. A filter shows spend per workspace; spend follows a result if it moves |
| Navigation | A **Workspaces** section in the sidebar; clicking one makes it current, and Studio, Library and Trash act on it. **Usage** and **All trash** are top-level. On phones the sidebar becomes a slide-out menu |
| Work in progress | Per workspace, in browser storage: idea, references (by id), settings, ticket, refining state. It survives a reload and a browser restart, and is cleared when a different library folder is connected |
| Running tasks | Tied to the workspace they were started in. Switching away doesn't cancel them; they save into their own workspace. Still one tab |
| Last-used workspace | Remembered per browser |
| Several folders | No: one library folder holds every workspace. Each extra folder would need its own Allow click after every browser restart |
| Export | Copies a workspace's results into a folder you pick, with readable names |

## Why a field and not folders

Three layouts were considered:
- **Per-workspace folders, Default at the root:** existing results stay put, new workspaces get `workspaces/<id>/outputs`.
- **Per-workspace folders for everything:** a uniform layout.
- **A `workspace` field in each record:** results stay where they are, and the record says which workspace they belong to.

The field won because of how a browser handles files: it can't rename or move a file, only copy it and delete the original (`docs/feature-planning/BROWSER-PLAN.md`). With folders, every move, rename or migration becomes a slow copy that can fail partway. With a field:
- **Moving** a result rewrites one small record, and each write is atomic.
- **Nothing is migrated:** an existing library is simply Default.
- **Renaming** a workspace touches one file.
- **Sync clients** (a future possibility) see per-result files, which two PCs rarely change at once.

The cost: in Explorer, every project's images sit together by month. That's acceptable because browsing happens in the app; export (#23) covers getting one project's files out. The one place you work in Explorer yourself is source artwork, so that keeps real per-workspace folders.

## Building blocks that make it robust

- **Stable ids and checksums (#17).** Today a result's identity is its path, so a file renamed outside the app silently breaks series links and usage lines. Each new record gets a random `uid`, used for every link, and the SHA-256 of its images, which lets the app recognise a damaged or incomplete image. Older records keep working, with their path as their id.
- **Trash as a flag (#18).** Today trashing copies files into `trash/` and deletes the originals, the most fragile thing the app does. A `trashedAt` stamp in the record replaces it. Results already in `trash/` keep working.
- **Explicit workspace ids.** Every data function takes the workspace id as an argument instead of reading a "current workspace" setting, so a task that finishes after you've switched still saves to the right place.

## Build order

| Step | Issue | Depends on |
|---|---|---|
| 1 | #17 Stable id and image checksum | None |
| 2 | #18 Trash as a flag | #17 |
| 2 | #19 Phone menu and slide-out sidebar | None |
| 3 | #3 Workspace field, workspace files, source folders | #17, #18 |
| 4 | #4 Workspaces section: create, rename, switch | #3, #19 |
| 5 | #20 Work in progress per workspace; background tasks | #4 |
| 5 | #5 Delete and restore a workspace | #3, #4, #18 |
| 5 | #21 Move a series to another workspace | #3, #4 |
| 5 | #22 Usage filter by workspace | #3 |
| 5 | #23 Export a workspace | #3, #4 |
| Any time after #17 | #24 Lazy images and thumbnails | #17 |
| Any time after #17 | #1 Event log (then #2 Activity view, #12 usage-log protection) | #17 |

Why this order:
1. **#17 first**, because everything else links results by id. If workspaces, moves, the trash or the event log were built on paths, they'd need converting later. It's also small, and it doesn't change what you see.
2. **#18 before workspaces**, because per-workspace Trash, All trash and restoring a whole workspace are all simple filters once trashing is a flag. With today's file moves, each of them would have to copy files between folders. Doing it on its own also proves the change against today's single Library and Trash, where it's easy to check.
3. **#19 alongside #18**, because the phone menu is independent and has to exist before the Workspaces section, which won't fit in today's icon bar. Building it first keeps #4 about workspaces, not layout.
4. **#3 next**, the data layer on its own: the field, the workspace files, scoped data functions, source folders and tagged usage lines. It can be tested fully on the in-memory folder before any UI exists. Its paid test (one real image, about $0.041) confirms a real result lands in the right workspace.
5. **#4 then makes workspaces usable**: the sidebar section, create, rename, switching, All trash. Each later issue is a feature on top.
6. **Then #20, #5, #21, #22 and #23, in any order.** #20 (work in progress and background tasks) is the most valuable day to day, so it's the suggested next one. #5, #21, #22 and #23 don't depend on each other.
7. **#24 and #1 don't depend on workspaces**, only on #17. Thumbnails matter once a library holds hundreds of images. The event log can go in whenever the Activity view (#2) is wanted, and it records each event's workspace if #3 is already in.

## Still to decide

- **#24:** where thumbnails are kept. Recommended: `cache/thumbs/<sha256>.webp` in the library folder.
- **#12:** how to protect the usage log. Recommended: a rolling backup refreshed each time the folder is opened.

## Deferred

- **Archiving** workspaces: hiding a finished, long-lived workspace without trashing it. Easy to add once workspace files exist.
- **A listing index**, so a large library doesn't re-read every record on each view. The records stay the real copy; an index can be added later without changing the layout.
- **Synced folders** (OneDrive, Dropbox) and **using the library on several PCs**. The layout is chosen to suit them, but nothing guards against two PCs changing the same library at once.
