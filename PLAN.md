# Image Studio: plan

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
- **Still to confirm before coding:**
  - the exact nesting of `provider.require_parameters`
  - the chat-completions `image_url` content-part shape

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
src/routes/api/models/+server.ts        GET image models with prices
src/routes/api/refs/+server.ts          POST one image -> stored by sha256; GET source-folder images
src/routes/api/cleanup/+server.ts       POST idea + refs + target model (+ instructions, previous draft) -> draft
src/routes/api/generate/+server.ts      POST draft + model + overrides -> images + cost, or a fallback offer
src/routes/api/library/+server.ts       GET past results
src/routes/library/[...path]/+server.ts serve saved images
src/routes/+page.svelte                 the app (components in src/lib/components/)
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
   - **Revise** takes more instructions and re-runs cleanup on the previous draft.
5. **Generate**
   - A transient failure retries automatically down the Nano Banana chain: 2.1, then 3.1-flash, then 3-pro, then 2.5-flash. The chain is configurable.
   - Terminal errors (bad request, out of credits, budget limit) stop with a plain explanation.
   - When the chain runs out, a dialog lists other paid models with their per-image price and what changes in the request. Nothing is sent until you pick one.

## Storage

All under `library/`, which is gitignored. The path can be overridden with an env var.

- `library/refs/<sha256>.<ext>`: reference images.
- `library/outputs/<YYYY-MM>/<stamp>-<model>-<n>.<ext>`: generated images, each with a `.json` sidecar holding:
  - the idea and final prompt
  - model and settings
  - reference ids and cleanup model
  - cost and timestamp
- `library/source/`: put source artwork here. The app lists it, so you can add references without dragging from Explorer.
- The gallery reads the sidecars. **Reuse** loads a past result's settings and references back into the form.

## Design

- **Concept: a light table.**
  - References sit like slides on a lit surface.
  - The cleaned prompt appears as a work ticket you sign off.
  - Results land in a contact sheet below.
- The visual boldness goes into the review ticket; everything else stays quiet.
- The token system (palette, type scale, layout) gets drafted and reviewed before components are written.
- Fonts are self-hosted, since the app runs offline. Light and dark modes are both supported.

## Accessibility (WCAG 2.2 AA via A11Y.md "Standard (AA)")

- **Contrast:**
  - 4.5:1 for text and 3:1 for UI elements.
  - Ratios are computed rather than estimated, and the measured pairs are recorded.
- **Focus:** a visible ring at least 2px thick with at least 3:1 contrast. Native buttons only.
- **Drag-and-drop is never the only way.** There's also an **Add images** button, paste from the clipboard, and the source-folder picker. References are reordered and removed with buttons.
- **Targets:** at least 24px, and 44px for the main actions.
- **Announcements:**
  - Status updates use `role="status"` and errors use `role="alert"`.
  - The fallback confirmation is a native `<dialog>`, and focus returns to the button that opened it.
- **Motion and layout:** reduced motion is the default path, and the layout reflows at 320px. Labels are never placeholder-only.
- **Alt text:**
  - Generated images take their alt text from the final prompt.
  - References take theirs from the cleanup model's note.
- **Report:** `A11Y-REPORT.md` is delivered marked CONDITIONAL (self-verified). Screen-reader testing is listed as not done.

## Setup

1. Scaffold: `npx sv create --template minimal --types ts --no-add-ons --no-dir-check --install npm .`, then add `@sveltejs/adapter-node` and `vitest`.
2. Bind to localhost only:
   - `vite.config.ts` dev server: `host: '127.0.0.1'`.
   - `package.json` script `start`: `node --env-file=.env build`.
   - `.env`: `HOST=127.0.0.1`, `PORT=5199`, `BODY_SIZE_LIMIT=25M`.
3. API key: `.env` (gitignored) holds `OPENROUTER_API_KEY`. `.env.example` is committed.
4. `.gitignore`: `.env`, `library/`, `build/`, `node_modules/`, `.svelte-kit/`, `.playwright-cli/`.
5. `README.md`: what it is, how to run dev and production, where files go, and how to change the model chains.

## Verification

- `npm run check` and `npm run build` both pass.
- **vitest on `build-request.ts`:**
  - unsupported parameters dropped
  - illegal values replaced
  - reference trimming and order
  - override precedence
  - identical input gives a byte-identical request body
- **vitest on error classification:** which status codes count as transient and which as terminal.
- **Live, free:** one cleanup call with a sample image, then a repeat to confirm the cache returns the same draft.
- **Live, paid (only after asking):** one Nano Banana 2.1 generation at 1K. It confirms that the image saves, the sidecar is written and the gallery shows it. The cost comes from the response.
- **playwright-cli** (output under `.playwright-cli/`):
  - a keyboard-only pass: add a reference with the button, then clean up, review and send
  - the fallback dialog, with a mocked failure
  - 320px reflow
  - light and dark screenshots
  - focus visibility
- **Contrast:** pairs are computed by a script and recorded in `A11Y-REPORT.md`.
