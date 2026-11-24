# Sessions: plan

A session is one image being worked on. You open it from the Library, steer it through a chat, and every result stays in that session's history. References are a board you build yourself. Work from other sessions never leaks in unless you bring it in. The goal is a clear, familiar workflow: pick or start a piece of work, then iterate on it.

This file holds the decisions, how sessions fit the library folder, and the order to build them in. `docs/feature-planning/PLAN.md` describes the app as it is today and is updated as each step lands.

## Decisions

| Area | Decision |
|---|---|
| Home view | Each workspace opens on its **Library**: a grid or list of its sessions. Clicking a session opens it; it never opens the image |
| Sidebar | **Library** and **Trash** for the current workspace. The **Studio** link goes away; **New session** starts one |
| Session layout | The current image large in the centre; **Refinement history** under it; **References** below that; the chat in the right rail, whose message box can be hidden |
| Current image | The latest result, unless the eye (**Continue from this**) on another one picks it; pressing it again goes back to the latest. The next result is added to the end of the history, marked "from #N", and becomes current |
| References | Only images you add yourself: the drop box (click, or drop files or history images), paste, the workspace's source folder, or **Use as reference in…** → **This session** from the history. Generated images are never added automatically. No reordering: order only breaks ties between references with the same role, and names never reach the models |
| Recent results | Removed. Nothing from other sessions or the rest of the workspace is shown in a session |
| What each Send gets | The current image, plus the message as an instruction for what to change, plus the references ticked for that message. Earlier messages and prompts are not sent. The first message in a session with no image makes a new image from its text and ticked references (text only when there are none) |
| Chat | A text box that's always there, with **Send** and **Clean up** (with a model picker). Messages are kept and shown oldest first, each with its references, pins and, once done, a small thumbnail and cost linked to its history frame. Ctrl+Enter sends |
| Review before paying | **Clean up** rewrites the message in the text box and sends nothing; you edit it or press **Send**. **Undo cleanup** restores your text. This replaces the ticket's **Edit** and **Revise** |
| Cleanup output | With no current image: a full prompt, with suggested aspect ratio and resolution, as today. With a current image: an instruction for what to change, plus descriptions of the pinned aspects |
| Per-message choices | A toggle for each reference on the board, and the **Keep** pins. Both carry over to the next message. Pins work as today: composition, camera and setting together edit the image in place; otherwise it's a subject |
| Details | A collapsible panel under the text box: image model, aspect, resolution, estimated cost, adjusted parameters, references dropped by the model's limit |
| Work ticket | Removed. Its useful parts are in Details; its title becomes the session's title |
| Session title | The first six words of the first message until a cleanup names it; editable from the heading. Names the saved files, as the ticket title does today |
| Full-size view | Clicking the current image or a history frame opens it in a dialog with **Download** |
| Reuse, Refine, History | Removed. **Continue from this** and the filmstrip replace them |
| Bringing work in | **Use as reference in…** adds an image to another session's board. (**Start new session from this** was built and then removed: Use as reference in… covers it) |
| Storage | Each session is one file in the library folder, not browser storage. Every new result's record gets a `session` field; `parentId` still names the image it was made from |
| Existing results | Not migrated. Results saved before sessions (no `session` field) stay on disk and in Usage but aren't shown |
| Running tasks | One task per session; different sessions can run at the same time. A task finishes in its own session even after you move away |
| Models | The image and cleanup models start from the workspace's choice and are saved per session |
| Deleting a session | From inside the session, beside Rename: the session and all its results go to the Trash together and are restored together, including images deleted from it earlier. One image can still be deleted from inside a session |
| Empty sessions | **New session** opens in the page only; its file is written when the first message is sent or the first reference is added, so empty sessions don't fill the Library |

## Storage

- `workspaces/<workspace id>/sessions/<session id>.json`, so a workspace's sessions sit with it. Ids are `s_` plus random hex and never change.
- Shape: `{ id, workspace, title, named, createdAt, updatedAt, currentResult, trashedAt?, references: {id, path, label}[], target, aspect, resolution, cleanupModel, pins, refsOff, messages }`.
- A message: `{ id, at, text, cleanedBy?, refIds, pins, settings, model, result?, costUsd?, error? }`.
- Session functions take the workspace id and refuse an unknown workspace or another workspace's session, as the other data functions do. A file that can't be read is skipped with a warning and reported, as a damaged workspace file is.
- Writes go through the existing folder queue and safe-write path. Each session is its own file, so two sessions finishing at once don't overwrite each other.
- `src/lib/client/drafts.ts` (per-workspace work in progress in `localStorage`) is replaced by the session file.

## Steps

Each step ends with `npm run check`, `npm test` and `npm run build`. Steps with UI also get a `playwright-cli` pass (origin-private folder, OpenRouter mocked) in light and dark at desktop, 390px and 320px, with no horizontal scroll. README and `docs/feature-planning/PLAN.md` are updated as each step changes behaviour.

### 1. Sessions in the data layer

- New `src/lib/data/sessions.ts`, exposed through `api.ts`: create, read, list per workspace (newest activity first), update, rename, and list a session's results oldest first.
- `generate.ts` writes `session` into each new record and checks the session's workspace before the paid call, as it does for the parent (`generate.ts:124`).
- Tests on `folder-memory.ts`: create, list order, update, rename, unknown and cross-workspace refused, damaged file skipped, records carry `session`, old records ignored.

### 2. Library of sessions, no Studio link

- Sidebar (`src/lib/components/Sidebar.svelte:122-140`): no Studio link at any width; the brand link goes to the Library. The `studio` view (`Studio.svelte:551`) becomes a session route, `#session/<id>`.
- The app and a workspace switch open the Library. Tiles show the current image (or a placeholder), title, image count and total cost, in grid or list. A tile opens the session.
- **New session** at the top of the Library; an empty state points to it.
- Inside a session the heading reads "<workspace> / <session title>" with a way back. Back returns to the Library; a reload on `#session/<id>` reopens it; a missing or other-workspace id goes to the Library with a message.

### 3. The session view

- Current image in the centre, opening full size on click; an empty state for a new session.
- Refinement history filmstrip: numbered frames, "from #N", the current one marked, **Continue from this** and **Add to references** on each, full size on click.
- References board: only what you add; the source folder still listed with its path. Fixes today's behaviour where `refine()` copies the result and its old references onto the board (`Studio.svelte:999-1009`).
- Remove Recent results (`Studio.svelte:1437-1446`), the Refining banner (`Studio.svelte:1190-1222`) and `HistoryDialog.svelte`. `Studio.svelte` is about 2,000 lines; the session view goes in its own component.
- At phone width: current image, history, references, then chat.

### 4. The chat

- The right rail holds the message list and the text box with **Send**, the per-message reference toggles and pins, and Details.
- Requests are built with `build-request.ts` from a `Draft` made from the message: prompt = message text, references = current image plus ticked board images, Keep block from the pins (`applyRefine`, `src/lib/prompt.ts:39`, assigns the current image's role).
- Remove "Your idea" (`Studio.svelte:1287`), `Ticket.svelte`, Refine and Reuse. `Composer` (`src/lib/client/composer.svelte.ts`) holds a session's state instead of a workspace's.
- Tests: the request for a first message without an image, a later message with one, unticked references and pins; identical input gives an identical body.
- Paid test, each with your go-ahead: about 3 Nano Banana 2.1 1K images (about $0.12): a text-only first image, an instruction edit with nothing pinned, and one with composition, camera and setting pinned. The risk to check: a short instruction ("make it night") only works if the model treats the current image as something to edit.

### 5. Clean up in the chat

- **Clean up** with the cleanup model picker, next to **Send**; **Undo cleanup**; suggested aspect and resolution shown in Details.
- `cleanup-core.ts` (`systemPrompt`, line 30): an edit-instruction variant when there is a current image; bump `CLEANUP_PROMPT_VERSION`. The first cleanup names the session unless it has been renamed.
- Tests: the prompt variant follows the current image; `keep` is in the schema only with pins.
- Free test: one real free-model cleanup to check the instruction wording. Optional paid test: one 1K image (about $0.04).

### 6. Bringing work in

- **Use as reference in…** on a history frame: pick this session, another session or **New session**; the image is added to its board once. (It was also on Library tiles; removed as not needed there.)
- Done. **Start new session from this** was built here and removed later.

### 7. Sessions running at once

- `Composer` keyed by session id, created on first open, kept while a task runs, dropped when idle.
- A working indicator on the session's Library tile, with text for screen readers ("Fox in snow, generating"); the workspace tile's dot shows while any of its sessions works. Toasts name the session.
- Settings waits until no task runs; leaving the page while one runs asks first, as today.
- Done. Checked in the browser with two sessions generating at once (mocked): both tiles said "generating" and each image landed in its own session.

### 8. Deleting sessions

- **Delete** in the session's heading, beside Rename (asks first; it was on Library tiles at first): the session file gets `trashedAt`, then every result of the session gets `trashedWithSession` (and `trashedAt` if it was live). Session first, so an interrupted delete leaves a trashed session that still restores everything.
- Trash lists deleted sessions with **Restore session** and **Delete forever**; their results aren't listed on their own. All trash and Empty trash include sessions.
- Inside a session, **Delete** on a history frame trashes that one image; if it was the current image, the latest remaining one becomes current.
- Tests: trash, restore and delete forever of a session; interrupted delete; emptying by workspace. Deleting the current image is checked in the browser.
- Done.
