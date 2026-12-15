# Contributing to Athens Racing

1. Work from staging. Keep changes focused on the [Vouliagmeni game](game/README.md).
2. Use Node 22.13 or later and Python 3. Run `npm ci` at the root, then `npm run check`, `npm test` and `npm run build`.
3. For driving or menu changes install Chromium with `cd game && npx playwright install chromium`. From game/ run `bash ../tools/browser-slot.sh node Tests/flow.mjs`. For network changes follow the [multiplayer test instructions](game/README.md#multiplayer).
4. Keep personal data, local credentials and reference media out of Git. Preserve attribution and document licences for new assets.
5. Update [known issues](docs/PROBLEMS.md) and add regression coverage where possible.
6. Use the pull request template for staging, with before and after captures, reproduction steps, risks, rollback, tools, changes, test results and limits. Keep captures out of Git.
