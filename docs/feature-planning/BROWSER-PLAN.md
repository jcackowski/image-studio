# Browser-only version: plan

Issue #15. A static, installable web app (PWA) that runs entirely in Chrome or Edge. Each user's browser calls OpenRouter with their own key and keeps every record in a folder they pick on their own PC. No server, no accounts.

Built on the `browser-pwa` branch and merged into `main` on 2026-11-23, replacing the local server app. `docs/feature-planning/PLAN.md` describes the app as it is now.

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
| Hosting | Netlify, at `imagestudio.jaycackowski.com` (DNS at Cloudflare). GitHub Pages was refused: "Your current plan does not support GitHub Pages for this repository" (the repo is private) |
| `main` | Merged from `browser-pwa` on 2026-11-23, replacing the local server app. #13 (an encrypted key for the local app) was written for the server version |

## Facts this plan rests on (checked 2026-11-23)

- **Feasibility (issue #15):** from a browser on `127.0.0.1`, Chrome 158: `GET /api/v1/models` and a free chat completion returned `200`; `/api/v1/images` preflight returned `204` with `access-control-allow-origin: *`; the folder picker wrote a PNG; a manifest and service worker passed Chrome's installability check. Step 1 below records the paid test of the rest.
- **Step 1 results** (2026-11-23, Chrome 158.0.8127.36, a fresh profile with no automation, the static build on `http://127.0.0.1:5200`, a test folder on a local NTFS drive):
  - **Real `/images` call from the browser:** works. Nano Banana 2.1 at 1K, about $0.041 per image. The image came back in the response; DevTools showed no request to any host other than `openrouter.ai` and `127.0.0.1`. The usage log matched OpenRouter's `GET /key` figure to the cent ($0.081582 for two images).
  - **Folder prompt:** Chrome asks "Allow this site to edit files? … will be able to edit files in <folder>" with only **Allow** and **Don't Allow**. No "every visit" option was offered.
  - **Permission:** kept across a reload (the app opens straight away). Lost after a full browser restart: the setup screen shows, and **Open library** brings the prompt back. So in a plain tab it's one Allow per browser session. The installed app (step 10) behaves the same: after closing every window and launching it from its Start menu shortcut, it shows setup, and **Open library** brings back the same Allow / Don't Allow prompt.
  - **Restore:** after "Clear site data", pasting the key and picking the same folder brought back the Library, Trash and Usage unchanged.
  - **Write failures:** on a brand-new file, `close()` intermittently fails with `InvalidStateError` ("…the state had changed since it was read from disk"), leaving the file empty and no `.crswap` behind. Measured at 4 of 40 and 1 of 120 writes, at any size from 100 KB and any extension. Retrying with a new stream on the same handle recovered every failure (1 of 120, 0 lost). The cause outside Chrome is unknown; Defender real-time scanning and Windows Search were running.
  - **Playwright can't test the picker:** Playwright-driven Chrome intercepts file dialogs (`Page.setInterceptFileChooserDialog`), and `showDirectoryPicker` then rejects at once with `AbortError`. Real-folder checks need a plain Chrome.
- **adapter-static** ([docs](https://svelte.dev/docs/kit/adapter-static), [SPA](https://svelte.dev/docs/kit/single-page-apps)): 4.0.1 peers on `@sveltejs/kit ^3.0.0-next.0` (`npm view`). In Kit 3 the adapter goes in `sveltekit({ adapter })` in `vite.config`. An SPA sets `export const ssr = false` in the root layout and `fallback: '200.html'` (avoid `index.html`, because it can clash with prerendered pages). This app prerenders nothing and uses `fallback: 'index.html'`, so hosts serve it at `/`. It only works with no `+server`, `+page.server` or `+layout.server` files.
- **Service worker** ([docs](https://svelte.dev/docs/kit/service-workers)): `src/service-worker.ts` (or `src/service-worker/index.ts`) is bundled and registered automatically in production builds only. Kit 3 imports: `self` from `$app/service-worker`, `version` from `$app/env`, `immutable` and `assets` from `$app/manifest`. `$service-worker` is the Kit 2 module.
- **Safe writes** ([createWritable](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemFileHandle/createWritable)): changes "won't be reflected in the file … until the stream has been closed", typically via a temporary file that replaces the target on close. `keepExistingData: true` copies the existing file into the temp file first (used for appends). MDN does not say what happens if the tab closes before `close()`. Closing a tab mid-write wasn't tested directly; a failed `close()` (see step 1 results) left the target empty and no swap file. Records are written last, so an empty image without a record never shows up.
- **Permissions** ([requestPermission](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemHandle/requestPermission), [queryPermission](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemHandle/queryPermission), [File System API](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API)): handles can be stored in IndexedDB. A handle read back from IndexedDB "is also likely to" report `prompt`. `requestPermission` needs a user gesture (a button press), so the app asks when **Open library** is clicked rather than on load.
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
  library-image.ts      libUrl(path): object URLs for images in the folder; forgetImages() frees them after a move or delete
  session.ts            one tab at a time: a Web Lock, taken over with steal and announced on a BroadcastChannel
src/lib/components/
  Setup.svelte          key and folder; reconnect; also opened from the sidebar's "Folder and key"
  Studio.svelte         the app (what +page.svelte was)
src/routes/+layout.ts   ssr = false
src/routes/+page.svelte unsupported message, setup, or the studio
```

```
src/service-worker/     caches the build and static/ per version; the shell when offline (own tsconfig, WebWorker types)
static/manifest.webmanifest, icon.svg, icon-maskable.svg, icons/*.png
static/theme-init.js    the pre-paint theme script, a file so the CSP can forbid inline scripts
```

### Installable app, offline start and CSP

- **Install criteria** ([web.dev](https://web.dev/articles/install-criteria)): a manifest with `name` or `short_name`, 192px and 512px icons, `start_url`, and `display` of `standalone` (or `fullscreen`, `minimal-ui`, `window-controls-overlay`); served over HTTPS (`127.0.0.1` also worked); no `prefer_related_applications`. The page doesn't mention a service worker. Chrome's `Page.getInstallabilityErrors` reported no manifest errors, and the app installed in Chrome 158 with its own window and icon.
- **Icon:** the app's "studio" glyph in white on the accent blue; `icon.svg` is also the favicon, linked from `app.html` so Chrome no longer requests `/favicon.ico`. The maskable icon keeps the glyph inside the central safe zone.
- **Service worker:** precaches `immutable` and `assets` from `$app/manifest`, plus the shell fetched as `/`. It doesn't fetch `200.html`, because `vite preview` returns 404 for that name, and one failed precache throws away the whole registration. Navigations try the network first and fall back to the cached shell. Precached files are matched with `ignoreVary: true`: the host sends `Vary: Origin`, and module scripts are requested with an `Origin` header while the precache fetch wasn't, so they would never match. There's no `skipWaiting`, so a new version takes over only after every tab of the old one is closed. Offline (checked in Playwright Chrome) the app opens, the Library shows from the folder, and only the model catalog reports an error.
- **CSP** (`csp` in `vite.config.ts`, mode `hash`): SvelteKit puts it in a `<meta http-equiv>` tag in `index.html` with the hash of its own inline start-up script. Policy: `default-src 'self'`; `script-src 'self'` plus that hash; `style-src 'self' 'unsafe-inline'` (components use inline style attributes); `img-src 'self' data: blob:`; `connect-src 'self' https://openrouter.ai`; `object-src 'none'`; `base-uri 'self'`; `form-action 'none'`. Checked in Chrome: a `fetch` to another host and an injected inline script were both blocked, and the normal flow raised no violations. Per the Kit docs, a meta-tag CSP ignores `frame-ancestors`, `report-uri` and `sandbox`; those need real headers from the host, which `netlify.toml` sends (`frame-ancestors 'none'`, plus `object-src` and `base-uri` again).
- **Images stay inline:** `/images` requests send `response_format: 'b64_json'`. Per the [OpenRouter guide](https://openrouter.ai/docs/guides/overview/multimodal/image-generation), that is the default, and `url` would return a signed link on another host, which the CSP would block after the image was paid for.

Removed on this branch: `src/routes/api/`, `src/routes/library/`, `src/hooks.server.ts`, `src/env.ts`, `.env.example`, `src/routes/+page.server.ts`, the host and shutdown checks, the Stop server button, and the Start/Stop scripts.

### Folder layout

Unchanged from `library/`: `refs/`, `outputs/<yyyy-mm>/`, `trash/outputs/…`, `source/`, `usage/usage.jsonl`, `cache/cleanup/`. The `SOURCE_DIR` override goes away; the source folder is `source/` inside the picked folder.

### Writes

- Every file is written with `createWritable` and `close()`, so a half-written file never replaces a good one.
- Write order keeps a result findable if the tab closes mid-way: images first, record last. Trash and restore copy images, write the new record, then delete the old record, then the old images.
- Appending to `usage.jsonl` uses `keepExistingData: true` and writes at the end.
- All folder writes go through one queue in the page (`queued` in `context.ts`), so two operations in the same tab never interleave. Only one tab or window uses the library at a time (see Hardening).
- A failed save removes the files it had created, so no empty image is left behind. A record is written last, so a result is never listed without its images.

## Implementation steps

Status as of 2026-11-23.

1. **Paid feasibility test.** *Done, except the installed app (needs step 10).* Results are under Facts. It found the intermittent write failure, fixed by retrying in `folder-fsa.ts`. It also found that a billed image which then failed to save went unlogged; it's now logged, and the error says it was billed. Spent $0.1227: one image lost to the write bug and two saved.
2. **Move logic out of `lib/server/`.** *Done.* Now `src/lib/data/`; `cacheKey` hashes with `crypto.subtle` and is async.
3. **Folder layer.** *Done.* Interface, File System Access and memory implementations, write queue; unit tests.
4. **Library and usage on a Folder.** *Done.* Same behaviour as the server; unit tests on the memory folder for refs, outputs, name clashes, trash, restore, delete forever, empty trash, path refusals and the usage backfill.
5. **OpenRouter from the browser.** *Done.* Key from `context.ts`. CORS preflight checked on 2026-11-23 for `/chat/completions`, `/images` and `/key`: `204`, `access-control-allow-origin: *`, and `Authorization`, `Content-Type` and `X-Title` are allowed.
6. **`api.ts`.** *Done.*
7. **Setup screen and settings.** *Done.* With a saved folder whose permission is `prompt`, **Open library** asks for it again (it needs the click). **Folder and key** in the sidebar reopens it; Cancel returns to the app as it was.
8. **Switch the page over.** *Done.*
9. **Remove the server.** *Done.* `adapter-static` 4.0.1 (the fallback is now `index.html`, see step 12); `npm run start` previews the build on 5200.
10. **Installable app and CSP.** *Done.* Manifest, icons, service worker, offline start and CSP are described under Architecture. Installing doesn't keep folder access across a restart (see Facts). Fixed along the way: Studio loaded the model list and the library together, so with no network the Library looked empty; they now load separately.
11. **Hardening.** *Done.*
    - **One tab at a time:** a second tab or window shows "AI Image Studio is open in another tab" with **Use it here**. Using it takes the [Web Lock](https://developer.mozilla.org/en-US/docs/Web/API/LockManager/request) (`steal`) and announces it on a `BroadcastChannel`, because the docs don't say how the old holder is told. The old tab drops its folder, so nothing more is written from it, and shows "was opened in another tab". Checked in Chrome both ways round. Work still running in the old tab fails rather than finishing.
    - **Billed but not saved:** the image is kept in the page with **Try saving again**, **Download** and **Discard**, and leaving the page asks first. Its cost was logged when it was made, so a later save adds no second usage line. Checked in Chrome by making `close()` fail more often than the retry allows.
    - **Folder errors:** a missing file inside the folder is still normal, but when the folder itself is gone the app says it may have been moved, renamed or deleted. Before, a moved folder just looked like an empty library. Lost access is explained the same way. Checked in Chrome by deleting the folder (an origin-private one, standing in for a real folder); lost access is only unit-tested.
    - **Image memory:** object URLs are freed when results move to or from the trash, are deleted, or the trash is emptied.
    - **Empty images:** a failed save deletes what it created. Older leftovers (like the one from step 1) are left alone.
12. **Hosting and deploy.** *Done.* Netlify, https://imagestudio.jaycackowski.com, deployed from `main` on every push (from `browser-pwa` until the merge).
    - **Netlify docs, checked 2026-11-23:** `netlify.toml` overrides the UI settings. The Node version comes from `.nvmrc` ("any version that `nvm` can install"; the default is 24). A subdomain on outside DNS is a CNAME to `<site>.netlify.app`, and Let's Encrypt certificates are issued automatically. Static files default to `Cache-Control: public, max-age=0, must-revalidate`. The docs don't say whether a private personal repo can be linked on the Free plan, or whether Cloudflare's proxy should be off.
    - **In the repo:** `netlify.toml` (build `npm test && npm run build`, publish `build/`, rewrite `/*` to `/index.html`, the CSP header, `application/manifest+json` for the manifest, a year's cache for `/_app/immutable/*`) and `.nvmrc` (26).
    - **Domain:** Cloudflare CNAME `imagestudio` → `jaycackowskiimagestudio.netlify.app`, **Proxied**, the same as `jaycackowski.com` and `www`. Netlify asked for a TXT record (`subdomain-owner-verification`) before it would attach the subdomain. Visitors get Cloudflare's certificate. Netlify serves only its default `*.netlify.app` certificate for this name, so turning the proxy off would need Netlify to issue one first. Cloudflare's SSL mode wasn't checked; Full or Full (strict) keeps the Cloudflare-to-Netlify leg encrypted.
    - **Netlify's injected script:** on the free plan Netlify adds `<script async src="/.netlify/scripts/hud?variant=public" data-account-tier="free" …>` to the page for browsers (not for `curl`): its "badge and owner toolbar". It's same-origin, so `script-src 'self'` would let it run in the page that holds the key. The header policy therefore allows scripts only from `/_app/` and `/theme-init.js` on the two site hostnames, plus `'unsafe-inline'`, which defers to the `<meta>` policy's hash, and `worker-src 'self'`. Checked live: the tag is still injected, the script is refused, and no badge frame appears.
    - **Checked live** (2026-11-23, Chrome 158): Playwright Chrome with OpenRouter mocked ran setup, cleanup, save, Library, Trash, Usage, service worker control and offline start with no errors, and Chrome's install check reported none. Frames from other sites and requests to other hosts were blocked. In a plain Chrome window, an existing library folder opened with its past results, the app installed, and Chrome's prompt was still only **Allow** / **Don't Allow**. After a full restart, the installed app asked again. So over real HTTPS too, it's one Allow per browser session, in a tab or installed.
13. **Docs.** *Done.* `README.md` and `docs/feature-planning/PLAN.md` describe the browser app. `docs/feature-planning/A11Y-REPORT.md` is a record of a test run on the server version, with a note on what has changed since.

## Verification

- Each step: `npm run check`, `npm test`, `npm run build`.
- UI steps: `playwright-cli` in Chrome, light and dark, desktop, 390px and 320px, no horizontal scroll.
- Full run, clean Chrome profile: paste key, pick folder, clean up, generate, delete, restore, clear site data, reconnect, everything is back, install as an app.
- Paid tests needed: optional, one image from the live site (about $0.041) to confirm a real generation there. Generation itself was already proven from the browser in step 1. Needs your go-ahead.
- Done so far (2026-11-23), Chrome via `playwright-cli`, static build on 5200: setup, cleanup, generate, delete, restore, reload, Usage, Folder and key, and the unsupported-browser message all work. The folder was an origin-private stand-in for the native picker (which can't be automated), and `/key`, `/chat/completions` and `/images` were mocked, so nothing was spent. The model catalog and prices came live from OpenRouter. No horizontal scroll at 1440, 390 and 320px, light and dark.
