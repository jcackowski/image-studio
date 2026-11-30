# AI Image Studio: technology stack

## At a glance

| Layer | Choice |
|---|---|
| Framework | SvelteKit 3 with Svelte 5 (runes), built by Vite |
| Output | A static single-page app: `@sveltejs/adapter-static`, no server-side rendering (`ssr = false`) |
| Language | TypeScript throughout |
| UI components | Hand-written Svelte components; bits-ui only for the model picker |
| Type | Geist and Geist Mono, bundled with the app (`@fontsource-variable`) |
| Tests | vitest unit tests; `svelte-check` and `tsc` for types |
| Hosting | Netlify, deploying `main` on every push (tests, then build) |
| Browsers | Chrome and Edge (a picked folder); Firefox 111+ and Safari 26+ (the library in browser storage); older browsers are told which to use |
| Zip | `@zip.js/zip.js` for backups and restores, run in the page with the browser's own compression (no workers) |

## How it runs

There is no back end. The browser does everything:

- **Storage: the File System Access API.** Where the browser has `showDirectoryPicker` (Chrome, Edge), you pick a folder at setup and the app reads and writes images and JSON records there directly; its handle is kept in IndexedDB so the app can reopen it on a later visit. Elsewhere (Firefox, Safari) the library is a folder in the browser's Origin Private File System (`navigator.storage.getDirectory()`), written the same way through `createWritable`; `library.txt` beside it names the active folder, so a restore can fill a new folder and switch to it (`src/lib/data/browser-storage.ts`). Both are the same `Folder` (`folder-fsa.ts`). Which kind a browser gets is decided once, in `src/lib/client/library-place.ts`, whose `LibraryPlace` covers everything that differs (finding the folder, permission, what is kept between visits, asking the browser to keep its storage); views only choose their wording by it. The OpenRouter key is kept in IndexedDB. Image records, session files, workspace files and usage lines are checked against their shape when read and before they are written (`src/lib/data/validate.ts`). Each kind has its own format number (`FORMATS` in `src/lib/types.ts`); when a kind's shape changes, a step in `src/lib/data/migrate-steps.ts` converts older files when a library opens (`src/lib/data/migrate.ts`), so the rest of the code only reads the current shape. An open session is one object in the page, changed only by the pure functions in `src/lib/session-changes.ts` and saved whole. Result records are read once and kept in memory (`src/lib/data/records.ts`). The app's own changes to a record update the copy in memory as they are made, and other writes don't touch it. When the window regains focus, only records whose last-modified time changed are read again, in case files were edited outside the app.
- **Models: OpenRouter.** Calls go straight from the browser to `https://openrouter.ai/api/v1`: the image model catalog and prices, image generation, chat completions for prompt cleanup, and key usage. Connecting uses OpenRouter's OAuth PKCE flow, which creates a key with a spending limit. A key can also be pasted in.
- **Offline shell: a service worker.** It caches the app's own files per build, so the installed app opens without a network. Library images never pass through it, and calls to other sites are left to the browser.
- **Backups.** `src/lib/data/zip-library.ts` writes a library (all but `cache/`) as a zip, checks a zip before anything is restored, and restores one into a folder; it works on any `Folder` and stream. `src/lib/data/backup.ts` applies it to the connected library: the zip goes into a temporary file in browser storage, never all in memory, and a restore fills a new folder (browser storage) or an empty picked folder. The browser-storage reminder's rule is `src/lib/client/backup-reminder.ts`; its times are browser preferences.
- **One tab at a time.** Web Locks and a BroadcastChannel make sure only one tab or window uses the folder. Opening the app again offers to move it. The dev server skips this, so changes can be watched in several windows.
- **Security.** A strict Content Security Policy is set in a `<meta>` tag by `vite.config.ts`. It only allows connections to the app itself and openrouter.ai, and images from the app, `data:` and `blob:` URLs. `netlify.toml` adds the rules a `<meta>` tag can't carry.

## Code layout

| Path | What's there |
|---|---|
| `src/routes/` | One route per view: `/` (Library), `/session` and `/session/<id>`, `/recipes` and `/recipes/<id>` (the list and a recipe's editor), `/trash`, `/all-trash`, `/usage`. The layout shows setup until a folder and key are connected, then the app shell around the view. `src/params.ts` holds the session and recipe id matchers. |
| `src/lib/components/` | Svelte components. A larger one is a folder named after it, with an `index.ts` re-export, the root component, its leaf components, and any state or actions it owns (`Studio/` holds the shell and `studio.svelte.ts`, the app state every view reads through context; `Session/`, `Session/Prompts/` (the message box and the list of what was sent), `Recipes/` (the recipe list and editor, with the editor's state in `recipe.svelte.ts`), `Trash/`, `Library/`, `Sidebar/`, `Setup/`, `Usage/`). Small shared pieces (dialogs on `Modal.svelte`, buttons, icons) sit at the top level. |
| `src/lib/client/` | Browser-only helpers: settings and key storage, OAuth, the one-tab lock, image loading and thumbnails, toasts, the per-session `Composer` state, routes, formatting, browser preferences (`prefs.ts`), theme, collapsible sections |
| `src/lib/data/` | The data layer: library folder storage, workspaces, sessions, trash, the OpenRouter client, the model catalog, generation, prompt cleanup and usage. It works on a small `Folder` interface, with an in-memory folder for tests. `api.ts` is what the page calls. |
| `src/lib/` (top level) | Pure logic shared by both: types, config (model lists and defaults), prompt and request building, marked changes and their paste-back (`marks.ts`, `paste-back.ts`: only the marked areas are taken from the model's image), numbering, usage summaries |
| `src/lib/styles/` | Design tokens (colour, type, spacing for light and dark) and global styles |
| `src/service-worker/` | The service worker |
| `scripts/contrast.mjs` | Checks the colour-token pairs against WCAG contrast minimums |
| `scripts/playwright-setup.js` | Starting point for browser tests with `playwright-cli`: a browser-private folder and mocked OpenRouter calls |
| `scripts/playwright-live.mjs` | Starting point for paid browser tests: a browser-private folder, real OpenRouter calls, and a test key from `.env.test.local` |

## Changing the models

Model lists and defaults are in `src/lib/config.ts`:

- `GENERATION_CHAIN`: paid image models tried in order. If one fails with a temporary error, the next is tried automatically; if all fail, the app offers other models and their prices before sending anything.
- `CLEANUP_CHAIN`: free vision models that write the prompt, tried in order after the workspace's chosen cleanup model.
- `ASPECT_INFO`: the aspects a recipe's Always lines can set, with their labels and hints.
- `DEFAULTS`: aspect ratio and resolution used when neither you nor the cleanup model chose one.

Any image model from OpenRouter's catalog can also be picked in the app's model menu. After editing the cleanup instructions in `src/lib/data/cleanup-core.ts`, bump `CLEANUP_PROMPT_VERSION` so cached drafts aren't reused.

## Development and checks

`npm run dev` serves the app on `http://127.0.0.1:5198`. `npm run check` type-checks the app and the service worker and runs the contrast check, `npm test` runs the unit tests, and `npm run build` writes the static site to `build/`. The README lists every command.

Browser testing uses Playwright, started from `scripts/playwright-setup.js`: the folder picker is replaced by a browser-private folder and OpenRouter responses are mocked, so automated runs never spend money. Tests that need real images (does a recipe keep a character the same?) start from `scripts/playwright-live.mjs` instead: nothing is mocked, and the app is connected with the development key read from `.env.test.local` (gitignored, `OPENROUTER_TEST_KEY=…`). The `browser-test` skill in `.claude/skills/` covers running both, with helper scripts.
