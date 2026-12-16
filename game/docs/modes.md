# Ways to drive

Choose **Modes** on the title. Picking an entry starts it.

Reverse and Drift are built and unit-tested but have not passed a full browser run yet, so they are off the list by default. Open the game with `#extra-modes` to list them (`#reverse` opens the reverse course directly).

| Entry | Road | Start | Board |
| --- | --- | --- | --- |
| Vouliagmeni Coast | 241 to 10548 m, 10.3 km | grid | the original board |
| Limanakia | 241 to 2750 m | grid | `stage-limanakia` |
| Varkiza | 2750 to 5375 m | rolling, 90 km/h | `stage-varkiza` |
| Ribas | 5375 to 7600 m | rolling | `stage-ribas` |
| Lomvarda | 7600 to 10548 m | rolling | `stage-lomvarda` |
| Daily | the day's draw | as the drawn run | `daily-YYYY-MM-DD` |
| Drift | the Lomvarda stage | rolling | `drift-lomvarda` (points) |

## Sectors

The full run is split at landmarks you can see from the car:

- 2750 m: the end of Limanakia, where the open coast road and its rock cuts begin.
- 5375 m: Varkiza's signalised crossroads, where the dual carriageway starts.
- 7600 m: the end of the Ribas median, after the Ribas junction.

At each gate the split shows the sector in its colour. Purple is a best sector, green is quicker than your last run and amber is slower. Next comes the gap to your best run at that point; on a first run, the gap to the ghost you race (with its medal), or else the sector's time. The plate under the clock keeps the live gap to the ghost. The results' Details list each sector with its gap. The leaderboard still receives the three equal thirds it has always stored.

## Stages

The four sectors can be driven on their own. Limanakia starts from the grid. The other stages roll up on the autopilot at 25 m/s and time from their first metre. Each stage keeps its own best, ghosts and board. Its medal ghosts are the full-course medal recordings cut to the stage. The medal times allow for what a rolling start gives away against the medal driver's speed, rounded up to half a second (`Tools/ghosts.js` `stageMedal`).

## Daily

Each UTC day draws one run (the full course or a stage) and a time of day from the date (`Tools/modes.js` `daily`). Everyone gets the same draw. The light applies only while the Daily is chosen, and your own time-of-day setting is restored afterwards. A counted daily run on consecutive days builds the streak.

## Drift

Drift scores the Lomvarda stage in points (`Tools/drift.js`). Hold the car more than 12 degrees sideways above 40 km/h. Points per second are the angle (up to 55 degrees) times km/h divided by 10. They rise to 1.5 times as the car nears the road's edge. Drifts less than 1.4 s apart join a chain and each one adds 0.5 to its multiplier, up to 5. A chain banks once you straighten. Contact, a spin or stopping loses it.

## Storage

The full course keeps every key it had before, except the sector bests, which moved to v2 for the landmark sectors:

- `vouliagmeni.lomvarda.v1.10307` holds the best thirds `[t1, t2, total]`. The format is unchanged.
- `vouliagmeni.sectors.v2.10307` holds the best landmark sectors. The old `sectors.v1` is no longer read.
- `vouliagmeni.splits.v1.10307` holds the cumulative landmark splits of the best run.
- `vouliagmeni.history.v1.10307` rows gain `splits`, the four landmark sector times.

The chosen way to drive is kept in `vouliagmeni.run.v1` (a run id), so a reload comes back to it. The reverse course is a page of its own (`#reverse`) and is not remembered.

Other runs use their store id, which is the run id or the daily's category:

- `vouliagmeni.best.<store>.v1` holds `[time]`, or `[points]` for drift.
- `vouliagmeni.history.<store>.v1`
- `vouliagmeni.walls.<store>.v1`
- `vouliagmeni.ghost.<store>.v1`. Only today's daily keeps a ghost.

## Results interface (for the profile, medals and unlocks)

`Tools/results.js` announces every finished run as `athens:result` on `window` and keeps a summary in `localStorage['athens.results.v1']`. The file's header documents both. `detail.run` is the road driven (`full`, `stage-…`, `drift`, later `reverse`), and `detail.category` is its board (`''` for the full course). Medals are `author`, `gold`, `silver` and `bronze`, the same as the full course's. Drift results carry `points`. Daily results carry `streak`.

## Leaderboard

Categories are additive: see [leaderboard-categories.md](leaderboard-categories.md). The coordinator must apply `Tools/leaderboard/migrations/0001-categories.sql` to production before category boards work there. Until then they answer busy, and the full-course board is unaffected.
