# Leaderboard categories

The full course keeps its board (`scores`, requests without a `category`) exactly as before. Every other way to drive has its own board in a separate `board` table, served by the same Worker ([Tools/leaderboard/worker.js](../Tools/leaderboard/worker.js), section Categories).

## Categories

The names and rules come only from `boardRules(category, now)` in [Tools/modes.js](../Tools/modes.js). Anything it returns null for is refused.

| Category | Kind | Value |
| --- | --- | --- |
| `stage-<id>` (`limanakia`, `varkiza`, `ribas`, `lomvarda`) | time | ms, lower is better |
| `reverse` | time | ms, lower is better |
| `daily-YYYY-MM-DD` (UTC yesterday or today only) | time | ms, lower is better |
| `drift-lomvarda` | points | points, higher is better |

Times run from the stage length at 55 m/s up to 20 minutes. Points run from 1 to 5,000,000.

## API

`GET /play/api/scores?category=C[&value=N]` returns `{top, open, rank?}`. `top` is the best 20 as `{name, device, value}`, with ties in posting order. `rank` is the place a value of N would take (`ms=N` also works). An unknown category answers 400 `{error:'category'}`.

`POST /play/api/scores` with `{category, name, value, detail?, device, build}`. For a time, `ms` may stand in for `value`. It answers `{top, open, rank, value, improved}`, plus `ms` (equal to `value`) for a time. Refusals are 400 with one of these errors:

- `category`: unknown, or a daily board outside its three days
- `name`: the full board's name rules
- `time` or `points`: not an integer within the range
- `detail`: the wrong shape
- `device`: not `keyboard`, `pad` or `touch`

`detail` is optional JSON of at most 200 bytes. For a time it is 1 to 8 non-negative integer splits, none over the value. For points it is 1 to 4 named non-negative integer counts, such as `{"combo": 12}`.

One row is kept per category, name and device class, holding the better value and its detail. Posts share the full board's gate: the same 3 a minute and 20 a day per client, counted across all boards, and the same daily write budget. A category never buys extra writes, and past the budget every board is read-only. Each category's list is cached at the edge for 45 s under its own key.

The client is [Tools/scoreboard.js](../Tools/scoreboard.js). `offer({category, value (or ms), detail, device})` and `openScreen(category)` use a category board. Without a category both behave as before. Points show with thin-space thousands and no decimals.

## Storage and cleanup

Each category keeps its best 2,000 rows. When the day's 50th, 100th and so on post is a category post, every category over the cap is cut back. Full-length categories (`reverse`, a full-course daily) keep the original board's floor (85% of gold). At the first post of each UTC day, daily boards more than 3 days old are deleted. `scores` is never touched by any of this.

## Migration

[Tools/leaderboard/migrations/0001-categories.sql](../Tools/leaderboard/migrations/0001-categories.sql) creates `board` and its two indexes with `IF NOT EXISTS`, so it is idempotent. It changes no existing table. The same statements close [schema.sql](../Tools/leaderboard/schema.sql), so `npm run serve` has them locally. Apply it to production once, from `game/`:

```sh
npx wrangler d1 execute vouliagmeni-leaderboard --remote --file Tools/leaderboard/migrations/0001-categories.sql
```

Order does not matter. Until the table exists, category requests answer 503 busy, and the full board and the daily rollover work as before.
