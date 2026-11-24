# AI Image Studio

A local web app for making images with [OpenRouter](https://openrouter.ai). Each image you work on is a session: you describe it in a chat, a paid image model (Nano Banana by default) makes it, and each further message says what to change in it.

It runs entirely in your browser. Calls go straight from the browser to OpenRouter with your own key, and everything you make is saved as files in a folder you pick on your PC. There is no server and no account.

Live at https://imagestudio.jaycackowski.com. `docs/feature-planning/PLAN.md` describes how it works; `docs/feature-planning/BROWSER-PLAN.md` records the move from the earlier local-server version (issue #15).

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

- **Workspaces:** keep projects apart. Each workspace has its own Library of sessions, Trash and source folder. The **Workspaces** section of the sidebar lists them; click one to make it current (its Library opens), **New workspace…** to add one, and the pencil or trash on the current one, also at the right of the Library heading, to rename or delete it. **Default** is always there for one-off images. The app remembers the last workspace you used in this browser.
- **Library:** the workspace's sessions, most recently changed first, as a grid or a list, each with its current image, title, number of images and total cost. Click one to open it; **New session** starts one.
- **A session:** the current image large in the centre, the **Refinement history** under it, then the **References** board, and the chat in the right rail. Refinement history, References and the message box each have a chevron at the top right that hides them (the message box to leave more room for the messages); each choice is remembered in this browser. Everything is saved in the library folder: the messages, references, pins and settings.
  - **Clean up** (optional): rewrites the message in the text box with a vision model, free by default, for you to check, edit or **Undo cleanup**; it never sends. After the first image it writes an instruction for what to change in the current image, and describes the pinned parts so they're kept closely. The first cleanup names the session. Pick the model in Details; a paid one's cost is logged in Usage.
  - **Chat:** type a message and **Send** (or Ctrl+Enter). The first message makes a new image from its text and any references you tick. After that, each message is sent with the current image as an instruction for what to change; earlier messages and prompts are not sent. Each sent message shows the references and pins it used, and its image with the cost.
  - **References for this message:** one toggle per image on the board; unticked ones are left out of the next message and stay on the board.
  - **Keep from #N:** a pin for each part of the current image (subject, pose, composition, camera, setting, lighting, colour, style, text); pinned parts are kept and everything else follows your message. Subject is pinned to start. Pinning composition, camera and setting together edits the image in place; otherwise a new picture is drawn.
  - **Details** (under the text box): image model, Clean up model, aspect, resolution (a refinement keeps the current image's unless you choose), the estimated cost, and anything the model will adjust or leave out.
  - **Refinement history:** every image in the session, newest first, numbered, with "from #N" when it was made from an earlier one. Each message refines the latest image, which has a strong edge (black in light mode, white in dark). Each image has three buttons, named by their tooltips:
    - **Continue from this** (eye): makes that image the one you refine; it turns blue and the latest loses its edge. Press it again to go back to the latest. Your next image becomes the latest.
    - **Use as reference in…** (→): puts it on a references board: **This session**, another session, or a **New session**. Dragging the image onto the **Add, paste or drop images** box puts it on this session's board too.
    - **Delete** (×): moves it to the Trash, after asking. If it was the one you picked, the latest becomes current again.

    Click an image, or the large current image, to open it full size in a dialog with **Download**.
  - **References:** only images you add: click the **Add, paste or drop images** box to pick files, drop files or history images on it, paste, pick from the workspace's source folder (listed with its path), or **Use as reference in…** → **This session** from the history. They stay in the order you added them; **×** removes one. New images are never added on their own.
  - The session is named by its first cleanup, or after its first message; the pencil by its heading renames it, and the trash button beside it deletes it (it asks first): the session and all its images go to the Trash together, and the Library opens. You can leave a session while it's generating: the image lands in that session, and a dot on the workspace's tile shows it's still working.
- **Trash:** the current workspace's deleted sessions, then images deleted on their own, most recently deleted first. **Restore session** brings a session back with all its images (including any deleted from it earlier); **Restore** puts one image back in its session; **Delete forever** removes the files from the folder; **Empty trash**, in a row above, removes everything. Each asks first.
- **All trash:** deleted sessions and results from every workspace, each labelled with its workspace. **Restore** puts them back in their own workspace. **Empty trash** permanently deletes every deleted session, result and workspace, after a warning that lists what will go; source folders stay on disk.
- **Deleting a workspace:** the trash button beside the current workspace's name, or at the right of the Library heading, then **Delete workspace** to confirm. The workspace and its results go to the trash together; **Restore workspace** in All trash brings them back, and **Delete forever** removes them for good (its source artwork folder stays on disk). Default can't be deleted.
- **Usage:** what you've spent today, this week, this month and overall; daily and time-of-day charts; spend by model and by series; and OpenRouter's own figures for your key. The **Workspace** filter shows one workspace's spend.

Paid generations show an estimate in Details before you send (per-image price, or the average of your past images for token-priced models like Nano Banana) and the actual cost afterwards. Results saved before sessions existed stay in the folder and count in Usage, but aren't listed in the Library.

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
