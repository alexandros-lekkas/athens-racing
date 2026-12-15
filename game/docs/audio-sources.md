# Audio sources

The page embeds the CC0 engine and world recordings below via
`Tools/sound-pack.mjs`. Originals stay outside Git. Only the processed game
clips are checked in. Downloaded 13 December 2026.

## In the game

### Engine: Toyota Supra on a chassis dyno (CC0)

- Page: <https://freesound.org/s/496171/> ("Import car revs on Chassis Dyno with Turbo.wav")
- Author: editboy23 (Freesound user)
- Licence shown on the page: "Creative Commons 0", linking to <https://creativecommons.org/publicdomain/zero/1.0/> (CC0 1.0 Universal Public Domain Dedication). No attribution is required; it is given here anyway.
- Uploader's description: "This is a Toyota Supra on a chassis dyno being revved to the max. It has a turbo on it and you can hear it whining. It gets extremely loud to the point of distortion, but it will be a great sound for somebody who needs an engine rev without the vehicle passing by." Tags: accelerate, car, engine, high, import, manual, performance, rev, shift, transmission, turbo. 48 kHz, 16 bit, stereo original; 35.5 s.
- File used: HQ preview `496171_1784475-hq.ogg`, 613,197 bytes, SHA-256 `0b5f744f399b246385b68f6936005c35f8564c763c8e31609bdb54b063a57372`.
- What it is, as measured (Tools/sound.md): a turbocharged straight six (order 3 = rpm/20 Hz leads, orders 6, 9, 12 present, half orders faint). The model and engine (a turbo Supra is a 2JZ-GTE or a 7M-GTE, both straight sixes; an A90 would be a B58) are not stated. On load 3,200 to about 7,800 rpm, overrun back to idle, warm idle.
- Used for: all 18 engine loops (`Content/engine/idle.m4a`, `on-*.m4a`, `off-*.m4a`) and the rpm trace `Content/engine/source-track.json`.

### Tyres, air, contact and coast

Every row is a Freesound recording returned with the **Creative Commons 0**
licence label on the individual result ([CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)).
Links give the uploader and exact preview. Save the HQ Ogg previews as
`ID.ogg` in `.reference/world/`, then run
`python3 Tools/world-loops.py .reference/world` with ffmpeg installed.
Trim points, passbands, overlaps and the AAC recipe are in that script.
`Content/world-sound/manifest.json` records the resulting frame counts.

| Clip | Recording and author | Preview | SHA-256 |
|---|---|---|---|
| slow | [Car rolling on asphalt .wav](https://freesound.org/people/orlandorizo/sounds/591079/) by orlandorizo | [591079](https://cdn.freesound.org/previews/591/591079_6411813-hq.ogg) | `6fee8d0da5fd975bc28a6486e4c2415ccd31ae8914b19e9280cd8271f390ac39` |
| roll | [INTERIOR_HIGHWAY_SUV.WAV](https://freesound.org/people/peqdavid5/sounds/403667/) by peqdavid5 | [403667](https://cdn.freesound.org/previews/403/403667_6491199-hq.ogg) | `a6b83fa27b5a0c93cd67b6db9a43f4ebdd6dd2aee87fd19236547383432d9eb0` |
| fast | [191115_SkodaRoomster_Autobahn_ST.wav](https://freesound.org/people/blaukreuz/sounds/520999/) by blaukreuz | [520999](https://cdn.freesound.org/previews/520/520999_623488-hq.ogg) | `d611ae3e4f6b3a2b393c0e565a3e36cdefd31e6f927b23702876a62552c07caf` |
| scrub, squeal | [Chrysler LHS tire squeal 03 (04-25-2009).wav](https://freesound.org/people/audible-edge/sounds/71738/) by audible-edge | [71738](https://cdn.freesound.org/previews/71/71738_995351-hq.ogg) | `9897d5837b468ef17537f4a152521af35a5cad0de321908c59bd2f5ebba7ab22` |
| light | [Chrysler LHS tire squeal 02 (04-25-2009).wav](https://freesound.org/people/audible-edge/sounds/71737/) by audible-edge | [71737](https://cdn.freesound.org/previews/71/71737_995351-hq.ogg) | `a2fd2f294c1adafc99e9f487d675ffaaef30e71c235e77d81105d426b992d02e` |
| gravel | [Tires on Gravel Road 2](https://freesound.org/people/OBXJohn/sounds/251662/) by OBXJohn | [251662](https://cdn.freesound.org/previews/251/251662_3719168-hq.ogg) | `9fc732709cd5ac532d5fd351dbc33ecaa655c0460645a4f2208e75de0bf34b71` |
| dirt | [auto truck int driving on dirt road +small rocks hitting bottom of car.flac](https://freesound.org/people/kyles/sounds/637192/) by kyles | [637192](https://cdn.freesound.org/previews/637/637192_612689-hq.ogg) | `1d14a6006b8cbbcab2b855ef1b6b94fda6e6858e426b998b40c6fc0813838677` |
| kerb | [rumble strip exit 41.wav](https://freesound.org/people/bsumusictech/sounds/62652/) by bsumusictech | [62652](https://cdn.freesound.org/previews/62/62652_791247-hq.ogg) | `0f7116f45f4ee76530aa1e83890a620d53febfe1c8a14641812f768b82d8a6b8` |
| wind | [Car Strong Wind Noise.mp3](https://freesound.org/people/FunWithSound/sounds/439242/) by FunWithSound | [439242](https://cdn.freesound.org/previews/439/439242_6456158-hq.ogg) | `c8cf4bbab71a95215aa2153ac2c5095180e453a00c8778f44b00f663be2ee05f` |
| spool, vent | [Turbo Spooling and Blow Off.WAV](https://freesound.org/people/EwanPenman11/sounds/659544/) by EwanPenman11 | [659544](https://cdn.freesound.org/previews/659/659544_13241413-hq.ogg) | `9419747ac5779fe2c90bb71bb76ecc2b05768d85d42398a137ab5280e242538e` |
| pop | [S41-25 Car backfires; reverberant.wav](https://freesound.org/people/craigsmith/sounds/675723/) by craigsmith | [675723](https://cdn.freesound.org/previews/675/675723_2524442-hq.ogg) | `dfdd7b56b1554b0bf8907b311487e14687c284318c8deb9c3c92ac9f8ed23228` |
| crunch | [school bus truck destroy crush smash window break metal bend wreck crunch with forklift yes a forklift because why not.flac](https://freesound.org/people/kyles/sounds/451665/) by kyles | [451665](https://cdn.freesound.org/previews/451/451665_612689-hq.ogg) | `edcb77663f1f84428e9a066fa1ce8cd3d5e790282a4463a41ec12c1abf8168c1` |
| scrape | [MetalScrape_4.wav](https://freesound.org/people/deerlord/sounds/534853/) by deerlord | [534853](https://cdn.freesound.org/previews/534/534853_10898147-hq.ogg) | `1fd2b9f31cb8d57ca9f88289a016453ac3fff8d6684a748ac90ced426b6f4be0` |
| post | [Hitting metal pole](https://freesound.org/people/colorsCrimsonTears/sounds/531378/) by colorsCrimsonTears | [531378](https://cdn.freesound.org/previews/531/531378_11785387-hq.ogg) | `1458a897002ec4a51e963ab30011cecac08bcc40b91ff377e43b11f4548a87ec` |
| plastic | [found trashbin plastic hit.wav](https://freesound.org/people/apinasaundi/sounds/405655/) by apinasaundi | [405655](https://cdn.freesound.org/previews/405/405655_2469791-hq.ogg) | `114f270a1b5b24585db8290ba908451df30bdd99af20aa5d61e13fe72cce0494` |
| sea | [Sea Waves Against Rocks](https://freesound.org/people/emainta/sounds/648860/) by emainta | [648860](https://cdn.freesound.org/previews/648/648860_8860118-hq.ogg) | `9259e9680ef9656f2dc6e2b2e9917fd7b183dcb3278c38d3661fef7642af2422` |
| cicadas | [Cicadas in pine trees](https://freesound.org/people/Kinoton/sounds/438977/) by Kinoton | [438977](https://cdn.freesound.org/previews/438/438977_2247456-hq.ogg) | `4f86421d03944d230b73e687d5a044071a66174f95d5353830d1bd1aa66afb2b` |
| town | [Distant City_Night](https://freesound.org/people/LewisEmmott5/sounds/732690/) by LewisEmmott5 | [732690](https://cdn.freesound.org/previews/732/732690_15889796-hq.ogg) | `2e968fcabb13816ce4368dcf39af3a8d0983e91d891296c69bf8cb2d1786e9e9` |
| pass | [TRANSPORTATION CAR PASS BY 01.wav](https://freesound.org/people/sengjinn/sounds/176215/) by sengjinn | [176215](https://cdn.freesound.org/previews/176/176215_2979997-hq.ogg) | `41ce61a37b401310b4a8abf34844e4ffb5c9d8dbdbda6be03f47541209fead3f` |

These are sound stand-ins. Slow roll uses a compact car on asphalt (speed
unspecified), medium a 50 mph SUV, fast a 130 km/h motorway cruise.
The Chrysler skid cuts are band-limited to reduce the donor engine.
Window wind at speed stands in for roof-down turbulence. Boost and vent
use different bands and moments of the same pass. Backfire is retriggered
for overrun. Kerb uses a rumble strip, plastic a bin, post a struck pole,
crunch a vehicle crushed by forklift. The pine insects are from Greece.
The passing car is distant traffic in the soundscape.

## Retired tyre assets

`Content/engine/tyres.json` and its two clips remain for historical builds.
The current packer excludes both. Retain the following credit if distributing
the old roll. The retired squeal was [johnnydekk’s Foley](https://freesound.org/s/614627/) (CC0).

### Tyre roll: inside a hybrid on electric drive, 50 km/h (CC BY 4.0)

- Page: <https://freesound.org/s/477825/> ("inside car 50 km asphalt electric most 190710_0056.wav")
- Author: klankbeeld (Freesound user)
- Licence shown on the page: "Attribution 4.0", linking to <https://creativecommons.org/licenses/by/4.0/> (Creative Commons Attribution 4.0 International). Redistribution and adaptation are allowed, commercially too, with attribution, a link to the licence and an indication that changes were made.
- Description: "Inside recording. Driving a Toyota Yaris Hybrid. Most electric drive asphalt 50 km/h. Gear chain: Sennheiser mkh30/50 MS > Sound Devices 302 > Tascam dr-100 Mk2. Decoded Mid-side to STEREO. Low cut and compression in Audacity." 160 s.
- File used: HQ preview `477825_1648170-hq.ogg`, 3,471,451 bytes, SHA-256 `adde9f777304e38fab82609a6fe8e3f4e0e22083c51e85a072b491b3249b76de`.
- Used for: `Content/engine/roll.m4a` (8 to 14.6 s, mono, notched at 293, 416, 1,250, 2,100, 2,500 and 3,000 Hz, low-passed at 1.4 kHz, looped).
- **Attribution the game must show** (credits screen, and in any redistributed package):
  "Tyre roll: 'inside car 50 km asphalt electric most 190710_0056.wav' by klankbeeld (https://freesound.org/s/477825/), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Cut, filtered, looped and re-encoded for this game."

## Studied, not used

Other engine-lane candidates.

| Page | Author | Licence | Why not |
|---|---|---|---|
| <https://freesound.org/s/204489/> "START_DRIVE-BMW.wav" (530i, cabin, 523 s) | gthall | CC0 | Cabin of a BMW straight six, but road noise, gear changes and no steady stretches; the engine's rpm could not be traced reliably (half-order ambiguity). The best candidate for a real cabin set in a later round. |
| <https://freesound.org/s/60350/> "Int-Convertible-car01.wav" (BMW convertible, roof down) | karymronda | CC BY 4.0 | Roof-down BMW cabin: harmonics present but buried in wind and road noise (would fail the harmonic-to-noise requirement). |
| <https://freesound.org/s/335345/> "AUDIO M4 WAV.wav" (BMW M4 start and revs) | Andreabarata | CC0 | Long cold idle and free revs only, no load; its comb did not fit a clean order-3 reading. |
| <https://freesound.org/s/415275/>, <https://freesound.org/s/415276/> "BMWM3_01/02" | ikbenraar | CC BY 4.0 | Airstrip runs, model year unknown; not analysed in depth for lack of time. |
| <https://freesound.org/s/433603/> 1995 Mercedes E320 full-throttle pass-by | douglasbruce@look.ca | CC0 | A straight six, but a 14 s pass-by with Doppler, no steady segment. |
| <https://freesound.org/s/173005/> "BMW 320 1988" | ninebilly | CC0 | Short, low quality. |
| <https://freesound.org/s/343369/>, 718130, 499770 (BMW revving) | ccdff2 (CC BY 3.0), C-R-I-X-U-S (CC0), Dakywo (CC0) | as listed | Short free revs, clipped or unknown engine. |
| <https://freesound.org/s/612011/> "inside car 90 km asphalt" | klankbeeld | CC BY 4.0 | Same car at 90 km/h with the petrol engine running. |

Not considered at all: anything non-commercial, no-derivatives, editorial, all-rights-reserved, or ripped from video.
