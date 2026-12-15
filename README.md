# Athens Racing

[Play the Vouliagmeni coast](https://athensracing.com/play) in a BMW Z4 M40i. Race the 10.3 km time trial solo or invite friends to a browser-hosted race.

## Local play

Install Node.js 22.13 or newer and Python 3. From the repository root run

```sh
npm ci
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

Release only on explicit request, from a clean archive of the green staging
commit. Compare it with origin/prod first. Skip deployment when the game and
packaging inputs are unchanged. Run `npm ci` and `npm run build` with
`ATHENS_D1_ID` set to the existing leaderboard ID. Use Wrangler to deploy
`game/.scratch/play-release/wrangler.json` with `--keep-vars`. Verify the
hosted files and a private race before fast-forwarding prod to the tested
commit. There is no scheduled deploy.
