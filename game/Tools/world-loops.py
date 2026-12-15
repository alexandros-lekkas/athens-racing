"""Build Content/world-sound from Freesound HQ Ogg previews (docs/audio-sources.md).
python3 Tools/world-loops.py .reference/world   # ID.ogg per recording, ffmpeg on PATH
"""
from array import array
import json
import math
from pathlib import Path
import subprocess
import sys

RATE = 48000
PAD = 4096
# Name, Freesound ID, in point, duration before rounding, overlap (0 = shot),
# high and low cuts expressed as passband endpoints in Hz. Keep engine orders
# out of the road / skid recordings and subsonic wind out of the limiter.
CUTS = [
    ('slow', 591079, 16, 3.2, .4, 140, 1400),
    ('roll', 403667, 8, 3.8, .5, 135, 1950),
    ('fast', 520999, 126, 4.1, .6, 185, 2450),
    ('scrub', 71738, 2.45, 1.15, .12, 340, 940),
    ('light', 71737, 6.42, 1.37, .16, 740, 2100),
    ('squeal', 71738, 5.91, 1.12, .17, 680, 3700),
    ('gravel', 251662, 7, 3.1, .32, 90, 4900),
    ('dirt', 637192, 6.2, 3.6, .35, 75, 2300),
    ('kerb', 62652, 5, 1.8, .24, 55, 1400),
    ('wind', 439242, 11, 5.5, .65, 65, 700),
    ('spool', 659544, .13, .72, .12, 1260, 2650),
    ('vent', 659544, 1.08, .68, 0, 2200, 7800),
    ('pop', 675723, 5.79, .37, 0, 100, 2300),
    ('crunch', 451665, 30.79, .98, 0, 60, 5600),
    ('scrape', 534853, 2.85, 2.66, .32, 160, 4100),
    ('post', 531378, 0, .47, 0, 100, 3400),
    ('plastic', 405655, 0, .55, 0, 55, 2300),
    ('sea', 648860, 14, 8.2, 1, 80, 6500),
    ('cicadas', 438977, 15, 6.7, .85, 3200, 8200),
    ('town', 732690, 18, 6.2, .72, 80, 2600),
    ('pass', 176215, 5.55, 3.9, 0, 95, 5800),
]


def bake(src, out, name, ident, start, duration, fade, lo, hi):
    # Align repeated sections to AAC frames. Encode the seam in the middle
    # of continuous audio on both ends, clear of decoder priming and tails.
    n = round(duration * RATE / 1024) * 1024
    m = round(fade * RATE)
    filters = [f'highpass=f={lo}', f'lowpass=f={hi}'] * 2
    if name == 'spool':
        filters.append('equalizer=f=1430:t=q:w=16:g=15')
    cmd = ['ffmpeg', '-v', 'error', '-i', str(src / f'{ident}.ogg'),
           '-ss', str(start), '-t', str((n+m)/RATE + .01), '-ac', '1',
           '-ar', str(RATE), '-af', ','.join(filters), '-f', 'f32le', '-']
    x = array('f', subprocess.check_output(cmd))
    if len(x) < n+m:
        raise ValueError(f'{ident} too short for {name}')
    if m:
        for i in range(m):
            t = math.pi * .5 * i / (m-1)
            x[i] = x[i] * math.sin(t) + x[n+i] * math.cos(t)
    else:
        for i in range(96):
            x[i] *= i / 96
        tail = min(n//3, 5600)
        for i in range(tail):
            x[n-1-i] *= i / tail
    x = x[:n]
    rms = math.sqrt(sum(v*v for v in x)/n)
    scale = min(.126 / rms, .84 / max(map(abs, x)))
    x = array('f', (v * scale for v in x))
    body = x[-PAD:] + x + x[:PAD] if m else x + array('f', [0]) * 1024
    file = out / (name + '.m4a')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE),
                    '-ac', '1', '-i', '-', '-c:a', 'aac', '-b:a', '48k', str(file)],
                   input=body.tobytes(), check=True)
    print(name, file.stat().st_size, round(20*math.log10(rms*scale), 1))
    return dict(name=name, file=file.name, samples=n, pad=PAD/RATE if m else 0,
                source=ident, start=start, overlap=fade)


if __name__ == '__main__':
    out = Path('Content/world-sound')
    out.mkdir(exist_ok=True)
    items = [bake(Path(sys.argv[1]), out, *cut) for cut in CUTS]
    (out / 'manifest.json').write_text(json.dumps(dict(sampleRate=RATE, loops=items), indent=2)+'\n')
