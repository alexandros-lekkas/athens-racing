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

## Multiplayer

Pause with Escape, open Multiplayer and choose Host race. Rooms are private by default. Share the invite or code, or enable Public room before hosting. Guests choose Ready and the host starts once everyone is ready. The host can end the race from the room screen for a rematch. Leaving via Leave room offers hosting to the next driver. An abrupt host disconnect can end the room.

The host randomly assigns each driver a distinct Z4 paint. The colour appears beside the driver in the room and on the nearest-rival gap. Leaving restores the original black paint.

Up to eight browsers run their own cars and clocks. The host distributes positions up to 20 times per second over unordered WebRTC data channels. A reliable channel carries the roster, countdown and self-reported results. Cars pass through each other. The nearest rival's gap is measured along the road. A peer cannot post scores on your behalf through the room protocol.

The packaged Worker uses a hibernating SQLite-backed Durable Object for discovery and WebRTC signaling at /play/api/rooms. No account, game server, TURN fallback or persistent room database is required. Solo play does not contact this endpoint. The browser uses Cloudflare STUN and direct peers may learn each other's network addresses. Some networks prevent a direct connection. Keep the Worker on a free plan if charges are unacceptable. Quotas and outages can prevent creating or joining rooms.

From the repository root run `npm start`, then `npm run test:rooms` in a
second terminal. The test uses the local Worker and two Chromium sessions.

### Multiplayer transport and hosted assets

Both browsers need protocol v2. Reliable room events use JSON. The unordered
channel carries a 4-byte round tag and 17 bytes per car, up to 20 Hz. The host
uses the connection to verify the paint slot. Each packet is independently
decodable. Still cars refresh once a second unless forwarding a larger room.
Positions use centimetres, road distance uses 20 cm steps, and pitch and roll
use hundredths of a radian. This format targets the Vouliagmeni course.

The standalone file remains self-contained. Deploy the entire packaged assets
directory together. Both hosted pages use the same immutable files under
`/play/static/`. A first visit still downloads the models and scenery.

## Low frame rates

Five consecutive two-second windows below 25 FPS trigger one offer per page load. Solo runs pause and multiplayer waits for a manual pause. Select Keep settings or press Back to decline. Otherwise the countdown applies the suggested settings after ten focused seconds. Resume when ready.

The existing anonymous performance summary includes the offered preset, decision, and FPS from the driving windows before and after the choice. Paused and background time are excluded. The report only compares complete pairs. It shares the existing telemetry opt-outs, post limits and 30-day retention.

From the repository root, run `node game/Tools/leaderboard/perf-report.mjs --days 7` to review results by GPU family, build and settings. Sign in with Wrangler or provide the existing database ID in `ATHENS_D1_ID` along with Cloudflare credentials.
