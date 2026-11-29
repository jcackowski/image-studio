---
name: design-review
description: Look at AI Image Studio's views in a playwright-cli browser, measure and screenshot them in light and dark at 1440, 390 and 320 px, fix the objective design faults (clipped text, overflow, small targets, low contrast, missing focus rings, values off the tokens, near-miss alignment) and report the subjective ones (hierarchy, emphasis, density, wording) without changing them, with a mobile lens (touch, thumb reach, no hover) at phone widths. Runs automatically as the visual part of the pass before calling any UI work done; before any design or feature change idea is planned or built, to judge the idea against the current views and feed the plan; and whenever the user asks for a design review, design polish, or "does this look right".
---

# Design review for AI Image Studio

This is the visual part of the pass before calling UI work done (`CLAUDE.local.md`). It runs on every change that touches a view, dialog or style, without being asked. Start the browser with the `browser-test` skill (mocked mode, free) and use `playwright-cli` for the CLI. Invoke `frontend-design` first for its critique lens, with one change: the brief here is the app's existing look, not a new direction. That look is described at the top of `src/lib/styles/tokens.css` (cool, technical app shell, one electric-blue accent), and the review refines it. It never proposes a new palette, typeface or layout concept.

Invoke `mobile-design` as well, for the 390 and 320 px passes. It is written for native apps, so use only its touch and phone-UX guidance: `touch-psychology.md` (sections 1–4, 6, 7 and the checklist in 9) and the "Before Every Screen" list in its `SKILL.md`. Skip its platform and framework questions, its checkpoint, `mobile_audit.py`, and everything on React Native, Flutter, haptics, native fonts, performance, backend and security. Where it disagrees with this repo, the repo wins: the objective tap-size threshold stays `--target-min` (24px, AA), and a control between 24 and 44px is at most a subjective finding.

There are two modes: **reviewing a change** that is built (the loop below), and **judging an idea** before it is planned or built (the next section).

## Judging an idea before it's built

When the user proposes a design or feature change, or you are about to suggest one, run this before writing any code. It feeds Plan mode: start the plan only after this, and build only after the plan is approved.

1. Find the views and dialogs the idea would touch, the same way as "Which views" below.
2. Run steps 1–3 of the loop on them as they are now (light and dark, 1440, 390 and 320 px) to get a baseline: screenshots plus `design-check.js` results.
3. Judge the idea against the baseline, the objective table, the subjective checklist and the mobile lens. Ask: what does it fix or improve, what could it break (overflow at 320, a second primary action, accent used for something that isn't primary, selection or focus, a hover-only control, a primary action out of thumb reach, a gesture with no button), does it stay inside the tokens and shared components, and what does it change in `docs/GUIDE.md`.
4. Put the findings into the plan under a **Design review** heading: baseline screenshot paths, the problems the idea fixes, the risks it brings and how the plan handles each, the open questions for the user, and which views and widths the post-build review must check. Fold pre-existing faults found in those views into the plan only when the idea touches that code; otherwise list them as out of scope.

Make no fixes in this mode. Faults found in the baseline go into the plan or the report, not straight into code.

## Which views

The views and dialogs the change touched, plus any view that renders a touched shared component (`global.css`, `Modal.svelte`, `HeadButton`, and the like). Not the whole app.

## The loop

For each view, in light and dark (set the theme in Settings: open the gear's link, then `getByRole('radio', { name: 'Dark' }).check()`, then go back to the view), at 1440, 390 and 320 px (`playwright-cli resize <w> 860`):

1. Open the view or dialog in the state the change affects (filled, empty, an error, a long name).
2. Measure: `playwright-cli run-code --filename=.claude/skills/design-review/scripts/design-check.js`. It covers the open dialog, or the whole page when none is open. The comment at the top of the script lists its checks.
3. Screenshot: `playwright-cli screenshot --filename=.playwright-cli/dr-<view>-<theme>-<width>.png`, then Read the PNG and look at it against both checklists below. Judge only what the image shows. If something looks off but you can't tell by how much, measure it with a one-off `run-code` (bounding boxes, computed styles) before calling it a fault.
4. Sort each finding into objective or subjective (below), and into **from this change** or **pre-existing**: check the source and `git diff` to see whether the change wrote or moved the code.
5. Fix the objective findings from this change, then repeat steps 2–3 for that view.

Stop after two rounds of fixes. Anything still open goes in the report. Afterwards put the theme back to System.

## Objective: fix them

A fault that a measurement confirms, with one correct answer.

| Fault | Evidence | Usual fix |
|---|---|---|
| Page scrolls sideways, content past the window | `sideways`, `layout-check.js` | `min-width: 0` on flex or grid children, wrap, `max-width: 100%` |
| Text cut off with no ellipsis | `clipped` | let it wrap, or add an ellipsis with the full text in `title` |
| Text truncated where there is room for it | `truncated`, plus the screenshot | widen, or wrap |
| Control under 24px that crowds another | `smallTargets` | `min-height`/`min-width: var(--target-min)`, or more space around it |
| Text below 4.5:1 (3:1 large) | `lowContrast` | a darker or lighter token; a new colour pair goes into `scripts/contrast.mjs` |
| No focus ring from the keyboard | `noFocusRing` | remove the `outline: none` that hides the global `:focus-visible` ring |
| Colour, font size, gap or padding off the tokens | `offToken` | the nearest token (`--s-*`, `--step-*`, a colour token) |
| Edges that nearly line up | `nearMisses`, plus the screenshot | make them share one padding or one grid line |
| Dark theme differs from light in anything but colour | the two screenshots | find the rule that only one theme gets |

Before fixing an `offToken` finding, read the source: a value with a comment that explains it (like `.mono`'s 0.92em in `global.css`) is deliberate, so leave it and don't report it. The script already allows `.mono`.

Fixes stay inside the existing system: tokens, shared CSS in `global.css` and shared components. Never add a new token or colour pair to make a finding go away when an existing one fits. Run `svelte-autofixer` on each touched `.svelte` file.

Pre-existing objective faults in views the change didn't touch are reported, not fixed, so the diff stays on the task. In a view the change did touch, fix them when the fix is a token or one line; otherwise report them.

## Subjective: report them, don't change them

Where a fair designer could disagree. Put each one in the report with the screenshot path, what you see, why it matters to someone using the app, and the change you'd make.

- **Hierarchy:** can you tell within a second what the view is for and what the main action is? Is there one primary button, or several competing?
- **Emphasis:** the accent is for the primary action, selection and focus. Accent used elsewhere, or bold and colour on the same text, dilutes it.
- **Density and rhythm:** related things are grouped by spacing, unrelated ones separated. Gaps that are the same between groups as within them flatten the structure.
- **Structure as information:** borders, dividers, numbering and labels each say something about the content. Decoration that says nothing is a candidate for removal.
- **Narrow widths:** at 390 and 320, does the important thing still come first, or does chrome push it below the fold?
- **Touch (from `mobile-design`):** at 390 and 320, is the primary action within thumb reach (lower half) and the destructive ones away from it? Is anything only reachable by hover, or only by a gesture with no button? Are neighbouring targets far enough apart that a finger can't hit the wrong one? Do taps give visible feedback, and do loading and error states exist with a way to retry?
- **Wording:** sentence case; buttons name what happens ("Save recipe", not "Submit"), and the same action keeps one name through the flow; errors say what happened and what to do; empty states point at the first action. `docs/GUIDE.md` uses the app's names for things.
- **Generated-look tells** (from `frontend-design`): all-caps labels above every heading, `A · B · C` meta strings, `→` on buttons, identical cards with the same shadow, one word in a heading picked out in a colour.

## Report

At the end of the UI pass, before the summary of changes:

- **Fixed**: one line each, with the view, theme and width, the evidence and the file changed.
- **Still open, objective**: pre-existing faults that weren't fixed, and anything left after two rounds.
- **Subjective, for you to decide**: as above, most important first, with screenshot paths under `.playwright-cli/`.
- **Not checked**: views, themes or widths you skipped, and why.

If a check found nothing, say so in one line rather than leaving it out.

## Ask which subjective changes to make

After the report, when there are subjective findings, ask with `AskUserQuestion` so the user ticks boxes instead of typing:

- One `multiSelect: true` question per group of up to 4 findings, and up to 4 questions per call (16 findings). Group by view, most important group first. With more than 16, ask about the 16 most important and list the rest in the report.
- Each question stands on its own: "Which changes should I make to <view>?" with a header such as the view name (12 characters at most).
- Each option is one finding. The label is the change in a few words ("Merge the two Save buttons"). The description says what you saw, why it matters, and the screenshot path. Option previews don't work with multiSelect, so the path goes in the description.
- No "None" or "Skip" option: ticking nothing means leave it. The automatic "Other" field takes notes or a different change.

Then make the ticked changes, run the loop again on those views (one round), and report what changed. Changes left unticked stay as they are, and aren't raised again in this session unless the view changes again.
