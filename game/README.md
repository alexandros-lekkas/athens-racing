# Athens Racing · Vouliagmeni

[Play the coast time trial](https://athensracing.com/play). The 10.3 km course runs from Vouliagmeni to Lomvarda in a BMW Z4 M40i. The browser entry is [Tools/play.js](Tools/play.js). The leaderboard and anonymous performance reporting run in [Tools/leaderboard](Tools/leaderboard/).

From the Athens Racing repository root with Node 22.13 or newer and Python 3 installed, run

```sh
cd game
npm ci
npx playwright install chromium
npm test
npm run build
```

Open `dist/index.html` for offline play. To generate the public pages locally run `python3 Tools/leaderboard/package.py`. It writes the play page, embed and cover into `.scratch/play-release/assets/`. The database ID defaults to a placeholder. Supply `ATHENS_D1_ID` and your Cloudflare account configuration separately for release packaging.

The runtime and course data come from Vouliagmeni revision `2097184f`. The four included models in `Generated/` are build inputs. No private photos, agent history or sibling checkout are needed. The cover is a frame from the game.

Map data © OpenStreetMap contributors, ODbL 1.0. Elevations from EU-DEM v1.1 via OpenTopoData. See [credits and model provenance](LICENSING.md) and [audio sources](docs/audio-sources.md).
