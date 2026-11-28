---
name: whats-new
description: Draft the What's new notes (static/whats-new.json) for a push to main that changes what people using AI Image Studio see, get them approved, and commit them. Use before pushing user-facing work to main, when the whats-new hook asks about a push, or when the user asks to write, update or add What's new or release notes.
---

# What's new notes

Every push to `main` is a release. When it changes what people using the app see, it adds one release to `static/whats-new.json`, and the update banner shows those notes to tabs that missed it. `scripts/whats-new.mjs` does everything except the wording. Don't edit the JSON by hand, except to change or remove existing lines when the user asks; then run `npm test`, which checks the file.

## 1. See what the push contains

```sh
node scripts/whats-new.mjs status
```

It prints, as JSON, the commits not yet on `origin/main` (hash, subject, body), the user-facing files they change, and whether the notes already changed. Work from this output. Read a diff only when a commit message doesn't make the user-facing effect clear, and then only for the files it lists (`git diff origin/main -- <file>`).

If `notesChanged` is true, the notes are already written: say so and stop.

## 2. Draft

Write the lines for this release only. Earlier releases are already in the file.

- **Major features only:** a new capability someone would go looking for or tell a friend about, such as a new tool (Mark changes), a new view or setting, or something that works differently now (a dialog retired and its job moved elsewhere). The bar is high. Never mention:
  - layout, responsive or phone-layout changes, even large ones (the image filling a phone's screen, sheets for History and Chat)
  - navigation, keyboard shortcuts and gestures (stepping through images with arrow keys or swipes)
  - interaction tweaks (what a tap outside a panel does, a bar that opens on click), visual restyles, renamed labels, wording, spacing, small polish
  - fixes, fallbacks and edge cases, refactors, tests, tooling or docs
- **Describe the push's end state, not its commits.** Read the commits as a whole. When a later commit replaces or reworks an earlier one (an image viewer gains arrow keys, then is retired for viewing on the stage), describe what people end up with and why it matters, not the intermediate step. A detail of a bigger change is not a line of its own.
- 1 to 5 lines, each described in the user's terms with the app's names for things (as in `docs/GUIDE.md`).
- One line per feature, however many commits built it. Fewer is better: one strong line beats three small ones.
- Plain text, up to 120 characters, no Markdown or links, sentence case, no full stop needed. Example: "Workspaces can have a description and rules, which every image request follows".

If the push has no major feature (only minor improvements, fixes or internal work), skip to step 3 and recommend **Skip**.

The dialog shows releases from the same day under one date, so a second push on the same day adds its lines to that day's list; don't repeat a feature an earlier release that day already lists.

## 3. Ask

Ask with `AskUserQuestion`, putting the drafted lines in the question: **Add these notes** / **Skip (internal push)**. The user edits lines through "Other".

- **Skip:** leave the file alone, and tell the user the push can go ahead without notes. They approve it when the hook asks.
- **Add:** go on to step 4 with the approved lines.

## 4. Write and commit

```sh
node scripts/whats-new.mjs add "First line" "Second line"
```

It checks the limits, adds the release with the current time as its id, and keeps the newest 5. If it exits with "Not added: …", fix the lines it names and run it again. Then commit `static/whats-new.json` alone, with the message `Add What's new notes`. Push only if the user has chosen to.
