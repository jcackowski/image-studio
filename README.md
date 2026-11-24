# AI Image Studio

A local web app for making images with [OpenRouter](https://openrouter.ai). You add reference images and type a rough idea; a free vision model turns that into a clean prompt with a short title; you review it on a work ticket; then a paid image model (Nano Banana by default) generates the image.

It runs entirely in your browser. Calls go straight from the browser to OpenRouter with your own key, and everything you make is saved as files in a folder you pick on your PC. There is no server and no account.

Live at https://imagestudio.jaycackowski.com. `docs/PLAN.md` describes how it works; `docs/BROWSER-PLAN.md` records the move from the earlier local-server version (issue #15).

## Requirements

- Chrome or Edge on a computer. Other browsers can't save to a folder you pick, so they show a message instead.
- An OpenRouter account with credits. Setup can create the account; images are paid per use (about $0.04 for a 1K Nano Banana 2.1 image).

## First run

1. Open the app.
2. Pick a suggested spending limit ($5, $10 or $20) and choose **Connect OpenRouter**. OpenRouter asks you to sign in or create an account, then to approve a new key with that limit and a 90-day expiry, and sends you back. To use a key you already have instead, open **Use my own API key** and paste it.
3. **Choose folder**: an empty folder, or a `library` folder from the earlier local-server version, which keeps your past results.
4. **Open library**. The browser asks to let the page edit files in that folder; allow it.

The browser remembers the key and the folder. Untick **Remember on this device** on a shared computer: the key is then forgotten when the page is closed or reloaded. If the browser asks for folder access again on a later visit, choose **Open library** and allow it. **Settings** in the sidebar changes either one.

**Install as an app** (optional, tested in Chrome): use the install icon at the right of the address bar. It opens in its own window and starts without a network; it only needs one for OpenRouter calls. Like a browser tab, it asks for folder access again after the browser is restarted.

It works in one tab or window at a time. Opening it a second time offers **Use it here**, which moves it from the other one.

If an image is paid for but can't be saved to the folder, it stays on screen with **Try saving again** and **Download** until you save, download or discard it.

The key is kept in this browser's storage (IndexedDB) and is only sent to `openrouter.ai`. **Settings** shows how much of the key's limit is left and when it expires. **Remove key** deletes it from this browser (the folder stays chosen; the app reopens once you connect again); the key itself works until it expires unless you delete it on OpenRouter. Clearing the site's data forgets the key and the folder, not your files: pick the same folder and connect again.

## Development

```sh
npm install
npm run dev      # http://127.0.0.1:5198, reloads on save
npm run check    # type-check
npm test         # unit tests (vitest)
npm run build    # static site into build/
npm run start    # serve build/ on http://127.0.0.1:5200
```

On the dev server, `http://127.0.0.1:5198/?dev-key` opens the library without an OpenRouter key. Nothing is saved, and OpenRouter calls fail with 401. The production build ignores the parameter.

The build is plain static files in `build/`, with the app in `index.html`. It's hosted on Netlify at https://imagestudio.jaycackowski.com, which deploys `main` on every push. `netlify.toml` holds the build command (tests, then build), the Node version comes from `.nvmrc`, and it also sets the security headers that a `<meta>` tag can't.

## Using it

- **Workspaces:** keep projects apart. Each workspace has its own Studio, Library, Trash and source folder. The **Workspaces** section of the sidebar lists them; click one to make it current, **New workspace…** to add one, and the pencil or trash on the current one, also at the right of the Studio and Library headings, to rename or delete it. **Default** is always there for one-off images. The app remembers the last workspace you used in this browser.
- **Work in progress:** each workspace keeps its own idea, references, settings and work ticket, in this browser, through a reload or restart. You can switch while a cleanup or image is running: it finishes in its own workspace, and a dot on that workspace's tile shows it's still working.
- **Studio:** pick the image model and the prompt cleanup model (free by default; any OpenRouter model that reads images can be chosen per workspace), add references (Add images, paste, drag and drop, or the workspace's source folder, listed below the references with its path) and type your idea, then **Clean up prompt**. The free model writes the prompt and a title, labels each reference (subject, style, image to edit, …), and may suggest an aspect ratio or resolution. Review the work ticket, then **Send**, **Edit** (your text is sent word for word) or **Revise** (tell the model what to change).
- **Refine:** on any result, loads that image, keeps its prompt and settings, and asks what should change. **Keep from #N** has a pin for each part of the image (subject, pose, composition, camera, setting, lighting, colour, style, text); pinned parts are kept and everything else follows your instructions. Subject is pinned to start, and pins stay set while you refine within one series. Pinning composition, camera and setting together edits the image in place; otherwise a new picture is drawn. New images join its series as versions; **History** shows every version and lets you branch from any of them.
- **Library:** every result with its settings and cost, as a grid or a list. **Reuse** loads an old idea, references and settings; **Delete** moves a result to the Trash.
- **Trash:** the current workspace's deleted results, most recently deleted first, as a grid or a list. **Restore** puts one back in the Library; **Delete forever** removes its files from the folder; **Empty trash**, in a row above the list, removes them all. Both ask first.
- **All trash:** deleted results from every workspace, each labelled with its workspace. **Restore** puts a result back in its own workspace. **Empty trash** permanently deletes every trashed result and every deleted workspace, after a warning that lists what will go; source folders stay on disk.
- **Deleting a workspace:** the trash button beside the current workspace's name, or at the right of the Studio or Library heading, then **Delete workspace** to confirm. The workspace and its results go to the trash together; **Restore workspace** in All trash brings them back, and **Delete forever** removes them for good (its source artwork folder stays on disk). Default can't be deleted.
- **Usage:** what you've spent today, this week, this month and overall; daily and time-of-day charts; spend by model and by series; and OpenRouter's own figures for your key. The **Workspace** filter shows one workspace's spend.

Free cleanup models don't cost anything; a paid cleanup model's cost is logged in Usage. Paid generations show an estimate on the ticket before you send (per-image price, or the average of your past images for token-priced models like Nano Banana) and the actual cost afterwards.

## Where files go

Everything is in the folder you picked.

| Path | Contents |
|---|---|
| `outputs/<yyyy-mm>/` | Generated images as `<title>-<yyyymmdd-hhmmss>.<ext>`, each with a `.json` record of the same name (prompt, model, settings, references, cost, tokens, parent version, workspace) |
| `refs/` | Reference images, stored once each under their SHA-256 hash |
| `source/` | Your own artwork, listed under "Source folder": files directly in `source/` for Default, and `source/<name>/` for each other workspace |
| `workspaces/<id>/workspace.json` | One small file per workspace: its name, when it was made, and its source folder |
| `workspaces/<id>/sessions/<session id>.json` | One file per session: its title, current image, references board, settings, pins and chat messages |
| `trash/` | Only in libraries with results deleted before trashing became a flag in the record: those results, at their `outputs/…` paths. Restore or delete them from the Trash view |
| `usage/usage.jsonl` | One line per OpenRouter call, kept even when images are deleted; the Usage view reads it |
| `cache/` | Saved cleanup drafts, so the same input doesn't call the model twice, and Library thumbnails (`cache/thumbs/`). Safe to delete; it's rebuilt as needed |

## Changing the models

Model lists and defaults are in `src/lib/config.ts`:

- `GENERATION_CHAIN`: paid image models tried in order. If one fails with a temporary error, the next is tried automatically; if all fail, the app offers other models and their prices before sending anything.
- `CLEANUP_CHAIN`: free vision models that write the prompt, tried in order after the workspace's chosen cleanup model.
- `ASPECT_INFO`, `DEFAULT_PINS`, `LAYOUT_ASPECTS`: the aspects you can pin when refining, which are pinned to start, and which together keep the layout.
- `DEFAULTS`: aspect ratio and resolution used when neither you nor the cleanup model chose one.

Any image model from OpenRouter's catalog can also be picked in the app's model menu. After editing the cleanup instructions in `src/lib/data/cleanup-core.ts`, bump `CLEANUP_PROMPT_VERSION` so cached drafts aren't reused.
