# G29 wheel casting spec

Run Blender 2.92 in background mode. Each rim module owns one casting. Its entry point is `build(w, low)` returning a new `roadster.Part`. The argument `w` is the wheels.py module. Use `w.loft(style, low, PROFILE)` as a starting point or build custom topology with `w.Part`, `w.lathe`, `w.point`, `w.line`, grid and emit. No side effects at import, no scene or export work in a casting module. Only the integrator exports and packs wheels.glb.

- Work in mm. The origin is the axle centre projected onto the front flange plane. X forward, Z up, +Y outboard. `w.point(angle, radial, depth, tangent=0)` converts mm to Blender metres. Depth 0 is 112 mm out on the front axle, 125 mm rear. Rotate about Y to roll. The runtime turns the assembly 180° around Z for the right side before rolling it.
- The common hub has a 56 mm cap, five bolts on 112 mm PCD at angles w.phase + pi/5 + i*2*pi/5, 14 mm radius bolt wells at depth −18, bowl radius 78 at −32 to 33 at −19 mm. Join the face into this bowl behind its edge. Leave the wells open. Keep spoke backs at depth −22 mm or above at radii 120–195 to clear the fixed body caliper. Disc front at −53, radius 183 mm.
- 19″ 772 and 799 M use 9J/10J, 255/35 and 275/35, bead radius 241.3, lip 258 mm. 18″ 798 M uses 9J/10J, 255/40 and 275/40 or 8J/9J, 225/45 and 255/40, bead radius 228.6, lip 245 mm. Join the dark rear barrel at depth −47 mm and radius bead minus 21. The shared tyres, brake disc, bolts, centre cap, fixed calipers and rear barrel are handled outside the casting.
- Use w.paint (Z4_Casting, the chosen finish), w.cut (Z4_DiamondCut, machined land), w.satin (Z4_Graphite), w.ink (Z4_GlossBlack) and w.recess (Z4_Recess). 799 M's all-black option also paints w.cut. Model the lip, spoke profiles and front step with real depth. Match the openings, casting shadows, spoke flare and edge highlights in the references. No imported mesh or texture.
- Casting only including lip and step, at most 5,550 triangles full and 1,300 low. Total per complete wheel must stay under stock 15,530 front and 15,510 rear. Low is used on Potato, at distance and on the ghost. Preserve the outline there. No drawing multiple wheels per hub.
- From the repo root, after committing only your script, run one PC inspection per iteration via the shared branch queue. Substitute your number for 772 in both commands. Output is a frontal and oblique pair on one sheet. Inspect with view_image and compare to the photographs. Only edit your rim file.

```sh
~/.config/agents/bin/athens-gpu-exec --timeout 3600 -- 'cd game && "C:\Program Files\Blender Foundation\Blender 2.92\blender.exe" -b --factory-startup -t 4 --python-exit-code 1 -P Art/rim_study.py -- 772'
scp gpu:C:/ProgramData/athens/w/lane-wheels/game/.scratch/study-772.jpg /home/alex/documents/athens-racing/.scratch/lanes/wheels/study-772.jpg
```
