# Interface language: tiles with cockpit

The menus are solid tiles (the owner chose "tiles with cockpit", 16 December 2026, in red): near-black
tiles with a thin light border and a small radius, Chakra Petch in uppercase with wide tracking, the
Cluster instrument face for numerals, an icon on every tile, and the game's red as the one accent. Red
means one thing: focus or the primary action. A selected value is white on grey. Icons and key caps are neutral. One
focused item per screen fills red. Nothing moves on hover, focus or press: state changes are fades of
about 140 ms, instant under reduced motion.

Code:
- `Tools/interface.js`: tokens, components, and the restyle of the classes in `Tools/trial.js`
  (title, pause, practice, confirm and the low-FPS offer, prompts, key caps).
- `Tools/settings-groups.js`: the Settings structure (tabs, one short list at a time, controls).
- `Tools/tiles-pause.js`: the pause menu, the leave question and the bar while graphics apply.
- `Tools/tiles-screens.js`: runs, credits, controls, the panel every list screen shares.
- `Tools/results.js` (`resultsCss`): the results and both leaderboards; the rows are `Tools/scoreboard.js`'s.
- `Tools/replay-screen.js`: the replay's transport and Race my ghost, with its own styles.
- `Tools/garage.js`, `Tools/controls-b.js`: the garage and the Controls screen, each with its own styles.
- `Tools/tiles-hud.js`: the in-race HUD chips.
- `Tools/ui-icons.js`: the icon set (`UI_ICONS`, `uiIcon()`); trial.js's `icon()` uses it first.
- `Tools/ui-sound.js`: synthesised interface sounds on the game's UI bus (move, select, back, toggle, tab).
- `Tools/fonts/tile-faces.js`: registers "Tile Chakra".
Captures: `node Tests/interface-shots.mjs <round>` (`SHOT_SIZES=1366x768`, `SHOT_LITE=1` for a short set).

## Tokens (on `html`)

| Token | Use |
|---|---|
| `--t-red`, `--t-red-hi`, `--t-red-fill`, `--t-red-lo`, `--t-red-glow` | the accent: on dark (5.2:1), lighter step, the flat focused fill (`--t-red-fill`) |
| `--t-ui`, `--t-num`, `--t-numw` | interface face, numerals face and weight |
| `--t-f1` … `--t-f5` | the only five text sizes (5.6, 3.4, 2.2, 1.8, 1.5 rem; 28, 22, 18, 15, 13 px on phones): title, screen name, primary action and values, labels and rows, small print and key caps. Only the finish time, the speed and the count are larger |
| `--t-tx`, `--t-tx2`, `--t-tx3` | the only text whites: text, secondary, switched off |
| `--t-field` | the ground of a menu: dark on the left, fading out; rows stand on it without a panel. Panels are for tables (leaderboard, runs, sectors, credits) |
| `--t-disp`, `--t-dsz`, `--t-case`, `--t-dls` | display (course name, screen titles) |
| `--t-tf`, `--t-tsz`, `--t-tls`, `--t-uls`, `--t-kcase` | tile labels, tracking, prompt case |
| `--t-tile`, `--t-tb`, `--t-tfg`, `--t-r` | tile fill, border, text, radius |
| `--t-icon`, `--t-on`, `--t-onfg`, `--t-onicon`, `--t-onb`, `--t-onsh` | icon colour; focused fill, text, icon (no rim, no glow) |
| `--t-panel`, `--t-panel-filter`, `--t-panel-flat`, `.t-panel` | panels over the scene: a light tint on a real backdrop blur (no full-screen darkening); Potato and Low get the flat tint and no blur. Limit blur to the panels. |
| `--t-line` | list hairlines |
| `--t-kbg`, `--t-kfg`, `--t-kb`, `--t-kr` | key caps and pad buttons |
| `--t-segbg`, `--t-segfg`, `--t-sr`, `--t-swr`, `--t-knob` | segmented control, switch, slider |
| `--t-hud`, `--t-hr` | HUD chips |
| `--t-scrim`, `--t-scrim2`, `--t-scrim3` | screen grading: title, panel screens (a light vignette only), left column |
| `--t-s1` … `--t-s6` | the spacing scale (.4, .8, 1.2, 1.6, 2.4, 4.8 rem): every padding, gap and margin uses one of these; 4.8 rem is the screen margin |
| `--t-d`, `--t-ease` | the fade (0 under reduced motion) |
| `--t-good`, `--t-bad` | the only semantic colours: faster or better, slower or worse (sector splits, gaps), muted |

## Components

- **Tile**: `.tower .item` (and `.tile`). Icon `.ico` top left, label `.lab`, optional secondary line
  `.sub` (`word(id, icon, label, cls, sub)` in trial.js).
- **Primary tile**: `.item.big` (Start, Resume, Retry): larger, same treatment otherwise.
- **Row of tiles** (title) and **column of tiles** (pause, practice, confirm): DOM order is the focus order.
- **Focused item**: `:focus` fills flat with `--t-on`, white text and icon, no rim or glow. One per screen. Inside a panel or on `--t-field` the other rows carry no box.
- **Plate**: `.act` (Back, actions): a tile in a row.
- **Settings**: tabs (`.tab`) beside the list of the open one (above it on an upright phone), no box. A row is
  label left, control right, no help text; which rows a tab holds is `PAGES` in `Tools/settings.js`. Segmented control, stepper, slider, switch in the accent; the focused row's label in red.
- **Key cap** `.cap` and **pad button** `.key`: bordered dark keys with light text.
- **Prompt bar** `#trial-prompts`: small tracked uppercase at the bottom left, one place and one
  size on every screen, 4.8 rem from the side and 2.4 rem from the foot.

## Rules

- No `transform` on hover, focus or press, anywhere.
- No blur in the HUD; Potato and Low never blur.
- UI modules never call `requestAnimationFrame`: the game owns the frame loop, and `Tests/flow.mjs`
  drives it by hand through a stubbed `requestAnimationFrame`. Use transitions, a style read or `setTimeout`.

## Icons

One bespoke family in `Tools/ui-icons.js`, drawn for this game. A new icon follows these rules or does not ship.

- **One line**: 24 x 24 grid, 2 units wide, butt ends, mitred corners, its centre within 2.5..21.5. No second
  weight and no scaled copy of another icon (that changes its line).
- **Outlines**: solid (`solid()`, `dot()`) only for what is too small to have an inside (a dot, a play head, the
  squares of the flag) and for the one part an icon points out.
- **Corners**: square corners are cut at 45 degrees, as Chakra Petch cuts its letters (`box(x, y, w, h, c)`).
  Round things stay true circles: tyres, wheels, dials, lenses.
- **Restraint**: fewest parts that carry the meaning, two units apart where they can be. It must be plain without
  its word. Read it at 16 and 20 px on the dark tile and on the red focus fill before it ships.
- **Motorsport first**: when a concept allows, draw the thing from the car or the circuit: the flag, the podium,
  the stopwatch, the gear gate, the warning lamps of the dash.
- **Colour**: `currentColor` only.
- **Naming**: tiles and actions by what they do (`start`, `restart`, `ghost`); setting rows `set-<setting id>`
  (picked up by `ROW_ICON`); option chips `opt-<setting id>-<value>` (`OPT_ICON`); camera modes `cam-<mode>`.
  A second name for the same drawing goes in `SAME`, not a copy. trial.js's `icon()` reads this set first, so
  a name drawn here replaces trial.js's own table.
- **Check**: `node Tests/icon-sheet.mjs <out-dir> --resvg <dir>` writes the contact sheet (every icon at
  16, 20, 24 and 40 px on #121317 and on #e5261c, 1x and @2x); its last page lists names trial.js still
  draws itself.

## Sounds

`Tools/ui-sound.js`: one family, the switchgear of the car. A dry click over a short knock, no notes, no tail,
under 0.1 s. The smaller the thing that moves, the higher and shorter. Hovering is silent; on a phone moving the
focus is too.

## The first drive

`Tools/lesson-a.js`: small pictures of the controls in hand over a new player's first run, from the count on. The
one to try next moves; each goes once it is used; Restart follows, at the latest 17 s in. No words, nothing to
dismiss, the run is timed as any other. What was used is stored per device (`vouliagmeni.lesson.v1`) and never
shown again; what was ignored returns once. Settings brings all of it back. Checked by `Tests/lesson.mjs`.

## Screens from other lanes

The garage gives the screen to the car and keeps one quiet column at the right (at the foot of an
upright phone): the four parts, the name of what is fitted, the choices, Drive. The column has a single
width (`--w`), and the parts, the grid and Drive share both its edges; gaps across and down are equal.
A paint is a flat disc of its own colour with one hairline, the same on every disc. A thin white ring
with an even gap marks the chosen one, and nothing else changes. No gloss, gradient or shading: metallic
and frozen are in the name. Wheels and calipers are flat drawings, seen square on, at the discs' size.
The ground behind is even and fades out without a line. Every choice is on the car and saved at once;
Up and Down go by the grid's rows, Enter or A drives. Only what BMW sold for the G29 is offered.
Each part has a camera shot (`SHOTS` in `Tools/garage.js`), fitted to the part of the picture the column
leaves clear (`shotPose`, checked by `Tests/garage.mjs`).

Screens built from `.screen`, `.tower .item`, `.act`, `.headbar`, `.cap`, `.key` and `#trial-prompts`
inherit the look. Hand-written slabs need replacing with the components above: `clip-path` parallelograms,
`skew`, italic condensed labels (`var(--display)` at 800-900 italic), `background:var(--accent)` focus
fills, and transforms on focus.

## Cleanliness (owner: "cleaner, but the styling is there")

The look is frozen. Every screen is measured with `Tests/ui-metrics.mjs` (`measure(page, root)`): visible drawn
elements, distinct font sizes, spacing values, border styles, control heights, left edges, and the share of
controls aligned to another control's edge. Fewer is better; spacing comes only from `--t-s1`…`--t-s6`; one
component per job (one stepper, one option row, one focus, one key cap); one left edge for heading, content and
footer; nothing wraps or is cut off.
