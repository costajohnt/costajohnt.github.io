# Mockup F: motion sheet

Mockup B with motion, worked through the `emil-design-eng` and `choreograph` skills. Plain CSS plus a 40-line `script.js`. No libraries.

**To see the page-load sequence again:** reload the tab, or open `index.html?intro`. It plays on the first visit of a browser session and on a reload. Coming back to the page inside the same session it does not play (choreograph: "a repeat action skips the buildup").

Two curves only, both from the skill's table: `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` and `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)`. Colour changes use the built-in `ease`, as the skill prescribes for hover.

## Page load (one motion, 860 ms end to end, never blocks a click)

| Element | Role | Starts | Duration | Motion | Easing | Reason |
| --- | --- | --- | --- | --- | --- | --- |
| Nameplate "John Costa" | Lead | 0 ms | 600 ms | opacity, 14 px rise | `--ease-out` | The lead moves first and travels furthest. |
| Tagline | Support | 100 ms | 500 ms | opacity, 8 px rise | `--ease-out` | Follows the lead with smaller motion. |
| Double rule under the name | Support | 100 ms | 600 ms | `clip-path` wipe, left to right | `--ease-out` | Cause and effect: the name is set, then ruled off. `clip-path` is the skill's reveal tool; it costs no layout. |
| Opening paragraph | Support | 180 ms | 500 ms | opacity, 8 px rise | `--ease-out` | Reading order, top to bottom. |
| Portrait and caption | Decoration | 180 ms | 500 ms | opacity only | `--ease-out` | Decoration fades in place; same beat as the paragraph beside it. |
| Tally sentence and footnote | Support | 240 ms | 500 ms | opacity only | `--ease-out` | Fade only, so its figures can be the one thing that moves inside it (one entrance per container). |
| Figures 589, 136+, 12 | Accent | 420, 480, 520 ms | 260 ms | opacity, scale 1.14 to 1 | `--ease-out` | "Land the accents with the lead": each figure is pressed into its gap as the sentence settles. Starts from a real shape, never `scale(0)`. |
| Footnote asterisk | Decoration | 560 ms | 300 ms | opacity only | `--ease-out` | The mark is struck after the figures it vouches for. |

Gaps between beats shrink (100, 80, 60 ms) so the group reads as a wave and not a metronome. All keyframes use `animation-fill-mode: both`. The `intro` class is removed after 1200 ms.

## What a reader touches

| Thing | Trigger | Properties | Duration | Easing | Reason |
| --- | --- | --- | --- | --- | --- |
| Every link | hover | `color`, `text-decoration-color` | 150 ms | `ease` | Feedback. Hover and colour take `ease`, kept fast because it happens often. |
| Inline text link | press | `opacity` to 0.6 | instant | none | Feedback. Inline text cannot take a transform, so the press is a dip in ink. |
| Nav links, footer links, "Start a conversation", Subscribe | press | `transform: scale(0.97)` | 160 ms | `--ease-out` | "A pressable element with no press feedback" is on the never-ship list. The button scales from its bottom edge so it stays seated on its rule. |
| Nav link underline | hover | `clip-path` wipe of a 1 px red rule | 180 ms in, 120 ms out | `--ease-out` | State indication. It exits the way it entered, faster. |
| Contents entry (title, dot leader, date) | hover or keyboard focus on the title | leader `opacity` 0.6 to 1; date and title `color`; underline `text-decoration-color` | 150 ms | `ease` | State indication: the leader does its job and carries the eye from title to date. |
| Ledger row | hover on the row | merged count `color`, repo underline `text-decoration-color` | 150 ms | `ease` | Keeps the eye on its line across the gap between name and count. Colour only: "data the user is reading should not move". |
| Subscribe button | hover | `background-color` | 150 ms | `ease` | Feedback. |
| Subscribe field | focus | rule under the field goes from 1 px ink to 3 px red | instant | none | Focus is a keyboard action, and the skill disqualifies animation there. |
| Focus ring (links, buttons) | keyboard focus | 2 px red outline | instant | none | Same rule. The ring is simply there. |

All hover rules sit inside `@media (hover: hover) and (pointer: fine)`, so a tap on a phone never leaves a stuck hover.

## Scroll (two moments)

| Thing | Trigger | Properties | Duration | Easing | Reason |
| --- | --- | --- | --- | --- | --- |
| Section heading and note in the side margin | scrolling through a section, desktop only | `position: sticky` (no animation) | n/a | n/a | Tells the reader which section they are in through the long ones. The browser does it; no script. |
| Double rule under the ledger total 589 | total scrolls into view, once | `clip-path` wipe, left to right | 600 ms | `--ease-in-out` | The skill's scroll reveal recipe, fired once. A bookkeeper rules off a total when the column is done. Only the rule waits; the figure is always visible. |

## What does not move, and why

- **Nav on load.** A returning reader reaches for it first; choreography never blocks interaction.
- **Everything below the first screen.** No reveal-on-scroll for sections, posts, projects or quotes. Content never waits on the reader's scroll.
- **The ledger total itself, and 589 as a count-up.** Rolling digits are a dashboard gesture. The hero figures are pressed in once; the ledger figure stays still and gets its rule.
- **Portrait, plates, project list.** No hover lift, no zoom, no parallax.
- **Focus states.** Keyboard actions get no animation.

## Reduced motion

`prefers-reduced-motion: reduce` goes straight to the final state: the script never adds the intro class or arms the ledger rule, and the stylesheet sets `animation: none` and `transition: none` on everything. Without JavaScript the page is the same settled page.

## Feel checks that code cannot settle

- Whether the three figures read as pressed in or as popping. Scrub 400 to 800 ms in DevTools, Animations panel, at 25 % speed. If it pops, lower the scale from 1.14 to 1.08.
- Whether the name's rise and the rule's wipe read as one gesture. Scrub 0 to 700 ms.
- The 150 ms colour fade on links, after a day of use. If it drags, 120 ms.
