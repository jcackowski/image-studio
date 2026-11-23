# Browser-only version: plan

Issue #15. A static, installable web app (PWA) that runs entirely in Chrome or Edge. Each user's browser calls OpenRouter with their own key and keeps every record in a folder they pick on their own PC. No server, no accounts.

Built on the `browser-pwa` branch. `main` stays the local server app until the PoC is judged.

## Decisions

Taken from the issue's recommendations; each can be revisited after the PoC.

| Area | Decision |
|---|---|
| Browsers | Chrome and Edge only. Others get a "use Chrome or Edge" message |
| Storage | The picked folder is the only real copy. Same layout as `library/`, so an existing library opens as is |
| Browser storage | IndexedDB holds the folder handle and the key; `localStorage` keeps view preferences. All of it is cheap to rebuild |
| Key | Stored by the browser in IndexedDB, no passphrase. The setup screen advises a spending limit on the key |
| Key exposure | Sent only to `openrouter.ai`. A strict Content Security Policy and no third-party scripts |
| Build | `@sveltejs/adapter-static` with an SPA fallback, `ssr = false`. No server code |
| Hosting | Not chosen yet (step 12). Any static host works |
| `main` | Unchanged. #13 stays open for the local app |

## Facts this plan rests on (checked 2026-11-23)

- **Feasibility (issue #15):** from a browser on `127.0.0.1`, Chrome 158: `GET /api/v1/models` and a free chat completion returned `200`; `/api/v1/images` preflight returned `204` with `access-control-allow-origin: *`; the folder picker wrote a PNG; a manifest and service worker passed Chrome's installability check. A real `/images` call, permission persistence and restore after clearing site data are **not** tested yet.
- **adapter-static** ([docs](https://svelte.dev/docs/kit/adapter-static), [SPA](https://svelte.dev/docs/kit/single-page-apps)): 4.0.1 peers on `@sveltejs/kit ^3.0.0-next.0` (`npm view`). In Kit 3 the adapter goes in `sveltekit({ adapter })` in `vite.config`. An SPA sets `export const ssr = false` in the root layout and `fallback: '200.html'` (avoid `index.html`). It only works with no `+server`, `+page.server` or `+layout.server` files.
- **Service worker** ([docs](https://svelte.dev/docs/kit/service-workers)): `src/service-worker.ts` (or `src/service-worker/index.ts`) is bundled and registered automatically in production builds only. Kit 3 imports: `self` from `$app/service-worker`, `version` from `$app/env`, `immutable` and `assets` from `$app/manifest`. `$service-worker` is the Kit 2 module.
- **Safe writes** ([createWritable](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemFileHandle/createWritable)): changes "won't be reflected in the file … until the stream has been closed", typically via a temporary file that replaces the target on close. `keepExistingData: true` copies the existing file into the temp file first (used for appends). MDN does not say what happens if the tab closes before `close()`; to be checked in step 1.
- **Permissions** ([requestPermission](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemHandle/requestPermission), [queryPermission](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemHandle/queryPermission), [File System API](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API)): handles can be stored in IndexedDB. A handle read back from IndexedDB "is also likely to" report `prompt`. `requestPermission` needs a user gesture (a button press), so the app shows a **Reconnect folder** button rather than asking on load.
- **Deleting** ([removeEntry](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemDirectoryHandle/removeEntry)): `recursive: true` removes a folder and its contents; baseline since March 2023.
- **Moving:** `FileSystemHandle.move()` could not be verified (MDN page 404). Moves are done as copy, then delete the original, using only the documented calls above.
- **SvelteKit `$lib/server`:** modules under `src/lib/server/` cannot be imported by client code, so the ported modules move out of that folder. (From memory, not checked against Kit 3 docs; moving them is needed anyway since nothing is server-side any more.)

## Architecture

The app's data operations are plain functions the page calls, in `src/lib/data/`. They work on a `Folder`, so the same code runs on the picked folder in Chrome and on an in-memory folder in tests.

```
src/lib/data/
  folder.ts             Folder interface (read, write, append, list, remove, size), path checks, copy, walk, serial queue
  folder-fsa.ts         Folder over a FileSystemDirectoryHandle (File System Access API)
  folder-memory.ts      Folder in memory, for tests
  context.ts            the connected Folder and key; the write queue every change goes through
  hash.ts               SHA-256 via crypto.subtle
  library.ts            refs, outputs, trash, cache on the Folder
  usage.ts              usage.jsonl on the Folder, plus GET /key
  openrouter.ts         fetch wrapper; errors classed transient or terminal
  catalog.ts, cleanup.ts, cleanup-core.ts, build-request.ts, generate.ts
  api.ts                what the page calls: models(), library(), trash(), addRefFile(), cleanup(), preview(), generate(), usage() …
src/lib/client/
  settings.ts           IndexedDB: folder handle and key; permission check and request; folder picker
  library-image.ts      libUrl(path): object URLs for images in the folder
src/lib/components/
  Setup.svelte          key and folder; reconnect; also opened from the sidebar's "Folder and key"
  Studio.svelte         the app (what +page.svelte was)
src/routes/+layout.ts   ssr = false
src/routes/+page.svelte unsupported message, setup, or the studio
```

Still to add (step 10): `src/service-worker.ts`, `static/manifest.webmanifest`, icons.

Removed on this branch: `src/routes/api/`, `src/routes/library/`, `src/hooks.server.ts`, `src/env.ts`, `.env.example`, `src/routes/+page.server.ts`, the host and shutdown checks, the Stop server button, and the Start/Stop scripts.

### Folder layout

Unchanged from `library/`: `refs/`, `outputs/<yyyy-mm>/`, `trash/outputs/…`, `source/`, `usage/usage.jsonl`, `cache/cleanup/`. The `SOURCE_DIR` override goes away; the source folder is `source/` inside the picked folder.

### Writes

- Every file is written with `createWritable` and `close()`, so a half-written file never replaces a good one.
- Write order keeps a result findable if the tab closes mid-way: images first, record last. Trash and restore copy images, write the new record, then delete the old record, then the old images.
- Appending to `usage.jsonl` uses `keepExistingData: true` and writes at the end.
- All folder writes go through one queue in the page (`queued` in `context.ts`), so two operations in the same tab never interleave. Two tabs open at once is a known gap (step 11).

## Implementation steps

Status as of 2026-11-23.

1. **Paid feasibility test.** *Not started; needs your go-ahead.* Past Nano Banana 2.1 images in `usage.jsonl` cost $0.040–$0.050 each. From the PoC build in Chrome: one real `/images` call; whether folder permission survives a reload, a browser restart, and an installed app; restore after clearing site data; what a tab closed mid-write leaves behind.
2. **Move logic out of `lib/server/`.** *Done.* Now `src/lib/data/`; `cacheKey` hashes with `crypto.subtle` and is async.
3. **Folder layer.** *Done.* Interface, File System Access and memory implementations, write queue; unit tests.
4. **Library and usage on a Folder.** *Done.* Same behaviour as the server; unit tests on the memory folder for refs, outputs, name clashes, trash, restore, delete forever, empty trash, path refusals and the usage backfill.
5. **OpenRouter from the browser.** *Done.* Key from `context.ts`. CORS preflight checked on 2026-11-23 for `/chat/completions`, `/images` and `/key`: `204`, `access-control-allow-origin: *`, and `Authorization`, `Content-Type` and `X-Title` are allowed.
6. **`api.ts`.** *Done.*
7. **Setup screen and settings.** *Done.* With a saved folder whose permission is `prompt`, **Open library** asks for it again (it needs the click). **Folder and key** in the sidebar reopens it; Cancel returns to the app as it was.
8. **Switch the page over.** *Done.*
9. **Remove the server.** *Done.* `adapter-static` 4.0.1 with `fallback: '200.html'`; `npm run start` previews the build on 5200.
10. **Installable app and CSP.** Manifest, icons, service worker (app shell cache keyed by `version`), CSP `connect-src 'self' https://openrouter.ai` plus whatever image URLs `/images` returns (to check in step 1).
11. **Hardening.** Web Locks or a lock file for two tabs; clearer errors when the folder is moved or permission is revoked; revoke object URLs no longer shown.
12. **Hosting and deploy.** Pick a static host, deploy, retest over real `https://`.
13. **Docs.** README is updated for the browser app; PLAN.md still describes the server app and needs the same pass.

## Verification

- Each step: `npm run check`, `npm test`, `npm run build`.
- UI steps: `playwright-cli` in Chrome, light and dark, desktop, 390px and 320px, no horizontal scroll.
- Full run, clean Chrome profile: paste key, pick folder, clean up, generate, delete, restore, clear site data, reconnect, everything is back, install as an app.
- Paid tests needed: step 1 (one image, about $0.05 going by past costs). Each needs your go-ahead.
- Done so far (2026-11-23), Chrome via `playwright-cli`, static build on 5200: setup, cleanup, generate, delete, restore, reload, Usage, Folder and key, and the unsupported-browser message all work. The folder was an origin-private stand-in for the native picker (which can't be automated), and `/key`, `/chat/completions` and `/images` were mocked, so nothing was spent. The model catalog and prices came live from OpenRouter. No horizontal scroll at 1440, 390 and 320px, light and dark.
