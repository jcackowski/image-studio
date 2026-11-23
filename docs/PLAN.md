# AI Image Studio: plan

> On the `browser-pwa` branch the app runs in the browser with no server; `docs/BROWSER-PLAN.md` describes it. The server, host check and Start/Stop sections below describe `main`.

A localhost-only web app for making images with OpenRouter.

Flow:
1. Drop in reference images and type a rough idea.
2. A free open model turns that into a clean prompt.
3. You review the prompt.
4. The request goes to a paid image model, Nano Banana first.

It's a proof of concept to replace the `openrouter-image` skill from a Hermes Agent profile. Hermes stays installed until this proves itself.

## Decisions

| Area | Decision |
|---|---|
| Stack | SvelteKit + Vite, `@sveltejs/adapter-node`, TypeScript |
| Prompt cleanup | Runs in the app's own backend, **free** OpenRouter vision models only |
| Image generation | Paid models. Nano Banana (Gemini image) first; other paid models only after you confirm |
| References | The cleanup model sees dropped images; file names don't matter |
| Review | Cleaned prompt is always shown first: **Send**, **Edit**, or **Revise** with more instructions |
| Access | This PC only (`127.0.0.1`). No login, since nothing else can reach it |
| Start / stop | Start menu **Start** and **Stop** shortcuts run the server hidden, plus a **Stop server** button in the app |
| Host check | Every request must have `Host` set to this app's own `127.0.0.1:<port>`, which blocks DNS-rebinding pages from reaching any route |
| Accessibility | WCAG 2.2 AA, following A11Y.md 2.5.0 "Standard (AA)" |
| Repo | `jcackowski/image-studio` (private) |

## Facts this plan rests on (checked 2026-11-22)

- **Versions** (`npm view`): svelte 5.59.1, @sveltejs/kit 3.4.0, vite 8.3.8, sv 1.7.0, @sveltejs/adapter-node 6.0.5. Node 26.13.1 / npm 11.20.0.
- **Scaffold:** `npx sv create --template minimal --types ts --no-add-ons --install npm <dir>`. Since this folder already holds this file and `.git`, add `--no-dir-check`. ([sv create](https://svelte.dev/docs/cli/sv-create))
- **Private env vars (Kit 3):**
  - Declare them in `src/env.ts` with `defineEnvVars` from `@sveltejs/kit/env`, and import from `$app/env/private`. The `$env/*` modules are deprecated.
  - Dev reads `.env`. Production needs `node --env-file=.env build`.
  - Sources: [environment variables](https://svelte.dev/docs/kit/environment-variables), [adapter-node](https://svelte.dev/docs/kit/adapter-node).
- **adapter-node:** binds `0.0.0.0:3000` by default, so `HOST=127.0.0.1` is required. `BODY_SIZE_LIMIT` defaults to 512kb.
- **`POST /api/v1/images`:**
  - Request fields: `model`, `prompt`, `aspect_ratio`, `resolution`, `n`, `input_references: [{type:"image_url", image_url:{url}}]`, `seed`, and others.
  - Response: `data[].b64_json | url`, `media_type`, `usage.cost`.
  - Failed generations return 502 and aren't billed.
  - Source: [image generation](https://openrouter.ai/docs/guides/overview/multimodal/image-generation).
- **`GET /api/v1/images/models`:** lists each model's `supported_parameters` as `{type:"enum", values}` or `{type:"range", min, max}`. Per-image pricing is at `/api/v1/images/models/{id}/endpoints`.
- **Live catalog:**
  - `google/gemini-nano-banana-2.1`: resolution 1K/2K/4K, 14 aspect ratios, `n` = 1, up to 14 references.
  - Other Gemini image models differ. For example, `gemini-2.5-flash-image` has no resolution option and takes at most 3 references.
- **Free vision models** that support `structured_outputs` and `seed`:
  - `nvidia/nemotron-3.5-super-vl:free`
  - `inclusionai/ling-3.2-flash:free`
  - `particle-ai/particle-1:free`
- **Free model limits:** 20 requests/min. 50/day if under 10 credits were ever purchased, 1000/day otherwise. ([limits](https://openrouter.ai/docs/api/reference/limits))
- **adapter-node shutdown:** `node build` shuts down gracefully on `SIGTERM` or `SIGINT`. It stops taking requests, waits for in-flight ones, and force-closes after `SHUTDOWN_TIMEOUT` (default 30 s). ([adapter-node](https://svelte.dev/docs/kit/adapter-node))
  - Source (6.0.5 `src/index.js`): it registers with `process.on('SIGTERM', graceful_shutdown)` and `process.on('SIGINT', …)`. After the server closes, it calls `process.emit('sveltekit:shutdown', reason)`. It never exits the process itself. ([unpkg](https://unpkg.com/@sveltejs/adapter-node@6.0.5/src/index.js))
- **Signals on Windows:** Node's docs say "Windows does not support signals". Sending `SIGTERM` with `process.kill` causes "unconditional termination". ([process](https://nodejs.org/api/process.html))
  - Tested here (Node 26.13.1): `process.kill(process.pid, 'SIGTERM')` exited with code 1 without running the handler. `process.emit('SIGTERM')` ran the handler and exited cleanly.
- **Built-in CSRF check:** it only covers form submissions (`application/x-www-form-urlencoded`, `multipart/form-data`, `text/plain`), and only in production. JSON endpoints need their own check. SvelteKit has no allowed-hosts setting. ([configuration](https://svelte.dev/docs/kit/configuration))
  - Observed in production: a POST with no body and no `Origin` (as curl and PowerShell send it) is refused with "Cross-site POST form submissions are forbidden" before reaching the route. Scripts therefore send `Content-Type: application/json`.
- **nvm's `node`:** on this machine `node` is an nvm launcher that starts the real `node.exe` as a separate process, so the PID from `Start-Process` is not the server's. The server writes its own PID to `.run/server.pid` instead.
- **Chat completions request fields** ([API reference](https://openrouter.ai/docs/api/api-reference/chat/create-a-chat-completion.md)):
  - Image part: `{ "type": "image_url", "image_url": { "url": "data:image/jpeg;base64,…", "detail": "auto" } }`. Only `url` is required. `url` takes "data: URLs supported". `detail` sits inside `image_url` and can be `auto`, `low`, `high` or `original`.
  - Text part: `{ "type": "text", "text": "…" }`.
  - `provider: { "require_parameters": true }` at the top level of the body. Its description: "Whether to filter providers to only those that support the parameters you've provided." Without it, providers ignore parameters they don't support. ([provider selection](https://openrouter.ai/docs/guides/routing/provider-selection))
  - `response_format: { "type": "json_schema", "json_schema": { "name", "strict", "schema" } }`. Only `name` is required (at most 64 characters).
  - `seed`: an integer.
  - Part order: text first, then images. This advice is documented for the Responses API; the chat-completions page gives none, so we follow it there too. ([image understanding](https://openrouter.ai/docs/guides/overview/multimodal/image-understanding))
  - Accepted image types: png, jpeg, webp, gif.
- **Vite dev server** (8.3.7 docs; [server options](https://vite.dev/config/server-options)):
  - `server.port` defaults to 5173. If the port is taken, Vite tries the next one, unless `server.strictPort: true`, which makes it exit instead.
  - `server.allowedHosts` defaults to allowing `localhost`, `*.localhost` and all IP addresses. Other hostnames are refused, which blocks DNS rebinding in dev. The app's own host check (below) is stricter and runs in both dev and production.
- **Hidden PowerShell:** `powershell.exe -WindowStyle Hidden` is documented ("Valid values are `Normal`, `Minimized`, `Maximized`, and `Hidden`"). The docs don't say whether a window briefly flashes before hiding, so that gets checked by eye. ([about_PowerShell_exe](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_powershell_exe))

## Architecture

The server endpoints hold the API key; the browser never sees it. No runtime dependencies beyond SvelteKit (`fetch`, `node:fs`, `node:crypto`). Dev dependency: vitest.

```
src/env.ts                              OPENROUTER_API_KEY (private), optional LIBRARY_DIR, SOURCE_DIR
src/lib/config.ts                       model chains and defaults
src/lib/server/openrouter.ts            fetch wrapper; errors classed transient (429/5xx/524/529) or terminal (400/401/402/403/413)
src/lib/server/catalog.ts               image-model catalog + per-model pricing, cached in memory (~1h)
src/lib/server/cleanup.ts               free-model chain, structured-output call, result cache
src/lib/server/build-request.ts         pure, deterministic request builder (unit-tested)
src/lib/server/library.ts               refs and outputs on disk, sidecar JSON, listing
src/lib/server/host-check.ts            pure Host-header check (unit-tested)
src/routes/api/models/+server.ts        GET image models with prices
src/routes/api/refs/+server.ts          POST one image -> stored by sha256; GET source-folder images
src/routes/api/cleanup/+server.ts       POST idea + refs + target model (+ instructions, previous draft) -> draft
src/routes/api/generate/+server.ts      POST draft + model + overrides -> images + cost, or a fallback offer
src/routes/api/library/+server.ts       GET past results
src/routes/library/[...path]/+server.ts serve saved images
src/routes/api/health/+server.ts        GET -> { app: "image-studio" }, so the Start script knows it's this app on the port
src/routes/api/shutdown/+server.ts      POST with the shutdown token -> graceful exit (production) or process exit (dev)
src/hooks.server.ts                     host check on every request (handle); at startup: make the shutdown token, write .run/ files
src/routes/+page.svelte                 the app (components in src/lib/components/)
scripts/start.ps1                       start hidden if not running, then open the browser
scripts/stop.ps1                        graceful stop, force-kill fallback
scripts/install-shortcuts.ps1           create the Start menu shortcuts
```

Ported from the Hermes `gen.py` script:
- the model alias table
- catalog lookup by alias, exact id or substring
- encoding references as data URLs
- save-and-report-cost

## Pipeline

The steps run in this order.

1. **References**
   - Each dropped, pasted or picked file is uploaded on its own and stored as `library/refs/<sha256>.<ext>`. Request bodies stay small and duplicates collapse to one file.
   - The browser also makes a JPEG preview of at most 1024px for the cleanup model, to save tokens. The image model gets the original.
2. **Cleanup** (free models only)
   - A chat completion with `temperature: 0`, a fixed `seed`, a versioned system prompt, and a strict JSON schema:
     ```
     { prompt, references: [{ id, role: subject|style|composition|edit-target|other, note }],
       suggested: { aspect_ratio?, resolution? }, questions: [] }
     ```
   - The system prompt includes the target model's allowed parameter values, so its suggestions are always legal.
   - Results are cached by a hash of: system-prompt version, cleanup model, idea, ref hashes, target model and instructions. The same input returns the same draft without a new call.
   - Model chain: nemotron, then ling, then particle. A transient error moves to the next model.
   - If all three fail, the error is shown with a **Use my text as-is** option. Nothing paid is spent.
3. **Build request** (`build-request.ts`, a pure function)
   - Turns the draft, your UI choices and the catalog entry into the exact `/images` request body.
   - Precedence: your UI choices, then the model's suggestion, then the config default.
   - Parameters the model doesn't support, and values outside its allowed list, are dropped and shown as "adjusted".
   - References are trimmed to the model's maximum, in role order: edit-target, subject, style, composition, other. A visible warning says when that happens.
   - Reference notes are added to the prompt in a fixed template ("Image 1 is the subject: …").
4. **Review**
   - Shows the final prompt, the exact settings, the reference order and the estimated cost from endpoint pricing.
   - **Send** generates.
   - **Edit** makes the prompt editable, and Send then uses your text word for word.
   - **Revise** takes more instructions and re-runs cleanup on the previous draft, including any questions the model asked, so the instructions can answer them.
5. **Generate**
   - A transient failure retries automatically down the Nano Banana chain: 2.1, then 3.1-flash, then 3-pro, then 2.5-flash. The chain is configurable.
   - Terminal errors (bad request, out of credits, budget limit) stop with a plain explanation.
   - When the chain runs out, a dialog lists other paid models with their per-image price and what changes in the request. Nothing is sent until you pick one.

## Storage

All under `library/`, which is gitignored. The path can be overridden with an env var.

- `library/refs/<sha256>.<ext>`: reference images.
- `library/outputs/<YYYY-MM>/<title>-<yyyymmdd-hhmmss>.<ext>`: generated images, each with a `.json` sidecar of the same name.
  - `<title>` is the ticket title in lowercase kebab case (`src/lib/slug.ts`). The free cleanup model writes the title in the same call as the prompt; "Use my text as-is" falls back to the idea's first six words. Several images from one request get `-1`, `-2`; a clash in the same second gets `-2`.
  - The sidecar holds: title, idea and final prompt; model and settings; reference ids and cleanup model; cost, tokens (`usage.total_tokens`) and timestamp; `id` (the record's own path) and `parentId` (the result it was refined from, or null).
  - Results saved before titles existed keep their old `<stamp>-<model>` names.
- `library/source/`: put source artwork here. The app lists it, so you can add references without dragging from Explorer.
- `library/trash/`: results deleted in the Library move here, keeping their `outputs/…` paths; the record gets a `trashedAt` time. The **Trash** view (sidebar) lists them newest deletion first:
  - **Restore** moves a result back to `outputs/` and drops `trashedAt`; it refuses if a file already sits at the old path.
  - **Delete forever** removes one result's record and images; **Empty trash** removes everything. Both confirm first, opening on Cancel. Usage totals are unaffected.
  - Trashed images are served from `/library/trash/…`.
- `library/usage/usage.jsonl`: one line per OpenRouter call (images and cleanups) with time, model, cost and tokens. It is separate from the results so spending stays on record after deletes. On first use it is filled in from every existing result, including the trash.
- The gallery reads the sidecars:
  - **Reuse** loads a past result's idea, references and settings back into the form.
  - **Refine** loads the result itself as the image to edit (copied into `refs/`), keeps its prompt with the old "Image N is…" lines stripped, and opens "What should change?". New results record it as their parent.
  - **Version history:** results linked by `parentId` form a series, numbered oldest first (`src/lib/series.ts`). Tiles show "#2 of 3"; History lists every version with "refined from #N" and a Refine button to branch from any of them. A result whose parent is in the trash starts its own series.
  - **Delete** (Library only) asks first, then moves the result to `library/trash/`. Reference images are kept.
  - Recent results, the Library and the Trash share one component (`ResultCollection.svelte`) that shows a grid or a list and only the actions each view passes in. Library and Trash each have a Grid/List switch, remembered per view in the browser.
  - **Series totals:** each series' summed cost and tokens show in the Refining banner, in History, and on the ticket as "Series total after this".

## Usage view

Sidebar → Usage, built from `usage.jsonl` (`src/lib/usage-summary.ts`, unit-tested):
- Totals for today, this week (from Monday), this month and all time: spend, images, tokens, free cleanups.
- OpenRouter's own figures for this key from `GET /api/v1/key` (daily, weekly, monthly and all-time usage, limit left). These include use outside the app and run on UTC.
- Bar charts: daily spend over the last 30 days, and spend by local hour of day. Each has a hover tooltip and a "Show as table" view.
- Tables: spend by model (calls, tokens, per call) and the ten most expensive series.

## Design

- **Style:** a modern app shell in the vein of Zed and Untitled UI. Cool blue-grey neutrals, one electric-blue accent, panels separated by 1px grid lines.
- **Layout (CSS grid, full window at every width):**
  - Desktop: left sidebar (Studio / Library navigation; theme switch and Stop server at its foot), main column, right rail holding the work ticket. Each column scrolls on its own. In the DOM the rail sits inside the centre column, between the composer and Recent results, so Tab reaches the ticket before the results at every width; on wide screens it is pinned (`position: fixed`) over the grid's empty third column.
  - Up to 1200px: the sidebar shrinks to an icon rail.
  - Up to 800px: the sidebar becomes a top bar of icons only (Studio, Library, Trash, Usage, a single theme button that cycles System/Light/Dark, and Stop), which fits at 320px; composer, ticket and recent results stack in one column.
  - Library view: past results full width, no rail.
- **Work ticket:** a plain panel on a blue-tinted background with a full-width Send button.
- **Theme:** System / Light / Dark switch. A pinned choice is saved in the browser and applied before first paint.
- **Type:** Geist for the interface, Geist Mono for technical values (model ids, settings, costs). Both self-hosted, since the app runs offline.
- **Components:** native elements, plus a bits-ui Combobox for the searchable model picker.
- Tokens live in `src/lib/styles/tokens.css`; `scripts/contrast.mjs` measures every colour pair the UI uses.

## Accessibility (WCAG 2.2 AA via A11Y.md "Standard (AA)")

- **Contrast:**
  - 4.5:1 for text and 3:1 for UI elements.
  - Ratios are computed rather than estimated, and the measured pairs are recorded.
- **Focus:** a visible ring at least 2px thick with at least 3:1 contrast. Native buttons only. Buttons are disabled while busy; when the work ends, focus returns to the control that started it.
- **Drag-and-drop is never the only way.** There's also an **Add images** button, paste from the clipboard, and the source-folder picker. References are reordered and removed with buttons.
- **Targets:** at least 24px, and 44px for the main actions.
- **Announcements:**
  - Status updates use `role="status"` and errors use `role="alert"`.
  - The fallback confirmation is a native `<dialog>`, and focus returns to the button that opened it.
- **Motion and layout:** reduced motion is the default path, and the layout reflows at 320px. Labels are never placeholder-only.
- **Alt text:**
  - Generated images take their alt text from the final prompt.
  - References take theirs from the cleanup model's note.
- **Report:** `docs/A11Y-REPORT.md`, marked CONDITIONAL (self-verified), with the measured results, known failures and gaps. Screen-reader testing is listed as not done.

## Setup

1. Scaffold: `npx sv create --template minimal --types ts --no-add-ons --no-dir-check --install npm .`, then add `@sveltejs/adapter-node` and `vitest`.
2. Bind to localhost only:
   - `vite.config.ts` dev server: `host: '127.0.0.1'`, fixed port `5198` with `strictPort`, so the host check knows the dev address.
   - `package.json` script `start`: `node --env-file=.env build`.
   - `.env`: `HOST=127.0.0.1`, `PORT=5199`, `BODY_SIZE_LIMIT=25M`.
3. API key: `.env` (gitignored) holds `OPENROUTER_API_KEY`. `.env.example` is committed.
4. `.gitignore`: `.env`, `library/`, `build/`, `node_modules/`, `.svelte-kit/`, `.playwright-cli/`, `.run/`.
5. Shortcuts: run `scripts/install-shortcuts.ps1` once.
6. `README.md`: what it is, how to run dev and production, how to start and stop it, where files go, and how to change the model chains.

## Starting and stopping

Runtime files live in `.run/` (gitignored): `server.pid`, `shutdown-token`, `server.log`, `server.err.log`.

- **Start shortcut** (`scripts/start.ps1`):
  1. If `GET /api/health` on `127.0.0.1:5199` answers as this app, just open the browser. Clicking Start twice never starts a second copy.
  2. If the port is taken by something else, stop and say so.
  3. If `build/` is missing or older than `src/`, run `npm run build` first.
  4. Start `node --env-file=.env build` directly (not through npm) with `Start-Process -WindowStyle Hidden`, sending output to the `.run/` logs. The server records its own PID in `.run/server.pid` on its first request.
  5. Wait up to 15 s for `/api/health`, then open `http://127.0.0.1:5199`. On timeout, show a message with the error log path.
- **Stop shortcut** (`scripts/stop.ps1`):
  1. If nothing answers, say it isn't running and clear stale `.run/` files.
  2. Send `POST /api/shutdown` as JSON with the token from `.run/shutdown-token`.
  3. If the port is still open after the shutdown timeout, `Stop-Process` the saved PID.
  4. Delete `server.pid` and `shutdown-token`.
- **Stop server button** (at the foot of the sidebar, in dev and production):
  - A native button that sends the same `POST /api/shutdown`. The page gets the token from its server load.
  - If a cleanup or generation is in progress, a native `<dialog>` asks first.
  - Afterwards the page says how to start it again (`npm run dev` in dev, the Start shortcut in production) in a `role="status"` region.
- **How the shutdown endpoint exits:**
  - It answers `202`, then calls `process.emit('SIGTERM')`. That runs adapter-node's graceful shutdown, which lets the in-flight shutdown request finish. A real signal can't be used, because on Windows it kills the process without running the handler (see Facts).
  - `hooks.server.ts` listens for `sveltekit:shutdown`, deletes `server.pid` and `shutdown-token`, and calls `process.exit(0)`. adapter-node doesn't exit the process itself.
  - In dev there is no graceful-shutdown handler, so the endpoint calls `process.exit(0)`, the same as Ctrl+C.
- **Shutdown endpoint protection.** Other websites in your browser can send requests to `127.0.0.1`, and the built-in CSRF check doesn't cover JSON. So on top of the app-wide host check (below), `/api/shutdown` requires:
  - the `x-shutdown-token` header, matching the token made at startup (compared with `crypto.timingSafeEqual`)
  - `Origin`, when present, equal to `http://127.0.0.1:5199`
  - Other sites can't read the token, because the browser's same-origin policy keeps them from reading the page.
- **Shortcuts** (`scripts/install-shortcuts.ps1`): creates an "AI Image Studio" folder in the Start menu (`[Environment]::GetFolderPath('Programs')`, i.e. `%APPDATA%\Microsoft\Windows\Start Menu\Programs`) holding "AI Image Studio - Start" and "AI Image Studio - Stop". They run the scripts hidden. Running the script again replaces them.

## Host check (all routes)

A web page can point its own domain at `127.0.0.1` (DNS rebinding). The browser then treats it as same-origin with this app, and it could call `/api/generate` and spend credits. The request still carries the attacker's domain in `Host`, so checking `Host` stops it.

- The `handle` hook in `src/hooks.server.ts` runs before every route, pages and API alike.
- Allowed `Host`: exactly `127.0.0.1:<port>`, where the port is the one this process listens on (`PORT`, 5199 in production; 5198 in dev). Nothing else, including `localhost`, because the server only binds `127.0.0.1` and the Start shortcut opens that address.
- Anything else gets a plain `403` with no body details, and the request goes no further.
- The check is a pure function (`src/lib/server/host-check.ts`), so it's unit-tested apart from the hook.

## Verification

- `npm run check` and `npm run build` both pass.
- **vitest on `build-request.ts`:**
  - unsupported parameters dropped
  - illegal values replaced
  - reference trimming and order
  - override precedence
  - identical input gives a byte-identical request body
- **vitest on error classification:** which status codes count as transient and which as terminal.
- **vitest on the host check:** accepts `127.0.0.1:<port>`; rejects a missing `Host`, `localhost:<port>`, the wrong port and a foreign domain.
- **vitest on the shutdown check:** rejects a missing or wrong token and a foreign `Origin`; accepts a correct request.
- **Host check, live:** `curl -H "Host: evil.example" http://127.0.0.1:5199/api/models` returns 403; the same request without the override succeeds.
- **Start/stop, by hand:**
  - Start twice: one server process.
  - Stop shortcut: the server exits gracefully, without the force-kill fallback.
  - Stop when it isn't running: a clear message.
  - Port 5199 taken by another app: Start refuses.
  - Start and Stop from the Start menu: no window flashes. If one does, wrap the launch so no console appears, and re-check.
- **Live, free:** one cleanup call with a sample image, then a repeat to confirm the cache returns the same draft.
- **Live, paid (only after asking):** one Nano Banana 2.1 generation at 1K. It confirms that the image saves, the sidecar is written and the gallery shows it. The cost comes from the response.
- **playwright-cli** (output under `.playwright-cli/`):
  - a keyboard-only pass: add a reference with the button, then clean up, review and send
  - the fallback dialog, with a mocked failure
  - the Stop server button: keyboard-reachable, confirmation while busy, status message afterwards
  - 320px reflow
  - light and dark screenshots
  - focus visibility
- **Contrast:** pairs are computed by a script and recorded in `docs/A11Y-REPORT.md`.
