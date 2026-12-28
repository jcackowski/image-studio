# AI Image Studio

A web app for making images with [OpenRouter](https://openrouter.ai). Each image you work on is a session: you describe it in a message, a paid image model (Nano Banana by default) makes it, and each further message says what to change in it.

It runs entirely in your browser. Calls go straight from the browser to OpenRouter with your own key, and everything you make is saved as files on your device: in a folder you pick (Chrome, Edge), or in the browser's own storage (Firefox, Safari), with a zip backup. There is no server and no account.

Live at https://imagestudio.jaycackowski.com.

This is a personal project, shared as is. Issues and pull requests aren't accepted.

## Requirements

- Chrome or Edge (the library is a folder you pick), or Firefox 111+ or Safari 26+, including iPhone and iPad (the library is kept in the browser; back it up from Settings). Older browsers show a message instead.
- An OpenRouter account with credits. Setup can create the account; images are paid per use (about $0.04 for a 1K Nano Banana 2.1 image).

## Quick start

1. Open the app.
2. Choose **Connect OpenRouter** (or paste a key you already have under **Use my own API key**).
3. **Choose folder** (Chrome, Edge), then **Open library**, and allow the browser to edit files in it. In Firefox and Safari there is no folder to choose; **Restore from backup…** can start from a backup.
4. **New session**: describe the image and **Send**. Each further message says what to change.

## Development

```sh
npm install
npm run dev      # http://127.0.0.1:5198, reloads on save
npm run check    # type-check, plus the colour contrast check
npm test         # unit tests (vitest)
npm run build    # static site into build/
npm run start    # serve build/ on http://127.0.0.1:5200
```

## License

Copyright (C) 2026 Jay Cackowski. Licensed under the [GNU Affero General Public License v3.0](LICENSE): if you share a modified version, or let people use one over a network, you have to offer them its source code.
