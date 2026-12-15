# Contributing

Target `staging` with a focused pull request. Follow the [local setup](README.md#local-play), then run:

```sh
npm run check
npm test
npm run build
```

For driving or UI changes, run `npm run test:solo`. For multiplayer changes, run
`npm run serve` and then `npm run test:rooms` in another terminal.

Explain what changed and how you tested it. Include a screenshot or clip for visible
changes. Keep credentials and private reference files local. Document the source and
licence of new assets in [the game credits](game/LICENSING.md).
