# Legal and commercial review

**Review required before external distribution, monetisation, commercial commitments or changes to licence terms.** This project is a private prototype. Engine access does not clear a release. Record the reviewer, date, intended use, engine version, applicable terms, rights evidence and any required filings or payments here before proceeding. If a question remains open, pause that release or commitment and obtain qualified advice.

## Unreal Engine

Start with [Epic’s current EULA](https://www.unrealengine.com/eula) and the LICENSE.txt shipped with the exact engine build. Compare the two and check for any separate agreements. Downloading or using Unreal, including through an agent, constitutes acceptance on the user's behalf. Depending on use, royalties, seat subscriptions or both may apply. Review the applicable distribution and source sharing restrictions, notices, release notification and royalty reporting duties, and any exceptions before relying on them. Preserve Epic and third-party notices. Keep engine files outside game archives and version control.

- On 12 December 2026, the owner had authorised acceptance of Epic’s terms and the standard Unreal EULA for this project. The Linux source trial downloaded [5.9.0-release](https://github.com/UnrealEngine/UnrealEngine/tree/3eff67728f3af055923319b71972e86b39cc77bd). Its [licence](https://github.com/UnrealEngine/UnrealEngine/blob/3eff67728f3af055923319b71972e86b39cc77bd/LICENSE.txt) is dated 10 December 2026. SHA-256 of the downloaded file is `f3335b8899e7f2498fb3a632e83914f4765073acdbe580432befd52575826134`.
- The project descriptor still targets 5.7. Verify the terms of the actual shipping version. The standalone Three.js preview contains no Unreal runtime.

## Other rights

Check vehicle design and brand permissions, photo and recording consent, third-party assets, fonts and code licences. Keep personal references and Street View imagery out of the package. Check attribution and redistribution obligations for OpenStreetMap, EU-DEM and Three.js against the actual deliverable. See the [source inventory](README.md#sources).

## Fonts

The page embeds subsets of Inter (© The Inter Project Authors), Barlow Condensed (© The Barlow Project Authors) and the cluster face below. All three come from google/fonts (13 December 2026) under the [SIL Open Font Licence 1.1](https://openfontlicense.org/open-font-license-official-text/). The copyright notices and licence texts are in `Tools/fonts/*-OFL.txt`. The OFL permits embedding and redistribution with the licence and prohibits selling the fonts on their own. Check notice inclusion in the actual release package.

The instrument cluster uses a subset of Saira Semi Condensed (© The Saira Project Authors). The subset is named “Cluster Semi Condensed” because “Saira” is a Reserved Font Name. See `Tools/fonts/ClusterSemiCondensed-*.woff2` and [the Saira licence](Tools/fonts/SairaSemiCondensed-OFL.txt).

### Interface face

Chakra Petch, the interface's face (the tile menus), fetched on 16 December 2026 from google/fonts at commit `99c71a0`, SIL Open Font Licence 1.1. Its licence declares no Reserved Font Name, so the subset keeps its name. The subset covers Basic Latin, Latin-1 and the game's symbols, has its hinting dropped, and is stored as WOFF2; the page registers it as “Tile Chakra” through the FontFace API (`Tools/fonts/tile-faces.js`).

| Face | Copyright | Source | Weights | Files |
| --- | --- | --- | --- | --- |
| Chakra Petch | © 2018 The Chakra Petch Project Authors | [ofl/chakrapetch](https://github.com/google/fonts/tree/99c71a05dd6b9e1224bd42d3ecef52ad91f72f65/ofl/chakrapetch) Medium, SemiBold, Bold | 500, 600, 700 | `Tools/fonts/TileChakra-*.woff2`, [licence](Tools/fonts/ChakraPetch-OFL.txt) |

## Browser credits

Open **Credits** from the title menu in [Tools/trial.js](Tools/trial.js). Settings has no Credits button. The five current rows cover the following sources.

- Map data © OpenStreetMap contributors, Open Database Licence (ODbL) 1.0, https://www.openstreetmap.org/copyright.
- Elevation: EU-DEM v1.1. "Produced using Copernicus data and information funded by the European Union: EU-DEM layers."
- Type: Chakra Petch (© The Chakra Petch Project Authors), Inter (© The Inter Project Authors) and Barlow Condensed (© The Barlow Project Authors), SIL Open Font Licence 1.1.
- Engine: Three.js (© three.js authors, MIT) and the meshoptimizer decoder (© Arseny Kapoulkine, MIT), both bundled into the page.
- The car and coast are modelled for this game. The car approximates a BMW Z4 M40i and uses no manufacturer assets.

[UI review 46](docs/reviews/ui46.md#credits) identified two omissions. Add Cluster Semi Condensed (derived from Saira Semi Condensed, © The Saira Project Authors) to Type and a Sound row for the current Freesound contributors below. These changes are pending in the interface.

The Athens Racing mark (`favicon.svg`) is the owner's. The loading screen carries no picture (owner, 13 December); no rendered still is embedded.

## Driver's hands and forearms

`Generated/hands.glb` (built by `Art/hands.py`, packed into the page) is derived from three MakeHuman assets: the hm08 base mesh (`makehuman/data/3dobjs/base.obj`), the default skeleton (`makehuman/data/rigs/default.mhskel`) with its weights (`default_weights.mhw`), and the `caucasian-male-young` macro target, all fetched from github.com/makehumancommunity/makehuman (master) on 13 December 2026. Each file states it was "explicitly released as CC0 in september 2020" (Data Collection AB, Joel Palmius, Jonas Hauquier; target originally © 2014 Manuel Bastioni); the skeleton and weights carry `"license": "CC0"`. CC0 places no attribution, non-commercial or editorial conditions on embedding or redistribution. Only these assets are used, no MakeHuman program code (which is AGPL). The skin albedo, normal map, nails, creases and veins are generated by `Art/hands.py`; nothing else is downloaded. The source files are not committed.

## Driver's figure

The head, hair, shirt, trousers, seat belt and sunglasses in the same `Generated/hands.glb` are built by `Art/figure.py` (with `Art/figure_parts.py`, `Art/figure-bind.mjs` and `Art/figure-merge.mjs`) from CC0 MakeHuman assets, fetched on 23 December 2026:

- From github.com/makehumancommunity/makehuman (master), `makehuman/data`: `3dobjs/base.obj`, `rigs/default.mhskel`, `rigs/default_weights.mhw`, and the morph targets named in `FACE` at the head of `Art/figure.py`.
- From the "MakeHuman system assets" pack (files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip): the `short01` hair, the `male_casualsuit01` shirt and trousers, the `eyebrow009` eyebrows, the low-poly eyes with their brown texture, and the skin texture named in `Art/figure.py`.

Each file states it was "explicitly released as CC0 in september 2020" (Data Collection AB, Joel Palmius, Jonas Hauquier). No MakeHuman program code is used. The face is an invented combination of morph targets, not a likeness of anyone. The belt, the sunglasses, the rolled cuffs, the stubble, the tan and the cloth colours are made in `Art/figure.py`. The source files are not committed.

## Audio recordings

[Tools/sound-pack.mjs](Tools/sound-pack.mjs) embeds 39 processed clips from 20 Freesound recordings by 18 contributors. The [source inventory](docs/audio-sources.md#in-the-game) records all 20 as [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The proposed Sound credit acknowledges the contributors voluntarily.

- [Engine manifest](Content/engine/manifest.json) — 18 loops from editboy23’s Toyota Supra dyno recording (496171).
- [World manifest](Content/world-sound/manifest.json) — 21 clips from 19 recordings. The active tyre roll is peqdavid5’s SUV (403667) and the squeal is audible-edge’s Chrysler (71738). Scrub shares the squeal source, and spool and vent share 659544.

**Historical builds.** The packer excludes `Content/engine/tyres.json` and its two clips, johnnydekk’s squeal (614627, CC0) and klankbeeld’s roll (477825, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). The current files with the same basenames come from `Content/world-sound/`. If distributing the old roll, retain the [full attribution, licence link and modification notice](docs/audio-sources.md#retired-tyre-assets).

## Coastal fleet

The boats lane authored the hulls, fittings, floats, lights and palette for this project in Art/boats.py and Tools/boats.js on 13 December 2026. All seven vessel types and the buoy are generated from scratch. No catalogue geometry, reference pixels or third-party boat materials enter the page. No additional boat credit is required by the implementation. The [boat inventory](docs/boats.md) records private visual references and selection reasoning.

The beaches (umbrellas, loungers, towels, bathers, canteen, pier, bathing platforms and ladders in Tools/seaside.js, swimmers, kayaks and swim lines in Tools/boats.js) were modelled in code for this project on 23 December 2026. OpenStreetMap (credited above) says which stretches have beaches, steps and piers; the layouts are our own. No photographs, brand names or third-party models are used.

The fair-weather clouds (Tools/day-clouds-map.js) were rendered for this project on 23 December 2026 by Art/day-clouds.py from its own noise. No photographs or third-party sky images are used.

Research only, excluded from the build and distribution

| Candidate and author | Listed licence | Faces if reported |
| --- | --- | ---: |
| [Watercraft Kit, Kenney](https://kenney.nl/assets/watercraft-kit) | CC0 | |
| [Ships Pack, Quaternius](https://quaternius.com/packs/ships.html) | CC0 | |
| [Fishing Boat, crookedmouth](https://opengameart.org/content/fishing-boat-low-poly) | CC0 | 772 |
| [Mediterranean Fishing Boat, Stuffin3D.com](https://sketchfab.com/models/2b76697cd5054a33b071cc8c4a0e05c8) | CC0 | 29,560 |
| [Sailing Mega Yacht, Mixmamo.studio](https://sketchfab.com/models/9134cea80f524309a21c2ec1f8c0f827) | CC BY | 1,347,189 |
| [Motor Yacht, gogiart](https://sketchfab.com/models/a9bc45ee36c04987b59c029862ee0d3b) | CC BY | 600,336 |
| [Inflatable Boat, grs](https://sketchfab.com/models/aeec3347dce34d399d93c35013f4304a) | CC BY | 39,442 |
| [Catamaran, bramkreuger](https://sketchfab.com/models/5706f57b01d94a5ab21608cd768bcc53) | CC BY | 23,656 |
| [Harbor Navigation Buoy, MisterH](https://sketchfab.com/models/62f7c151f4c048508b8cf5526f8588f9) | CC BY | 15,486 |

Licence texts for the listings are [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/legalcode) (public domain dedication with fallback licence) and [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/legalcode) (retain credit, supply licence link, indicate changes). No third-party model is required for the build.

## Private build check · 13 December 2026

For acceptance check 7 (Ship), the local HTML built from `c28abfa` contained byte matches for all 39 manifest clips and all ten WOFF2 files, including three cluster weights. Neither retired tyre payload was present. The page included the full Three.js licence. The exact text of `meshoptimizer/LICENSE.md` and the three OFL files was absent from the HTML source. Verify how those notices travel with the page before release. The two Credits omissions above and the release review remain open.

## Review record

No external release or commercial use has been cleared.

## BMW Z4 (G29) paint names and colours: real specs

`Tools/z4-paints.js` is the one palette for the player's car, the Race grid (`GRID`) and room cars (`ROOM_PAINTS`, indexed by the room's paint slot). Every option in it is one BMW listed for the G29 Z4; anything else was removed on 16 December 2026 and stored looks move to the nearest real option (`RETIRED`). It names the paints as BMW does and approximates each colour in sRGB by eye; no BMW images or colour data files are used or shipped.

BMW sources, checked 16 December 2026:

- Customer price lists (dealer-hosted copies of BMW's own lists): [Austria 03/2019](https://www.autofrey.at/wp-content/uploads/2019/02/Preisliste-Z4-03_2019.pdf), [Germany 03/2021](https://cdn.mportal.de/CDN/pdf/G29-03-2021.pdf), [Germany 07/2022](https://www.praller.de/wp-content/uploads/2022/09/Z4-Preisliste-G29-II.pdf), [Germany 11/2025](https://hubauer.de/kataloge-preislisten/bmw/BMW-Z4-Roadster-Katalog-Preisliste.pdf). Paint, wheel, brake, glass and soft-top option codes below are from these.
- BMW Group press kits: [2018 launch](https://newsroom.bmwgroup.com/global/download/5d48643d-b571-4800-925e-6b1ef4c54a24/20260722124235319-499.pdf), [the updated BMW Z4 (2022)](https://newsroom.bmwgroup.com/emea/the-updated-bmw-z4), [model year 2023, Canada](https://newsroom.bmwgroup.com/americas/en-ca/pure-driving-pleasure-new-updates-the-bmw-z4-for-model-year-2023).
- Edition releases: [Z4 M40i First Edition](https://newsroom.bmwgroup.com/emea/the-bmw-z4-m40i-first-edition), [Z4 M40i Handschalter](https://newsroom.bmwgroup.com/emea/the-bmw-z4-m40i-handschalter), [2025 Z4 M40i 6-speed manual (US)](https://newsroom.bmwgroup.com/americas/the-new-2025-bmw-z4-m40i-6-speed-manual), [Z4 Final Edition (US)](https://newsroom.bmwgroup.com/americas/the-bmw-z4-final-edition).
- A [BMW Z4 brochure (July 2020)](https://xr793.com/wp-content/uploads/2021/01/2020-BMW-Z4-Roadster.pdf): its colour swatches are the reference for the `hex` values (San Francisco Red reads as a deep, warm, pure red, about #a90400 to #c20800 in print, not coral or orange-red).

| Option | Code | Verdict | Source |
|---|---|---|---|
| Black Sapphire metallic | 475 | real, 2019 to 2025 | price lists 2019, 2022, 2025 |
| Alpine White non-metallic | 300 | real, 2019 to 2025 | price lists |
| Mineral White metallic | A96 | real, 2019 to 2022 | price lists 2019, 2022; brochure |
| Glacier Silver metallic | A83 | real, 2019 to 2022 | price lists 2019, 2022 |
| Skyscraper Grey metallic | C4W | real, from the 2022 update | 2022 press kit; price list 2025 |
| San Francisco Red metallic | C34 | real, 2019 to 2025 | price lists |
| Misano Blue metallic | C1D | real, 2019 to 2022 (M Sport, M40i) | price lists 2019, 2022 |
| Mediterranean Blue metallic | C10 | real, 2019 to 2022 | price lists 2019, 2022 |
| Portimao Blue metallic | C31 | real, from the 2022 update | 2022 press kit; price list 2025 |
| Thundernight metallic | C56 | real, from the 2022 update | 2022 press kit; price list 2025 |
| BMW Individual Frozen Grey II metallic (matt) | C37 | real, 2019 to 2025 (M Sport, M40i) | price lists |
| BMW Individual Frozen Deep Green metallic (matt) | C7L | real, 2024 on (Handschalter, Pure Impulse) | Handschalter release; price list 2025 |
| Calipers: M Sport brakes, blue | 2NH | real | price lists 2019 to 2025 |
| Calipers: M Sport brakes, red high-gloss | 3M2 | real, from 2021 | price lists 2021 to 2025; 2022 press kit |
| Calipers: black | | removed (never listed for the G29); stored looks take blue | |
| Calipers: gold | | removed (never listed for the G29); stored looks take red | |
| 19" 800 M double-spoke, Bicolour Cerium Grey matt | 1P5 | real (the car's own casting and default) | price lists |
| 19" 800 M double-spoke, Bicolour Jet Black | 1R8 | real, 2024 editions | price list 2025; edition releases |
| 800 M in Ferric Grey, Orbit Grey or Jet Black | | removed (not listed on this casting); take Cerium Grey, Cerium Grey and Bicolour Jet Black | |
| Rim finish Reflex Silver | | removed (BMW lists it only on the 17" 768, not modelled); takes Cerium Grey | |
| Rim finish Gold Bronze | | removed (never listed for the Z4); takes Cerium Grey | |
| 19" 772 V-spoke, Bicolour Ferric Grey | 1SV | real, 2019 to 2022 | price lists 2019, 2022 |
| 18" 798 M double-spoke, Bicolour Ferric Grey | 1P1 | real | price lists |
| 18" 798 M double-spoke, Bicolour Orbit Grey | 1P2 | real | price lists |
| 19" 799 M double-spoke, Bicolour Jet Black | 1P3 | real | price lists |
| 19" 799 M double-spoke, Jet Black | 1P4 | real | price lists |
| Windscreen tint Light, Dark | | removed (the G29 has only heat- and sun-protection glass, no tinted or privacy glass); take Clear | price lists |
| Finish override (a matte or solid version of a metallic) | | not offered: each paint shows only its own finish | |
| Liveries, stripes and pinstripes | | not factory options (no stripes or decals in any BMW list); removed 23 December 2026 | price lists |
| Number plate text | | not a vehicle option (a Greek registration plate); kept | |
| Soft top | | not offered in the Garage (the car is always open); BMW listed black and anthracite silver effect (3YA) | price lists |

Not verified from BMW material: a 2023 or 2024 price list confirming exactly which launch colours left at the 2022 update; the colour of the standard (non-M) brakes. BMW publishes no colour values, so every `hex` is an approximation.

## G29 wheel geometry

The stock 19-inch wheel in `Art/roadster.py` is an approximation of the 800 M double-spoke, identified by the five pairs of stepped shoulders, turned tips and interrupted lip. The factory reference for 800 M here is the bicolour matt Cerium Grey version, which the Garage offers in the model's own materials; the only other 800 M finish is BMW's Bicolour Jet Black.

`Art/wheels.py` generates the additional wheels and the distance models in `Generated/wheels.glb`. All profile sections, geometry and materials are original to this project. The enamel centre uses the same geometric treatment as the car. The references below informed dimensions, finish combinations and visual comparisons only. No catalogue images, extracted geometry, textures or third-party meshes are included or licensed for redistribution. Include design and trademark questions in the vehicle review above.

- [BMW Z4 G29 launch brochure, Wheels and tyres, printed page 24](https://storage.googleapis.com/bmw-storage/bmw-my/brochures/bmw-z4.pdf#page=13) shows all four styles and finishes together. The selection spans the G29 range, including combinations originally offered on other trims. [BMW Australia specification guide, Wheels and paintwork](https://www.bmw.com/content/dam/bmw/marketAU/bmw_com/all-models/specification_guide_2021/november/BMW_Z4_Specification_Guide_G29.pdf#page=5) gives the staggered M wheel and tyre sizes.
- [772 V-spoke](https://www.werksraeder24.com/4x-bmw-felgensatz-z4-g29-19-zoll-styling-772-v-speiche.html) and [mounted view](https://www.accessoires-bmw.fr/jantes-19-pouces-bmw/5531-jante-19-en-alliage-leger-a-rayons-en-v-style-772-pour-bmw-z4-g29.html). 19-inch bicolour Ferric Grey, flared outer pads.
- [798 M double-spoke](https://www.werksraeder24.com/bmw-einzelfelge-z4-g29-18-zoll-styling-798-m-doppelspeiche-1.html) and [mounted view](https://www.ebay.com/itm/256940659537). Bicolour Ferric Grey uses 8J and 9J with 225/45 and 255/40 R18. Bicolour Orbit Grey uses 9J and 10J with 255/40 and 275/40 R18.
- [799 M double-spoke](https://www.originelevelgen24.nl/bmw-alufelgen-z4-g29-19-zoll-799-m-doppelspeiche-bicolor-wr0006340-1.html) and [front detail](https://store.shopping.yahoo.co.jp/shonei-tire/i3950.html). BMW offered bicolour Jet Black and solid [Jet Black](https://shop.bmw.co.uk/product/genuine-19-disc-wheel-rim-light-alloy-jet-black-9jx19-et-32-36-11-8-091-763). Like 772 and [800 M](https://store.shopping.yahoo.co.jp/taiheishopping/a052500092.html), the 19-inch set uses 9J and 10J with 255/35 and 275/35 R19.

### Summer tyres

[The 2023 BMW Z4 Roadster, BMW of North America](https://www.press.bmwgroup.com/usa/article/detail/T0404166EN_US/the-2023-bmw-z4-roadster%3A-pure-driving-pleasure?language=en_US) lists 255/40 ZR18 and 275/40 ZR18, and 255/35 ZR19 and 275/35 ZR19. [BMW's UK launch notes](https://www.press.bmwgroup.com/united-kingdom/article/detail/T0404076EN_GB/the-updated-bmw-z4?showMedia=photo) also list the narrower 225/45 and 255/40 R18 combination for the other trims represented in the Garage. These references supplied dimensions only. The profile, mould pattern, lettering strokes and packed texture are original procedural work in `Art/tyres.py`. No external font, tyre photograph, brand mark or third-party texture is used.

## The fall into the sea

The water thrown up, the foam, the car seen under water and the sounds of it (slap, rushing water, bubbles) are written for this project in `Tools/splash.js` and `seaSounds()` in `Tools/world-sound.js` on 23 December 2026. The sounds are synthesised when the game loads. No recording, picture or third-party shader is used.
