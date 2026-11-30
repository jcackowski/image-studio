---
name: browser-test
description: Run AI Image Studio in a playwright-cli browser to check a change, either mocked (free, the default) or live against OpenRouter (paid images). Use for any UI check, the "before calling work done" pass, a paid image test, or when the user asks to test, verify or try something in the app. Covers starting each mode, copying a test library in, helper scripts (send and wait, session state, layout and overflow check, test folder contents), and the problems that cost time before.
---

# Browser tests for AI Image Studio

The rules (paid calls need the user's go-ahead per test; never touch the user's real library) are in `CLAUDE.local.md`. This skill is how to run the tests. Use the `playwright-cli` skill for the CLI itself. Scripts are in `.claude/skills/browser-test/scripts/`, called `$S` below. Keep new helpers there, not in `.playwright-cli/`, whose files don't last.

## Pick the mode

| Mode | Use for | Cost |
|---|---|---|
| Mocked | Any UI or flow check. Images are 1x1 pixels; Plan, drafting and naming get fixed answers; Clean up fails on purpose | Free |
| Live | Whether real models do the right thing: image results, real drafting, Plan, Clean up | Images are paid; chat calls on free models are free |

Free live calls (drafting Always lines, Plan, Clean up on free models, the key check) don't need asking. Before any image in live mode, tell the user how many images and the expected cost (about $0.04 each for Nano Banana 2.1 at 1K) and wait for a yes.

## Start

Dev server first: `npm run dev` (`http://127.0.0.1:5198`, exits if it's already running).

**Mocked:**
```sh
playwright-cli open --headed
playwright-cli run-code --filename=scripts/playwright-setup.js
```
Then click **Choose folder** and **Open library**. The library is `pw-library`. After a full reload, go to `http://127.0.0.1:5198/?dev-key` (the placeholder key is only kept in memory).

**Browser storage** (the library kept in the browser, as in Firefox and Safari): after the setup script, go to `http://127.0.0.1:5198/?dev-key&browser-storage`. The picker is removed for the rest of that tab's life, reloads included, and the library is the browser's own `library` folder. Pasting any key under **Use my own API key** (the mock accepts it) keeps it across reloads. Firefox runs the same way: `playwright-cli -s=firefox open --browser=firefox --headed`, then the setup script and that address.

**Live:** needs `.env.test.local` with `OPENROUTER_TEST_KEY=`. If it's missing, ask the user to create it; never read, print or copy the key.
```sh
playwright-cli open --headed          # a new browser, not one that ran the mocked setup
node scripts/playwright-live.mjs
```
It prints `Connected…` or `Setup failed: <reason>` (exit code 1). The library is `pw-live-library`, and the key stays saved until the browser closes, so plain reloads work (no `?dev-key`).

**Starting from real data:** copy a library folder in, then reload:
```sh
node $S/copy-library.mjs .scratch/recipes-test-library pw-live-library   # or pw-library for mocked
playwright-cli goto http://127.0.0.1:5198/
```
`.scratch/recipes-test-library` holds Mara sessions and images, and the Mara E2E and Ink wash recipes. The copy in the browser can be changed freely. Copy before testing, not after: files with the same name (`usage/usage.jsonl`, the Default workspace) are replaced.

**Production** (https://imagestudio.jaycackowski.com/, to check a deploy): both modes work there with the service worker running. It tests what's deployed from `main`, not local changes, and needs no dev server.
- Live: `node scripts/playwright-live.mjs https://imagestudio.jaycackowski.com/` in a new browser.
- Mocked: run `playwright-setup.js`, go to the production address, and paste a made-up key (`sk-or-v1-fake`) under **Use my own API key**, since production ignores `?dev-key`. A request the mocks miss then fails with a 401 instead of costing money.
- Use the production address for every `goto`. Reloads keep the key and folder in both modes, and `copy-library.mjs` works the same.
- To run a mocked and a live browser side by side, give the mocked one its own session (`playwright-live.mjs` and `copy-library.mjs` drive the default one): `playwright-cli -s=prodmock open --headed`, then `-s=prodmock` on each command.

## Helpers

Run with `playwright-cli run-code --filename=$S/<name>`:

- `folder.js`: what the test folder holds (file counts, recipes, session titles, last usage lines). **Run it before a paid send** (see "Folder emptied" below).
- `state.js`: the open session: chat with markers, Working on line, shots and frames, recipe pills, reference pills (ticked, with their Image N tooltip text), status and alerts.
- `send.js`: sends the message box's text (or "Test message N") and waits up to 115 s for the image, a failure or a dialog. Paid in live mode.
- `layout-check.js`: whether the page scrolls sideways, and what overflows in an open dialog.
- `mark-one.js`: from a session asking for marks, opens Mark changes (opening a collapsed phone box first), taps one area and writes its note, then Done, leaving the box in its marked state.

For one-off steps, pass code inline: `playwright-cli run-code "async (page) => { … }"`. Select by role and name (`getByRole('button', { name: 'Apply recipe…' })`). When a name matches several elements, filter by text or use `.first()`.

## The pass before calling UI work done

The visual part is the `design-review` skill: each touched view or dialog in light and dark at 1440, 390 and 320 px, measured, screenshotted and looked at, with objective faults fixed and subjective ones reported. Set the theme first in Settings (`/settings`, the gear at the foot of the sidebar), then go back to the view. `layout-check.js` stays for a quick overflow check on its own.

Also run `npm run check`, `npm test`, `npm run build`, and `npx @sveltejs/mcp svelte-autofixer <file>` on each touched `.svelte`/`.svelte.ts` file.

## Problems that cost time before

- **Page scripts have no Node.** `run-code` functions can't use `require`, `process` or the file system. Anything needing a file or a secret is done from a Node wrapper (as `playwright-live.mjs` and `copy-library.mjs` do), which writes a temporary script.
- **Buttons change name while busy.** "Open library" becomes "Checking…", and a line's sparkle ("Update from #N" / "Write from #N") is disabled while any line is being written. Wait on the state you want (a dialog closing, text appearing), not on a button by name.
- **New session is a link** on the Library view: `getByRole('link', { name: 'New session', exact: true })`. A button locator waits out its 30 s timeout.
- **Production logs one console error, on purpose:** the security policy in `netlify.toml` blocks Netlify's injected `/.netlify/scripts/hud`. Any other error is real.
- **Save as recipe's sparkle buttons** answer through the status line: wait for "Updated …", "Wrote …", "… already matches" or "Couldn't …" rather than for the button. The mock marks an update "Updated: ".
- **Long waits.** Image generation and free models can take 20–60 s. Give `run-code` calls a 130 s Bash timeout, and keep each `waitForFunction` under that.
- **Free models fail sometimes** ("Every model tried failed"). Try once more before treating it as a bug.
- **"The library folder … can't be found"** after the dev server reloaded code: the page holds a stale folder handle. `playwright-cli goto` the app again.
- **Folder emptied.** Once, the private test folder was found empty in the middle of a live run, with no cause found (the app can't delete the library folder itself). The first sign was the error above. Check with `folder.js` before paid sends, and copy the library in again if needed.
- **`npm run check` reloads the dev page,** which drops `?dev-key` in mocked mode: go to the URL with `?dev-key` again.
- **The dev server refuses files under `.scratch/` (403)** at `/@fs/…`. Don't change its config; `copy-library.mjs` gets around it.
- **Playwright WebKit on Windows has no browser storage:** `navigator.storage.getDirectory()` fails with UnknownError even in a persistent profile, so browser-storage libraries can't be tested in WebKit here. Safari needs a real device.
- **Firefox tabs can lose the browser-storage flag** (it lives in `sessionStorage`): if setup shows the folder wording, open the `browser-storage` address again.
- **Shell heredocs with several files** can be mangled by the Bash tool. Write files with the file tools.

## Reporting

Say which mode was used, what each image showed (look at a screenshot; don't guess), what each one cost (the toast, or `folder.js`'s usage lines), and the total.
