# Vouliagmeni issues

- Some networks block direct WebRTC. Verify connectivity across home, mobile and restricted networks. There is no paid relay fallback.
- Leaving a room explicitly transfers hosting. A closed tab or broken connection can end the session.
- Multiplayer results are self-reported. Use the room for friendly races.
- During Cloudflare rollout, some locations briefly returned 404 for new assets. Verify both pages and all shared files after propagation.

## Fixed

- Potato now uses simpler car and building geometry and shorter scenery distances. The build skips fully buried ground triangles under the hand-modelled banks.
- The car and chase camera follow the visible hillside around the first kilometre. The lower terrain beneath it could bury the car or trigger sinking on dry land.
- Open shoulders follow the terrain. Steel rails catch cars from either side, bend and break. Water entry ends in a timed recovery.
- Contact sounds distinguish soil, light objects, scrapes and hard impacts.
- Dusk has more ambient light and streetlight halos sit at the lens.

- The checkout follows staging with normal Git commands. The reviewer account now matches the GitHub repository owner.
- CI installs Chromium before building the scenery and runs on staging without deploying.
- Multiplayer uses compact binary position updates. Hosted pages share content-hashed game assets across visits.
- The root commands and CI build and test the current Z4 game. The previous multi-map implementation and its evidence remain in Git history.
- Drivers can host and join accountless races from the menu and pause screen.
