# AI Image Studio: plan

A web app for making images with OpenRouter that runs entirely in the browser. Each person uses their own OpenRouter key, and everything they make is saved as files in a folder they pick on their own PC. There is no server and no account. It's hosted as static files at https://imagestudio.jaycackowski.com.

Flow (`docs/feature-planning/SESSIONS.md` has the plan and decisions):
1. Open a session from a workspace's Library, or start a new one.
2. Describe the image in the chat, with any references ticked; a paid image model (Nano Banana first) makes it.
3. Each further message says what to change in the current image, which is sent with it.

`docs/feature-planning/BROWSER-PLAN.md` records the move from the earlier local-server version (issue #15): each step, and what was tested in Chrome and how.

## Decisions

| Area | Decision |
|---|---|
| Stack | SvelteKit + Vite, `@sveltejs/adapter-static` (single-page app, `ssr = false`), TypeScript |
| Browsers | Chrome and Edge on a computer; others get a "use Chrome or Edge" message, because only they let a page save to a folder you pick |
| Storage | The picked folder is the only real copy. The browser keeps only the folder handle and key (IndexedDB) and view preferences (`localStorage`) |
| Key | Made by **Connect OpenRouter** (OAuth PKCE) with a spending limit the user picks ($5/$10/$20, default $10) and a 90-day expiry, so a leaked key can do little; or pasted under **Use my own API key**. Stored by the browser with no passphrase unless **Remember on this device** is unticked (then memory only); sent only to `openrouter.ai` |
| Prompt cleanup | **Clean up** in the chat, optional, free by default (any OpenRouter vision model can be chosen per session); it rewrites the message for you to check and never sends |
| Image generation | Paid models. Nano Banana (Gemini image) first; other paid models only after you confirm |
| References | The cleanup model sees dropped images; file names don't matter |
| Review | Nothing is sent until you press **Send**; the message is sent word for word, with the estimate and any adjustments shown in Details first |
| One tab | The library is used in one tab or window at a time |
| Security | A Content Security Policy allows scripts only from the app itself and network calls only to the app and `openrouter.ai` |
| Hosting | Netlify, deployed from `main`; DNS at Cloudflare (proxied) |
| Accessibility | WCAG 2.2 AA, following A11Y.md 2.5.0 "Standard (AA)" |
| Repo | `jcackowski/image-studio` (private) |

## Facts this plan rests on

Checked 2026-11-22 and 2026-11-23. The browser-specific findings, with sources and test results, are in `docs/feature-planning/BROWSER-PLAN.md`.

- **`POST /api/v1/images`** ([image generation](https://openrouter.ai/docs/guides/overview/multimodal/image-generation)):
  - Request fields: `model`, `prompt`, `aspect_ratio`, `resolution`, `n`, `input_references: [{type:"image_url", image_url:{url}}]`, `seed`, `response_format`, and others.
  - Response: `data[].b64_json | url`, `media_type`, `usage.cost`. `b64_json` is the default; `url` returns a signed link on another host, so the app always asks for `b64_json`.
  - Failed generations return 502 and aren't billed.
- **`GET /api/v1/images/models`:** lists each model's `supported_parameters` as `{type:"enum", values}` or `{type:"range", min, max}`. Per-image pricing is at `/api/v1/images/models/{id}/endpoints`.
- **Live catalog:**
  - `google/gemini-nano-banana-2.1`: resolution 1K/2K/4K, 14 aspect ratios, `n` = 1, up to 14 references. About $0.041 per 1K image in practice.
  - Other Gemini image models differ. For example, `gemini-2.5-flash-image` has no resolution option and takes at most 3 references.
- **Free vision models** in the default cleanup chain, which support `structured_outputs` and `seed`: `nvidia/nemotron-3.5-super-vl:free`, `inclusionai/ling-3.2-flash:free`, `particle-ai/particle-1:free`.
- **Free model limits:** 20 requests/min. 50/day if under 10 credits were ever purchased, 1000/day otherwise. ([limits](https://openrouter.ai/docs/api/reference/limits))
- **Browser calls (CORS):** preflights for `/chat/completions`, `/images` and `/key` return `204` with `access-control-allow-origin: *` and allow `Authorization`, `Content-Type` and `X-Title`.
- **Connect OpenRouter** ([OAuth PKCE](https://openrouter.ai/docs/use-cases/oauth-pkce)), checked 2026-11-23:
  - `https://openrouter.ai/auth?callback_url&code_challenge&code_challenge_method=S256` plus optional `limit` (USD), `expiration` (`1-hour`, `1-day`, `7-days`, `30-days`, `90-days`, `180-days`, `1-year`, `never`), `key_label` and `state`. `limit` and `expiration` pre-fill OpenRouter's approval form (seen signed in); the user can change them.
  - A signed-out user is sent to OpenRouter's sign-up first. After approval the tab returns to `callback_url?code=…&state=…`; `http://127.0.0.1:5198/` was accepted. The code works once and expires after 10 minutes.
  - `POST /api/v1/auth/keys` with `{ code, code_verifier, code_challenge_method: "S256" }` returns `{ key }`. Its preflight returns `204` with `access-control-allow-origin: *` and allows `content-type`; errors carry the same header.
  - `GET /api/v1/key` returns `limit`, `limit_remaining`, `limit_reset` and `expires_at` (ISO 8601 or null) ([reference](https://openrouter.ai/docs/api/api-reference/api-keys/get-current-api-key.md)).
  - Spent credits: `402` when the account or key is out of credits, `403` when a budget or the key's own limit is spent ([errors](https://openrouter.ai/docs/api-reference/errors)).
- **Chat completions request fields** ([API reference](https://openrouter.ai/docs/api/api-reference/chat/create-a-chat-completion.md)):
  - Image part: `{ "type": "image_url", "image_url": { "url": "data:image/jpeg;base64,…", "detail": "auto" } }`. Only `url` is required.
  - Text part: `{ "type": "text", "text": "…" }`. Text first, then images.
  - `provider: { "require_parameters": true }` at the top level, so providers that ignore a parameter are skipped. ([provider selection](https://openrouter.ai/docs/guides/routing/provider-selection))
  - `response_format: { "type": "json_schema", "json_schema": { "name", "strict", "schema" } }`; `seed`: an integer.
  - Accepted image types: png, jpeg, webp, gif.
- **Folder access (Chrome 158):** a picked folder's handle is stored in IndexedDB. Access is kept across reloads but asked for again after a browser restart, in a tab or installed, over `127.0.0.1` or HTTPS. The prompt offers only **Allow** / **Don't Allow**, and asking needs a click.
- **Writes:** `createWritable()` applies changes only on `close()`. On Windows, `close()` on a just-created file sometimes fails with `InvalidStateError` and leaves it empty; writing again succeeds.

## Architecture

The data layer runs in the page and works on a `Folder` interface, so the same code runs on the picked folder in Chrome and on an in-memory folder in tests. No runtime dependencies beyond SvelteKit.

```
src/lib/config.ts                 model chains and defaults
src/lib/labels.ts                 labels other text refers to by name (Settings)
src/lib/data/
  folder.ts                       Folder interface (read, write, append, list, remove, size), path checks, copy, walk, serial queue
  folder-fsa.ts                   Folder over the picked directory: write retries, plain errors for a lost folder or lost access
  folder-memory.ts                Folder in memory, for tests
  context.ts                      the connected folder and key; the queue every folder change goes through
  openrouter.ts                   fetch wrapper; errors classed transient (429/5xx/524/529) or terminal (400/401/402/403/413)
  catalog.ts                      image-model catalog + per-model pricing, cached in memory (~1h)
  cleanup-core.ts, cleanup.ts     free-model chain, structured-output call, cached drafts
  build-request.ts                pure, deterministic request builder (unit-tested)
  generate.ts                     generation chain, fallback offer, saving; an unsaved paid image is handed back
  library.ts                      refs, outputs, trash and cache in the folder
  usage.ts                        usage.jsonl, plus GET /key
  api.ts                          what the page calls: models(), library(), trash(), addRefFile(), cleanup(), preview(), generate(), usage() …
src/lib/client/
  settings.ts                     IndexedDB: folder handle, key and pending Connect; folder picker; permission check and request
  oauth.ts                        Connect OpenRouter: PKCE challenge, auth URL, callback check, code-for-key exchange
  session.ts                      one tab at a time (Web Lock, BroadcastChannel)
  library-image.ts                object URLs for images in the folder
  images.ts                       JPEG previews for the cleanup model
  panel-width.ts                  saved widths of the resizable sidebar and rail
  toasts.svelte.ts                toast messages: one per key, auto-dismiss with hold and pause
src/lib/components/               Setup (key and folder), Studio (the app shell and views), Sidebar, SessionCollection (Library), SessionStage, Chat, References, ResultCollection (Trash), …
src/routes/+page.svelte           unsupported message, "open in another tab", setup, or the studio
src/service-worker/               caches the app per build for offline start
static/                           manifest, icons, theme-init.js
netlify.toml, .nvmrc              build, rewrites and security headers on Netlify; Node 26
```

## Pipeline

The steps run in this order.

1. **References**
   - Each dropped, pasted or picked file is stored once as `refs/<sha256>.<ext>` in the folder; the type is sniffed from the bytes.
   - The browser also makes a JPEG preview of at most 1024px for the cleanup model, to save tokens. The image model gets the original.
2. **Cleanup** (free by default)
   - A chat completion with `temperature: 0`, a fixed `seed`, a versioned system prompt, and a strict JSON schema:
     ```
     { title, prompt, references: [{ image, role: subject|style|composition|edit-target|other, note }],
       suggested: { aspect_ratio?, resolution? }, questions: [], keep?: [{ aspect, detail }] }
     ```
   - `keep` is only in the schema when refining with pins: one entry per pinned aspect, describing it as it looks in the refined image. The user text names the pinned aspects and tells the model to describe the unpinned ones from the instructions, not from that image.
   - The system prompt includes the target model's allowed parameter values, so its suggestions are always legal.
   - Drafts are cached in `cache/cleanup/` by a SHA-256 of: system-prompt version, cleanup model, idea, ref hashes, target model, instructions, previous draft and pins. The same input returns the same draft without a new call.
   - **In the chat:** **Clean up** sends the text box, the ticked references and, when there is one, the current image as image 1 (copied into `refs/`). The reply's prompt replaces the text in the box; **Undo cleanup** puts your text back. If you type while it runs, the reply isn't used.
   - **Edit mode** (`edit` in `CleanupInput`): with a current image, the system prompt asks for an instruction saying what to change in image 1 rather than a full prompt, and the user text is headed "Requested change to image 1". With pins, it also returns a `keep` description per pinned aspect; those and any suggested aspect ratio or resolution are used by the next Send while the current image is the same.
   - **Title:** the first cleanup names the session unless it has been named (`named` in the session file, set by a cleanup or by Rename).
   - **Cleanup model per session:** **Clean up model** in Details lists models from `GET /models?input_modalities=image&supported_parameters=structured_outputs` (`getCleanupCatalog` in `catalog.ts`), free and paid, with their per-token price. The choice is saved as `cleanupModel` in the session file; a new session starts from the workspace's `cleanupModel` (set before sessions existed) or the free chain's first model.
   - Model chain: the chosen model, then nemotron, ling and particle (`cleanupChain` in `cleanup.ts`). A transient error moves to the next model, and a status line names the model that wrote the prompt when it isn't the chosen one. A paid cleanup's cost comes from the response's `usage.cost` and is logged like other usage.
   - If every model fails, the error is shown and your text is left as it was. No image is paid for.
3. **Build request** (`build-request.ts`, a pure function)
   - Turns the draft, your UI choices and the catalog entry into the exact `/images` request body, with `response_format: "b64_json"`.
   - Precedence: your UI choices, then the model's suggestion, then the config default.
   - Parameters the model doesn't support, and values outside its allowed list, are dropped and shown as "adjusted".
   - References are trimmed to the model's maximum, in role order: edit-target, subject, style, composition, other. A visible warning says when that happens.
   - Reference notes are added to the prompt in a fixed template ("Image 1 is the subject: …").
4. **A chat message** (`messageDraft` in `src/lib/session-request.ts`, a pure function)
   - The message text is the prompt, word for word. Earlier messages and prompts are not included.
   - Aspect and resolution: your choice in Details, else a cleanup's suggestion, else the current image's own settings (so a refinement keeps its shape), else the config default.
   - With a current image, it goes first (copied into `refs/`), then the board references ticked for this message; without one, only the ticked references. The current image's role and Keep block follow the pins (`applyRefine`).
   - **Details** shows the estimated cost from endpoint pricing (or the average of past images for token-priced models), the settings that will be sent, and any adjustments or references left out, worked out with a stand-in for the current image (`preview`).
5. **Generate**
   - A transient failure retries automatically down the Nano Banana chain: 2.1, then 3.1-flash, then 3-pro, then 2.5-flash. The chain is configurable.
   - Terminal errors (bad request, out of credits, budget limit) stop with a plain explanation.
   - When the chain runs out, a dialog lists other paid models with their per-image price and what changes in the request. Nothing is sent until you pick one.
   - If a paid image can't be saved to the folder, its cost is logged and it stays on screen with **Try saving again**, **Download** and **Discard**; leaving the page asks first.

## Storage

Everything is in the folder you picked. An existing `library/` folder from the server version opens as is.

- `refs/<sha256>.<ext>`: reference images.
- `outputs/<YYYY-MM>/<title>-<yyyymmdd-hhmmss>.<ext>`: generated images, each with a `.json` record of the same name.
  - `<title>` is the session's title (or, for its first image, the first six words of the message) in lowercase kebab case (`src/lib/slug.ts`). A cleanup writes the title in the same call as the prompt. Several images from one request get `-1`, `-2`; a clash in the same second gets `-2`.
  - The record holds: title, idea and final prompt; model and settings; reference ids and cleanup model; cost, tokens and timestamp; `id` (the record's own path); `uid` (a random id such as `r_` and 16 hex characters, which never changes); `sha256` (one checksum per image file, in the order of `files`); and `parentId` (the result it was refined from, or null).
  - Results are linked by their uid (`resultKey` in `src/lib/series.ts`): `parentId` and the usage log's `resultId` hold it. Records saved before uids existed have none and are linked by their path; a link that names a path still finds that result.
  - Images are checked when they're read in full (when a tile's thumbnail is first made, or the image is opened): a missing or empty file, or one that doesn't match its checksum, shows "This image is damaged or incomplete" instead of a broken image. Continue from this and Use as reference in… are disabled for it.
- `source/`: your own artwork. A session always lists the current workspace's source folder below References, with its path (`<library folder>/source/…`), so you can add references without dragging from Explorer. The list reloads on a workspace switch and when the window regains focus. A page can't open a folder in Explorer, so the path is shown instead. Each workspace has its own source folder (see Workspaces below).
- **Workspaces** (`src/lib/data/workspaces.ts`; plan and decisions in `docs/feature-planning/WORKSPACES.md`):
  - Each result's record has a `workspace` field. A record without it, or naming a workspace whose file can't be read, belongs to **Default**. Results stay in `outputs/<yyyy-mm>/`; nothing is moved or migrated.
  - Each workspace is one file, `workspaces/<id>/workspace.json`: `{ id, name, createdAt, trashedAt?, sourceDir }`. Ids are `ws_` plus 6 random hex characters and never change. Default (id `default`) has no file until it's renamed.
  - Names are required, trimmed, at most 60 characters, and unique ignoring case and spaces, trashed workspaces included.
  - Default's source folder is `source/` (files directly in it). A new workspace gets `source/<name at creation>/`, made safe as a Windows folder name and unique; renaming the workspace doesn't rename it.
  - Every data function takes the workspace id as an argument and throws for an unknown id before writing anything. Sessions, Library, Trash, restore, delete forever, empty trash and source files act on that workspace only; acting on another workspace's result is refused. All trash lists trashed results across every workspace with their workspace names.
  - A refined result always goes in its parent's workspace. Generate checks the workspace before the paid call.
  - References and the cleanup cache are shared. Usage lines record the workspace id; totals cover every workspace.
  - A damaged workspace file is skipped with a console warning and reported by `listWorkspaces`; its results show in Default until it's fixed, and the app says which file it couldn't read.
  - **In the sidebar:** the Workspaces section lists every workspace that isn't trashed, Default first, the current one marked (`aria-current`) with a Rename button. Clicking one makes it current and opens its Library; Trash then shows it too, and the view heading reads "<workspace> / <view>" (in a session, "<workspace> / <session title>", with the workspace linking back to the Library). The Library also shows the same Rename and Delete buttons (`WorkspaceActions.svelte`, shared with the sidebar) at the right of the heading bar (Trash doesn't); when that bar is narrower than 30rem they sit on their own row under the heading. **New workspace…** and **Rename** open one dialog (name field, inline errors, focus back on the trigger); a new workspace becomes current. The current workspace is kept in `localStorage` and falls back to Default when it no longer exists.
  - **Sessions in the page** (`src/lib/client/composer.svelte.ts`): each session opened in this visit has a `Composer`: its file's contents, its results, the text being written, its busy state and its messages. Board, toggles, pins and settings are written to the session file as they change. A new session (`#new`) has no file until its first message or reference; then it gets one and the address becomes `#session/<id>`. The text being written isn't saved.
  - **Background tasks:** a generation belongs to the session it was started in. Leaving doesn't cancel it; when it finishes, its result and message go to that session, its toast is named for it ("Fox in snow: Saved image #2…"), and other sessions can run their own meanwhile. A workspace with a task running shows a dot on its tile, and its name is read as, for example, "RPG story, generating"; a session's Library tile says "generating". Settings waits until no task is running, and leaving the page while one runs asks first. A paid image that couldn't be saved stays in its session's "Not saved yet" panel.
  - **All trash** (`#all-trash`) lists trashed results from every workspace with their workspace's name; Restore and Delete forever act in the result's own workspace. Its **Empty trash** (`emptyAllTrash`) deletes every trashed result in every workspace, then each deleted workspace (any record still filed under it, then its file), and removes the old `trash/` folder once empty; source folders stay. Its warning lists the result count, files and size, and the deleted workspaces by name (`allTrashSummary`). Trash's Empty trash only touches the current workspace.
  - **Deleting a workspace:** the trash button beside Rename on the current workspace (unavailable for Default, which says why) (here or at the right of the view heading) opens a warning with **Delete workspace** and **Cancel**; Cancel has focus first. Each live result gets `trashedAt` and `trashedWithWorkspace`, then the workspace file gets `trashedAt` (results first, so an interrupted delete leaves a live workspace with some results in its Trash). The app switches to Default and the workspace's open sessions are closed. Its name stays reserved.
  - **Restoring:** All trash lists deleted workspaces (name, deletion time, results) with **Restore workspace**, which clears the workspace first and then the results marked `trashedWithWorkspace`; results that were already in its Trash stay there. Restoring one of its results on its own brings the workspace back too (only that result leaves the trash) and says so.
  - **Delete forever** on a deleted workspace (again a warning with **Delete forever** and **Cancel**) removes its results' images and records, then `workspaces/<id>/`, freeing the name. Its source folder is left on disk, and the message names it.
- **Sessions** (`src/lib/data/sessions.ts`; plan in `docs/feature-planning/SESSIONS.md`):
  - One file per session, `workspaces/<workspace id>/sessions/<id>.json`: `{ id, workspace, title, named, createdAt, updatedAt, currentResult, trashedAt?, references, target, aspect, resolution, cleanupModel, pins, refsOff, messages }`. Ids are `s_` plus 12 random hex characters and never change. `currentResult` is the image you picked to refine, or null for the latest.
  - A result made in a session records it in its `session` field; `parentId` still names the image it was made from. Results without the field (saved before sessions) belong to no session.
  - Create, read, list (most recently changed first), update and rename take the workspace id and refuse an unknown workspace or another workspace's session. An update stamps `updatedAt`. Titles are trimmed, required on rename, at most 100 characters.
  - A damaged session file is skipped with a console warning and reported by `listSessions`.
  - Generate checks the session belongs to the result's workspace before the paid call.
  - **Deleting a session** (`trashSession`): the session file gets `trashedAt` first, then every result with its `session` gets `trashedWithSession` (live ones also get `trashedAt`; ones already in the trash keep theirs). Session first, so a delete that stops part-way still restores everything. The delete button is the trash icon beside Rename in the session's heading; it asks first, then opens the Library. A trashed session is left out of the Library and can't be opened or changed. `restoreSession` clears the session, then every result marked `trashedWithSession`. `deleteSessionForever` (trashed sessions only) removes its results' images, thumbnails and records, then its file. Results marked `trashedWithSession` aren't listed in Trash on their own; they go with their session. Empty trash and All trash's Empty trash also remove deleted sessions (`emptyTrashedSessions`).
- **Trash:** deleting a result in the Library writes a `trashedAt` time into its record; its images stay in `outputs/`. The Library lists records without `trashedAt`. The **Trash** view lists records with it, plus anything in the old `trash/` folder (results deleted before trashing was a flag, kept at their `outputs/…` paths), newest deletion first:
  - **Restore** removes `trashedAt`. A result in the old `trash/` folder is copied back to `outputs/` once; that refuses if a file already sits at the old path.
  - **Delete forever** removes one result's images, then its record, wherever they are; an image already missing is fine. **Empty trash** does that for every trashed result and removes the old `trash/` folder. In Trash and All trash it sits in its own row above the list, helper text on the left and the button on the right, stacking when narrow; the row is hidden when there is nothing to empty. Both confirm first, opening on Cancel. Usage totals are unaffected.
- `usage/usage.jsonl`: one line per OpenRouter call (images and cleanups) with time, model, cost and tokens. It is separate from the results so spending stays on record after deletes. On first use it is filled in from every existing result, including the trash; a generation creates it before its request, so the new image is logged once.
- `cache/`: saved cleanup drafts, and `cache/thumbs/`: tile thumbnails (WebP, at most 320px on the long edge), named by the image's SHA-256 (`<sha256>.webp`), or `by-path/<path with / as ~>.webp` for an older image with no stored checksum. Deleting a result forever removes its thumbnails; deleting the folder is harmless.
- **Thumbnails and lazy loading** (`SessionCollection.svelte`, `ResultCollection.svelte`, `src/lib/client/near.svelte.ts`, `src/lib/client/library-image.ts`): a tile or list row reads nothing until it comes within a screen of view (an `IntersectionObserver` on the page, plus the inner scrolling column when there is one). It then reads its stored thumbnail, or reads the full image, makes the thumbnail (`makeThumb`), stores it and shows it; if one can't be made, the full image is shown. At most four are read or made at once. In the Trash, clicking a tile opens a tab straight away and points it at the full image once read; a Library tile opens its session. In a session, the current image and history images open in a dialog (`ImageDialog.svelte`) with **Download** and **Close**; Escape or a click outside closes it and focus returns to the image.
- **Safe writes:** a file changes only once its write has finished, and a failed write is retried. Results are written images first and record last; trash and restore write only the record; restoring from the old `trash/` folder copies, writes the new record, then deletes the old files; a failed save removes what it created. All changes go through one queue, and only one tab uses the folder at a time.
- **In a session** (`SessionStage.svelte`, `Chat.svelte`):
  - **Current image:** the image picked with **Continue from this** (`currentResult`), or the latest when none is picked or the picked one is gone. A new image clears the pick, so it becomes current as the latest.
  - **Refinement history:** the session's results, numbered oldest first (`numberResults` in `sessions.ts`) and shown newest first, with "from #N" from `parentId`. With no pick, the latest frame has a `--latest` edge (near-black in light mode, white in dark); a picked frame has the accent edge and its eye pressed. Each frame has three icon buttons (`IconButton.svelte`), each named by a tooltip that shows on hover and keyboard focus, can be hovered, and closes with Escape: **Continue from this** (eye, a toggle: `aria-pressed`; pressing the picked one goes back to the latest), **Use as reference in…** (→) and **Delete** (×, asks first; trashes that one image, and a picked one hands back to the latest). Frames can be dragged onto the references drop area (drag type in `src/lib/client/drag.ts`); **Use as reference in…** → **This session** is the click alternative. Clicking a frame opens the image dialog; a message's thumbnail in the chat moves focus to its frame. Deleting an image renumbers the later ones, since numbers count the images still in the session.
  - **References board** (`References.svelte`), below the history: only images you add, in the order added, each with a **Remove** button. Only the **Add, paste or drop images** box takes drops (files, or history images); a file dropped anywhere else on the page is refused so the browser doesn't open it. Clicking the box picks files.
  - **Bringing work in** (`SessionPickDialog.svelte`): work from one session reaches another only through **Use as reference in…** (a history frame's →), which adds the image to the chosen session's board (or a new session's) and changes nothing else. Opened from a history frame, the list starts with **This session**, which puts the image on its own session's board.
  - **Pinned aspects** (`applyRefine` in `src/lib/prompt.ts`, `keepBlock` in `build-request.ts`): **Keep from #N** has a pin per aspect: subject, pose, composition, camera, setting, lighting, colour, style, text. Subject is pinned to start; pins are saved with the session.
    - The request gets a Keep block between the message and the "Image N is…" lines: "From image N, keep these exactly as they are:", one line per pin ("as in image N"), then "Ensure these remain completely unchanged; everything else follows the description above." This follows Google's image docs, which advise describing preserved details closely and referring to inputs by position.
    - Pinning composition, camera and setting together sends the current image as the image to edit; otherwise it is a subject, so a new picture is drawn.
  - The Trash and All trash use `ResultCollection.svelte`, a grid or list of results with only the actions each view passes in. Library and Trash each have a Grid/List switch, remembered per view in the browser.

## Usage view

Sidebar → Usage, built from `usage.jsonl` (`src/lib/usage-summary.ts`, unit-tested):
- **Workspace filter:** "All workspaces" (default) or one workspace, deleted ones marked "(deleted workspace)". Spend follows the result: an image line counts under the workspace its result is in now (by uid or path), a line whose result is gone under the workspace recorded in the line, and a cleanup line under its recorded workspace; lines with none count under Default (`entriesForWorkspace`). The OpenRouter account panel is never filtered. The choice is kept while switching views and resets on reload.
- Totals for today, this week (from Monday), this month and all time: spend, images, tokens, free cleanups.
- OpenRouter's own figures for this key from `GET /api/v1/key` (daily, weekly, monthly and all-time usage, limit left). These include use outside the app and run on UTC.
- Bar charts: daily spend over the last 30 days, and spend by local hour of day. Each has a hover tooltip and a "Show as table" view.
- Tables: spend by model (calls, tokens, per call) and the ten most expensive series.

## Setup and sessions

- **First visit:** step 1 explains that images are paid to OpenRouter per use, offers a suggested spending limit ($5/$10/$20 with "about N images" at $0.041 each, `src/lib/config.ts`) and **Connect OpenRouter**. Connect saves a pending sign-in (PKCE verifier, `state`, Remember choice, any chosen folder) in IndexedDB and sends the tab to OpenRouter (`src/lib/client/oauth.ts`). On return, `+page.svelte` strips `code` and `state` from the address, checks `state` against the pending entry (ignored after 15 minutes), swaps the code for a key, and goes straight into the app when the folder is already allowed; otherwise setup shows "Connected" with the folder chosen. **Use my own API key** (a disclosure) takes a pasted key instead, checked with a free `GET /key`. Then choose the folder and **Open library**; the browser asks to let the page edit files in it.
- **Remember on this device** (ticked by default): unticked, the key is never stored and is gone after a reload.
- **Connected state:** setup shows the key's limit left and expiry from `GET /key`, or "No spending limit on this key" with a link to set one; a key OpenRouter no longer accepts says so and points to Remove key.
- **Dev bypass:** on the dev server only (`import.meta.env.DEV`), `?dev-key` opens the library with a placeholder key that is never saved or checked; OpenRouter calls fail with 401.
- **Later visits:** straight in while the browser still allows the folder; after a browser restart, **Open library** asks again.
- **Settings** (sidebar foot, gear icon) reopens setup, headed "Settings"; Cancel returns to the app as it was, with focus back on the button. **Remove key** (shown while there is a key) deletes the key from IndexedDB and memory, says "Key removed from this browser." (`role="status"`), shows the Connect options again and focuses **Connect OpenRouter**; Cancel is then gone until a key is entered and **Open library** succeeds. The key itself keeps working on OpenRouter until it expires or is deleted there.
- **Lost folder:** if the folder was moved, renamed or deleted, or access was taken back, the app says so and points to **Settings**; a missing folder never shows as an empty library.
- **One tab:** a second tab or window shows "AI Image Studio is open in another tab" with **Use it here**, which takes over; the other tab stops using the folder.
- **Offline:** the service worker caches the app, so it starts without a network and shows the Library; only OpenRouter calls need one.

## Design

- **Style:** a modern app shell in the vein of Zed and Untitled UI. Cool blue-grey neutrals, one electric-blue accent, panels separated by 1px grid lines. The icon is the app's picture-frame glyph in white on the accent blue.
- **Layout (CSS grid, full window at every width):**
  - Desktop: left sidebar (Library / Trash for the current workspace; the **Workspaces** section; Usage and **All trash**; theme switch and **Settings** at its foot), main column, and in a session a right rail holding the chat. Each column scrolls on its own. In the DOM the rail follows the main column (image, history, references), and on wide screens it is pinned (`position: fixed`) over the grid's empty third column. The chat's message box stays at the bottom of the rail on wide screens. Its chevron (top right, `aria-expanded`) hides everything but its header row ("Message box hidden") to give the messages more room; the choice is kept in `localStorage`.
  - Above 1200px the sidebar (15–24rem) and the rail (20–40rem) can be resized by dragging their inner edge or with the arrow keys on it (a focusable `role="separator"`; Shift for bigger steps, Home and End for the limits). The widths are kept in `localStorage`.
  - Up to 1200px: the sidebar shrinks to an icon rail. Workspaces show as tiles with one or two letters of their name (the full name is the tooltip and the accessible name).
  - Up to 800px: a top bar with a **Menu** button and the app name. Menu opens the full sidebar as a flyout from the left (a modal `<dialog>` over a dimmed backdrop, without the slide under reduced motion); Escape, the backdrop, Close, or choosing an item closes it, and focus returns to Menu. In a session the current image, history, references and chat stack in one column.
  - Library, Trash, Usage and All trash: full width, no rail.
- **Chat box:** the text box, toggles and Details sit on a blue-tinted background. The unsaved-image panel uses the same background.
- **Theme:** System / Light / Dark switch. A pinned choice is saved in the browser and applied before first paint by `static/theme-init.js`.
- **Type:** Geist for the interface, Geist Mono for technical values (model ids, settings, costs). Both self-hosted.
- **Components:** native elements, plus a bits-ui Combobox for the searchable model picker.
- Tokens live in `src/lib/styles/tokens.css`; `scripts/contrast.mjs` measures every colour pair the UI uses.

## Accessibility (WCAG 2.2 AA via A11Y.md "Standard (AA)")

- **Contrast:** 4.5:1 for text and 3:1 for UI elements. Ratios are computed rather than estimated, and the measured pairs are recorded.
- **Focus:** a visible ring at least 2px thick with at least 3:1 contrast. Native buttons only. Buttons are disabled while busy; when the work ends, focus returns to the control that started it. The setup and "open in another tab" screens move focus to their heading.
- **Drag-and-drop is never the only way.** The drop box is also a button that picks files; paste and the source-folder picker work too, and a history image's **Use as reference in…** → **This session** does what dragging it does. References are removed with buttons and can't be reordered (order only breaks ties between references with the same role).
- **Targets:** at least 24px, and 44px for the main actions.
- **Messages** (`src/lib/client/toasts.svelte.ts`, `Toasts.svelte`): what's running, what just happened and errors show as toasts, bottom right on wide screens and across the bottom on narrow ones. Each workspace has one status toast, updated in place (progress becomes the result), and one error toast. A status toast goes 6 seconds after its last change once its task has finished; the countdown pauses on hover or focus. Errors stay until dismissed or until the next action in that workspace clears them. Every toast has a Dismiss button.
- **Announcements:** the newest status is announced through a `role="status"` region and the newest error through `role="alert"`, kept apart from the visible toasts so the Dismiss buttons aren't read out. Confirmations are native `<dialog>`s, and focus returns to the button that opened them.
- **Motion and layout:** reduced motion is the default path, and the layout reflows at 320px. Labels are never placeholder-only.
- **Alt text:** generated images take theirs from the final prompt; references from the cleanup model's note.
- **Report:** `docs/feature-planning/A11Y-REPORT.md`, marked CONDITIONAL (self-verified). Screen-reader testing is listed as not done.

## Development and deploy

- `npm run dev` serves on `127.0.0.1:5198` (exits if taken). `npm run build` writes the static site to `build/` with the app in `index.html`; `npm run start` previews it on `127.0.0.1:5200`. The service worker is only active in the build.
- `npm run check` type-checks the app and, separately, the service worker. `npm test` runs vitest.
- **Deploy:** Netlify builds `main` on every push (`npm test && npm run build`, Node from `.nvmrc`) and serves `build/`. `netlify.toml` rewrites unknown paths to `index.html` and sends the headers a `<meta>` policy can't: `frame-ancestors 'none'`, a path-limited `script-src`, and `X-Robots-Tag: noindex, nofollow` (with a matching `<meta name="robots">` in `app.html` and a `robots.txt` that disallows everything). On the free plan Netlify injects its own script into the page, and that `script-src` blocks it.
- **Domain:** Cloudflare CNAME `imagestudio` → `jaycackowskiimagestudio.netlify.app`, proxied; Netlify verified the subdomain with a TXT record.

## Verification

- `npm run check`, `npm test` and `npm run build` all pass.
- **vitest:**
  - `build-request.ts`: unsupported parameters dropped, illegal values replaced, reference trimming and order, override precedence, byte-identical bodies for identical input.
  - Error classification: which status codes count as transient and which as terminal.
  - Generation: fallback down the chain, terminal stops, the fallback offer, and a billed image that can't be saved.
  - Folder storage (on the in-memory folder): refs, outputs and name clashes, trash, restore, delete forever, empty trash, path refusals, the usage backfill, and a failed save leaving nothing behind.
  - `folder-fsa.ts` (fake handles): write retries, lost access and a vanished folder.
- **playwright-cli** (output under `.playwright-cli/`), Chrome, light and dark at desktop, 390px and 320px, no horizontal scroll. Playwright-driven Chrome can't open the native folder picker, so these runs use an origin-private folder in its place and mock OpenRouter.
- **Plain Chrome** for anything involving a real folder: the folder prompt, permission after reload and restart, install, restore after clearing site data.
- **Paid tests:** only with your go-ahead for that specific test.
