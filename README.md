# Athens Racing

[Play the Vouliagmeni coast](https://athensracing.com/play) in a BMW Z4 M40i. Race the 10.3 km time trial solo or invite friends to a browser-hosted race.

## Local play

Install Node.js 22.13 or newer and Python 3. From the repository root run

```sh
npm ci
npm --prefix game exec -- playwright install chromium
npm start
```

Open [the local game](http://127.0.0.1:9647/play). Pause with Escape and choose Multiplayer to host or join. The local Worker runs signaling and the leaderboard. For an offline solo build, open `game/dist/index.html` after `npm run build`.

## Development

The browser entry is [game/Tools/play.js](game/Tools/play.js). See the [game guide](game/README.md) for the room protocol, local checks and asset provenance. See [contributing](CONTRIBUTING.md) and [known issues](docs/PROBLEMS.md) before opening a pull request.

[Licensing](game/LICENSING.md) · [Audio sources](game/docs/audio-sources.md)

## Releases

Work on `staging`. GitHub Actions tests pushes and pull requests to that branch
and cancels superseded checks. CI has read-only permissions and no deployment
step. The `prod` branch records the last verified live release.

To release, compare the tested staging commit with `origin/prod`. Skip deployment
if the game and packaging inputs haven't changed. From a clean checkout of the
tested commit, sign into Wrangler and set `ATHENS_D1_ID` to the existing leaderboard
database ID. Then run

```sh
npm ci
npm run build
npx wrangler deploy --config game/.scratch/play-release/wrangler.json --keep-vars
```

Check both hosted pages and a private race before fast-forwarding `prod` to
the tested commit. Neither branch deploys automatically.
