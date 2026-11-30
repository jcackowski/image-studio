# AI Image Studio: overview

## What it is

AI Image Studio is a personal tool for making and refining images with paid image models on [OpenRouter](https://openrouter.ai), Google's Nano Banana by default. You describe an image in a message, and each later message says what to change in it. Every version is kept, so you can go back to any earlier one and carry on from there.

It is a single-page web app that runs entirely in the browser. It is live at https://imagestudio.jaycackowski.com, runs in Chrome, Edge, Firefox and Safari (including on phones), and can be installed as a desktop app from Chrome or Edge.

## Goals

- **Your files, on your device.** Everything you make is saved as ordinary files: images, their prompts and settings, sessions and a spending log. In Chrome and Edge they go in a folder you pick, which can be browsed or moved like any other. Browsers without a folder picker (Firefox, Safari, phones) keep the same files in the browser's own storage for the site, and a backup zip is their copy outside it. The app never keeps a copy on a server.
- **No server, no account.** The app is static files. It calls OpenRouter directly from the browser with your own key, so nothing passes through a server of ours and there is nothing to sign up for beyond OpenRouter.
- **No surprise spending.** Image generation costs money, so you see an estimate before you send and the actual cost afterwards. Prompt cleanup and image planning use free models by default, with a paid model offered when they are slow. All spending is logged and broken down in the Usage view.
- **Iterating, not one-shot prompting.** The work is organised around refining one image at a time. You draw around the parts of the current image to change and say what to change there; everything else stays exactly as it was. Typing a change to the whole image is a fallback, one message at a time, since each whole-image redraw loses some quality. You add only the reference images you choose, and earlier images stay one click away.
- **Accessible.** The interface targets WCAG 2.2 AA: keyboard use throughout, visible focus, checked colour contrast, and a click alternative for anything you can drag.

## Main ideas

| Term | Meaning |
|---|---|
| **Library folder** | The folder you pick at setup, or a folder in browser storage where there is no picker. Holds everything the app saves; see "Where files go" in `docs/GUIDE.md`. |
| **Backup** | One zip of the whole library, made and restored from Settings; the only copy outside the browser of a library kept in browser storage. |
| **Workspace** | A project. Each has its own Library of sessions and its own Trash. **Default** always exists. |
| **Session** | One image being worked on: its prompts (the messages you sent), its references board, its recipes and settings, and every image made in it (its **Outputs**). |
| **Current image** | The image the next message changes. Each new image becomes the current one; **Work on this** picks another. |
| **Shot** | One chain of edits inside a session. **New shot** starts another from scratch; Outputs groups images by shot. |
| **References** | Images you add to a session's board for the model to use, ticked per message. |
| **Recipe** | A reusable starting point, shared by every workspace: Always lines that must hold in every image, the references that show them, and default settings. A session started from one, or one it is applied to, gets a copy, which keeps a character, style or place the same across sessions. |
| **Marked changes** | Areas circled on the current image with **Mark changes**, each with what to change there; only those areas change. The model is sent the image, a copy with the areas outlined and numbered, and the references switched on, which a note can name by number. Only the marked areas are taken from the model's image and blended in, so the rest stays pixel for pixel. Recipe lines aren't sent with marks. |
| **Clean up** | An optional step that rewrites your message with a vision model before you send it. It never spends money on images and never sends on its own. |
| **Plan image** | For a long story: asks which moment to show and a few questions about it, then writes the first prompt. Long typed text must be planned before it can be sent. |
| **Trash** | Deleted sessions, images and workspaces wait here until restored or deleted for good. Deleting never removes spending records. |

## Where to read next

- `README.md`: requirements, quick start and development commands.
- `docs/GUIDE.md`: setting up, everyday use, and where files go.
- `docs/STACK.md`: the technology stack, how the code is organised, and how to change the models.
