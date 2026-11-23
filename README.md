# AI Image Studio

A local web app for making images with [OpenRouter](https://openrouter.ai). You add reference images and type a rough idea; a free vision model turns that into a clean prompt with a short title; you review it on a work ticket; then a paid image model (Nano Banana by default) generates the image.

It runs on this PC only (`127.0.0.1`) and has no login. Your API key stays on the server and never reaches the browser.

## Requirements

- Windows (the Start/Stop scripts use PowerShell; the app itself is plain Node)
- Node.js and npm (built and tested with Node 26.13.1)
- An OpenRouter API key

## Setup

```sh
npm install
copy .env.example .env
```

Put your key in `.env` after `OPENROUTER_API_KEY=`. The other settings in `.env`:

| Setting | Default | What it does |
|---|---|---|
| `HOST` | `127.0.0.1` | Keep this; it stops other devices from reaching the app |
| `PORT` | `5199` | Port for the production server |
| `BODY_SIZE_LIMIT` | `25M` | Largest upload (reference images) |
| `LIBRARY_DIR` | `./library` | Where references, images and the usage log are kept |
| `SOURCE_DIR` | `<library>/source` | Folder of artwork listed under "Source folder" |

Then create the Start menu shortcuts once:

```sh
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\install-shortcuts.ps1
```

## Starting and stopping

**Everyday use:** Start menu → **AI Image Studio** → **AI Image Studio - Start**. It builds the app if the code changed, starts the server hidden, and opens http://127.0.0.1:5199. If it's already running, it just opens the browser.

To stop it, use **AI Image Studio - Stop**, or **Stop server** at the bottom of the app's sidebar. Both shut down gracefully, letting a running request finish first.

From a terminal, the same scripts take `-NoBrowser` and `-Quiet` (print messages instead of showing message boxes):

```sh
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\start.ps1 -NoBrowser -Quiet
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\stop.ps1 -Quiet
```

Server output goes to `.run\server.log` and `.run\server.err.log`.

## Development

```sh
npm run dev      # http://127.0.0.1:5198, reloads on save
npm run check    # type-check
npm test         # unit tests (vitest)
npm run build    # production build into build/
npm run start    # run the build on PORT (what the Start shortcut does, minus hiding)
```

The dev server always uses port 5198 and exits if it's taken. Stop it with Ctrl+C or the **Stop server** button.

## Using it

- **Studio:** pick the image model, add references (Add images, paste, drag and drop, or the source folder) and type your idea, then **Clean up prompt**. The free model writes the prompt and a title, labels each reference (subject, style, image to edit, …), and may suggest an aspect ratio or resolution. Review the work ticket, then **Send**, **Edit** (your text is sent word for word) or **Revise** (tell the model what to change).
- **Refine:** on any result, loads that image as the image to edit, keeps its prompt and settings, and asks what should change. New images join its series as versions; **History** shows every version and lets you branch from any of them.
- **Library:** every result with its settings and cost, as a grid or a list. **Reuse** loads an old idea, references and settings; **Delete** moves a result to the Trash.
- **Trash:** deleted results, most recently deleted first, as a grid or a list. **Restore** puts one back in the Library; **Delete forever** removes one from disk; **Empty trash** removes them all. Both ask first.
- **Usage:** what you've spent today, this week, this month and overall; daily and time-of-day charts; spend by model and by series; and OpenRouter's own figures for your key.

Free cleanup models don't cost anything. Paid generations show an estimate on the ticket before you send (per-image price, or the average of your past images for token-priced models like Nano Banana) and the actual cost afterwards.

## Where files go

Everything below is in `library/` (or `LIBRARY_DIR`) and is not committed to git.

| Path | Contents |
|---|---|
| `outputs/<yyyy-mm>/` | Generated images as `<title>-<yyyymmdd-hhmmss>.<ext>`, each with a `.json` record of the same name (prompt, model, settings, references, cost, tokens, parent version) |
| `refs/` | Reference images, stored once each under their SHA-256 hash |
| `source/` | Your own artwork, listed under "Source folder" |
| `trash/` | Deleted results, keeping their `outputs/…` paths; restore them from the Trash view |
| `usage/usage.jsonl` | One line per OpenRouter call, kept even when images are deleted; the Usage view reads it |
| `cache/` | Saved cleanup drafts, so the same input doesn't call the model twice |

## Changing the models

Model lists and defaults are in `src/lib/config.ts`:

- `GENERATION_CHAIN`: paid image models tried in order. If one fails with a temporary error, the next is tried automatically; if all fail, the app offers other models and their prices before sending anything.
- `CLEANUP_CHAIN`: free vision models that write the prompt, tried in order.
- `DEFAULTS`: aspect ratio and resolution used when neither you nor the cleanup model chose one.

Any image model from OpenRouter's catalog can also be picked in the app's model menu. After editing the cleanup instructions in `src/lib/server/cleanup-core.ts`, bump `CLEANUP_PROMPT_VERSION` so cached drafts aren't reused.
