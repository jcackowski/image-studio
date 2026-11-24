# Accessibility report

> **Scope:** this run tested the earlier local-server version. Since then (see `docs/feature-planning/BROWSER-PLAN.md`): **Stop server** became **Folder and key**; the setup screen, the "open in another tab" screen and the unsaved-image panel were added, and were checked for no horizontal scroll at 1440, 390 and 320px in light and dark (their colour pairs are already in `scripts/contrast.mjs`, and the two screens move focus to their heading), but not given the full checks below; and file errors now come from the page rather than a server.

**Status: CONDITIONAL (self-verified).** Target: WCAG 2.2 AA, following A11Y.md 2.5.0 "Standard (AA)". The developer checked everything below with scripts and an automated browser. No one has done an independent audit or tested with assistive technology.

- **Checked:** 2026-11-23
- **Browser:** Chromium driven by `playwright-cli` 0.1.25, headed, against the dev server (`127.0.0.1:5198`)
- **Widths:** 1440px, 390px and 320px
- **Themes:** light and dark (`<html data-theme>`)
- **Mocked calls:** `/api/cleanup` and `/api/generate` were mocked in the browser, so no check depended on a live model. The one exception is a single approved paid generation, listed under Known gaps.

## Summary

| Area | Result |
|---|---|
| Colour contrast (tokens) | Pass: 40 of 40 pairs |
| Keyboard operation of the main flow | Pass |
| Focus order | Pass |
| Focus visible | Pass on every focusable control checked |
| Fallback dialog | Pass |
| Reflow at 320px | Pass |
| Reduced motion | Pass |
| Target size (2.5.8, 24px minimum) | Pass |
| Screen readers | **Not tested** |

## Contrast

Measured by `node scripts/contrast.mjs` from `src/lib/styles/tokens.css`. The script reported "All pairs pass" for these values.

| Pair | Tokens | Min | Light colours | Light | Dark colours | Dark |
|---|---|---|---|---|---|---|
| Text on the chrome | `text` / `bg` | 4.5 | #0e1523 / #f3f6fa | 16.84 | #e5eaf3 / #0b0f17 | 15.89 |
| Text on panels | `text` / `surface` | 4.5 | #0e1523 / #ffffff | 18.26 | #e5eaf3 / #111723 | 14.86 |
| Text on wells and hover | `text` / `surface-2` | 4.5 | #0e1523 / #eaeff6 | 15.80 | #e5eaf3 / #182031 | 13.49 |
| Ticket text | `text` / `ticket` | 4.5 | #0e1523 / #e9effc | 15.84 | #e5eaf3 / #121d36 | 13.86 |
| Selected nav item | `text` / `accent-soft` | 4.5 | #0e1523 / #e3ebfe | 15.28 | #e5eaf3 / #16244a | 12.56 |
| Secondary text on the chrome | `text-2` / `bg` | 4.5 | #4a566b / #f3f6fa | 6.83 | #9aa5ba / #0b0f17 | 7.73 |
| Secondary text on panels | `text-2` / `surface` | 4.5 | #4a566b / #ffffff | 7.41 | #9aa5ba / #111723 | 7.23 |
| Secondary text on the ticket | `text-2` / `ticket` | 4.5 | #4a566b / #e9effc | 6.43 | #9aa5ba / #121d36 | 6.75 |
| Primary button label | `accent-text` / `accent` | 4.5 | #ffffff / #1d5bf0 | 5.52 | #050b1a / #4f86ff | 5.79 |
| Links and accent text on panels | `accent` / `surface` | 4.5 | #1d5bf0 / #ffffff | 5.52 | #4f86ff / #111723 | 5.28 |
| Primary button edge on the ticket | `accent` / `ticket` | 3 | #1d5bf0 / #e9effc | 4.79 | #4f86ff / #121d36 | 4.93 |
| Error text on panels | `danger` / `surface` | 4.5 | #c22a3e / #ffffff | 5.68 | #ff7a8a / #111723 | 7.18 |
| Adjustment notes on the ticket | `danger` / `ticket` | 4.5 | #c22a3e / #e9effc | 4.93 | #ff7a8a / #121d36 | 6.70 |
| Success text on panels | `ok` / `surface` | 4.5 | #17804f / #ffffff | 4.96 | #4fd08f / #111723 | 9.18 |
| Control outlines on panels | `control` / `surface` | 3 | #7a879b / #ffffff | 3.64 | #66748c / #111723 | 3.79 |
| Control outlines on the chrome | `control` / `bg` | 3 | #7a879b / #f3f6fa | 3.36 | #66748c / #0b0f17 | 4.06 |
| Control outlines on the ticket | `control` / `ticket` | 3 | #7a879b / #e9effc | 3.16 | #66748c / #121d36 | 3.54 |
| Focus ring on panels | `focus` / `surface` | 3 | #1d5bf0 / #ffffff | 5.52 | #6e9bff / #111723 | 6.66 |
| Focus ring on the chrome | `focus` / `bg` | 3 | #1d5bf0 / #f3f6fa | 5.09 | #6e9bff / #0b0f17 | 7.12 |
| Focus ring on the ticket | `focus` / `ticket` | 3 | #1d5bf0 / #e9effc | 4.79 | #6e9bff / #121d36 | 6.21 |

The script covers token pairs only. Colours inside generated images, reference thumbnails and the browser's native controls (select menus, scrollbars) are not measured.

## Keyboard

**Main flow, keyboard only (1440px): pass.** Every step was done with Tab, Shift+Tab, Enter, the arrow keys and typing:

1. Choose a model in the model picker by typing, then ArrowDown and Enter.
2. Add a reference with **Add images**, then pick the file in the file chooser.
3. Type an idea and press **Clean up prompt**.
4. Tab to the ticket and reach **Send**, **Edit** and **Revise**.

**Focus after busy actions: pass.** Buttons are disabled while an upload, cleanup or generation runs. When the work ends, focus goes back to the control that started it. This was checked after:
- **Add images**: focus returns to Add images
- **Clean up prompt**: focus returns to Clean up prompt
- choosing a model in the fallback dialog and sending: focus returns to Send

**Stop server:** the button is reachable by keyboard, asks for confirmation while busy, and shows a status message afterwards. This was checked before this report and not re-run here.

## Focus order

**Pass at 1440px, 390px and 320px, in light and dark.** At every width, Tab goes through the sidebar (top bar on narrow screens), the Studio settings, Your idea, References, the work ticket (Send, Edit, Revise), then Recent results. On narrow screens that matches the stacked order on screen. On wide screens the ticket is the right-hand panel and comes straight after the composer. When the ticket is taller than the window, the panel scrolls by itself to keep the focused control visible (checked at 1440×380 in Edit mode).

## Focus visible

A script tabbed through every focusable control. For each one it recorded the outline style and width, and the contrast of the outline colour against the background behind it.

| View | Widths | Themes | Tab stops | Result |
|---|---|---|---|---|
| Studio, empty ticket | 1440 | light | 22 | Pass |
| Studio, filled ticket, 3 recent results | 1440, 320 | light, dark | 29 at 1440; 28 at 320 | Pass |
| Library | 1440 | light, dark | 16 | Pass |
| Trash, with two items (list mocked) | 1440, 320 | light, dark | 15 at 1440; 14 at 320 | Pass |
| Trash, empty | 1440 | light, dark | 7 | Pass |
| Usage | 1440, 320 | light, dark | 10 at 1440; 11 at 320 | Pass |
| Fallback dialog | 1440 | dark (light not measured) | 4 | Pass |

- Every control had a solid outline at least 2px thick.
- The lowest measured contrast was 4.77:1 (light theme switch and layout switch). Every other control measured 4.79:1 or more in light and 6.04:1 or more in dark. In the dialog (dark), the ring is #6e9bff on #111723, which is 6.66:1.

## Fallback dialog

The dialog was opened with a mocked `/api/generate` reply of `kind: "fallback"`. Results:

- **Opening:** pressing Send opens it as a modal `<dialog>`, with focus inside on "What went wrong".
- **Filter:** typing `flux` leaves only the matching model. A filter with no matches shows "No model matches that filter."
- **Choosing a model:** Tab moves into the radio group and ArrowDown selects a model. "Send with this model" is disabled, and skipped by Tab, until a model is chosen.
- **Closing:** Cancel and Escape both close the dialog and return focus to Send.
- **Sending:** choosing a model and submitting with the keyboard sends with that model (the request was captured by the mock), and focus returns to Send.

## Reflow

At 320px and 390px, Studio (with a filled ticket), Library, Trash and Usage all had no horizontal page scroll (`scrollWidth` equal to `clientWidth`). No element extended past the viewport.

- **Top bar:** all items fit at 320px; Stop server ends at 293px of 305px.
- **Usage tables:** the By model and Most expensive series tables are wider than the screen at 320px. They scroll inside their own container, which data tables are allowed to do (WCAG 1.4.10). In Chromium each container is a Tab stop with a visible focus ring, so it can be scrolled from the keyboard.
- **Chart labels:** at 320px the x-axis labels thin out so they never overlap. A check of the label boxes found no overlaps at 320, 390, 800, 1024 or 1440px.

## Reduced motion

Checked by emulating `prefers-reduced-motion`.

| Element | No preference | Reduce |
|---|---|---|
| Busy spinner (`Progress.svelte`) | Spins (0.8s, infinite) | `animation: none`; the label and seconds count still show |
| Bar chart hover dimming | 0.12s transition | 0.01ms transition (`global.css`) |

## Target size

Every visible focusable control in Studio, Library, Trash and Usage was measured at 1440px and 320px. None had a side shorter than 24px, so WCAG 2.5.8 (AA) passes.

- **Smallest targets (24px tall):** Add images, Source folder, Refine, Reuse, Delete, Restore, Delete forever, Empty trash, Refresh, Show as table, and the reference move and remove buttons (28×24).
- **Main actions:** Send is 44px tall. Clean up prompt, Edit and Revise are 40px tall.
- **Note:** PLAN.md asks for 44px on main actions, which only Send meets. 44px is the AAA target (2.5.5); this report targets AA.

## Other checks

| Check | Result |
|---|---|
| Drag and drop has alternatives | Add images, paste and the Source folder each add a reference, and each was tested |
| Non-image files | A `.txt` file is refused with "Those files are not PNG, JPEG, WebP or GIF images." A text file renamed to `.png` is refused by the server with "Not a PNG, JPEG, WebP or GIF image." Both messages appear in the `role="alert"` region. |
| Status messages | Progress and results appear in `role="status"`; errors appear in `role="alert"`. This was checked in the DOM only, not announced by a screen reader. |
| Image alternatives | Result images use the final prompt as alt text. References use the cleanup model's note, or their label when there is no note. |

## Known failures

None.

## Known gaps

- **Screen readers:** not tested with any screen reader (NVDA, JAWS, Narrator, VoiceOver).
- **Other browsers:** only Chromium was tested. Firefox and Safari were not run.
- **Usage table scroll containers:** they have no `tabindex`, role or name. Their keyboard focus relies on the browser making scroll containers focusable, which Chromium does. Not checked elsewhere.
- **Very long image alt text:** result images use the full prompt as alt text, which can run past 900 characters. It is accurate but long to listen to. Not tested with a screen reader.
- **Zoom and text spacing:** browser zoom and WCAG 1.4.12 text-spacing overrides were not tested; only viewport widths were.
- **Windows High Contrast / forced colours:** not tested.
- **Paid generation:** a single paid generation with a model outside the Nano Banana chain (FLUX 3 Image Klein, $0.009) was sent and saved correctly. It was not used for any accessibility check beyond focus returning to Send.
