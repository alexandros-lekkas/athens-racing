"""Cut seamless, pitch-exact engine loops from a recording of a straight six.

Usage: python -I Tools/engine-loops.py SOURCE.ogg TRACK.json OUT_DIR [--wav DIR]

TRACK.json holds {"t": [...], "rpm": [...]}: the engine speed tracked from the
recording's order-3 line (rpm / 20 Hz), every 10 ms. For each loop below the
segment around the chosen time is resampled pitch-synchronously: the engine's
phase, integrated from the track, is made to advance at a constant rate, so a
sweep becomes a steady note at one engine speed. The period of the result is
then measured by autocorrelation and the warp corrected until it is exact.
Each loop is a whole number of 720-degree cycles whose length is a whole
number of samples at both 48 and 44.1 kHz (a multiple of 1/300 s), with the
seam crossfaded over three cycles and the start on an upward zero crossing.
Files are AAC in MP4 (Chrome and Safari both decode it with decodeAudioData),
with 0.1 s of wrap-around on each side so an encoder's priming offset cannot
reach the loop points. The manifest records each loop's exact rpm, sample
count, source time, level and harmonic-to-noise ratio (source and loop).
"""
import sys, json, subprocess, os, numpy as np
from scipy.signal import resample_poly, butter, sosfiltfilt

SR = 48000
CLEAN = {'on': 6, 'off': 10, 'idle': 12}
# name, load, target rpm, time to search around (s), seconds of loop wanted.
# From the CC0 Toyota Supra chassis-dyno recording (freesound 496171): the
# on-load hold and pull run from 11.5 to 25 s, the overrun from 25.6 to
# 30.3 s, warm idle after 31 s, part-throttle revs in gear before 11 s.
PLAN = [
    ('idle', 'idle', 740, 33.6, 1.3),
    ('on-1900', 'on', 1900, 1.6, .9),
    ('on-2500', 'on', 2500, 2.75, .7),
    ('on-3200', 'on', 3200, 11.9, .8),
    ('on-3600', 'on', 3600, 18.1, .8),
    ('on-4200', 'on', 4200, 20.5, .6),
    ('on-4900', 'on', 4900, 21.9, .5),
    ('on-5600', 'on', 5600, 22.65, .45),
    ('on-6300', 'on', 6300, 23.15, .4),
    ('on-7000', 'on', 7000, 23.8, .4),
    ('off-1800', 'off', 1800, 29.1, .8),
    ('off-2500', 'off', 2500, 28.5, .7),
    ('off-3200', 'off', 3200, 28.0, .6),
    ('off-4000', 'off', 4000, 27.4, .5),
    ('off-4900', 'off', 4900, 27.0, .45),
    ('off-5600', 'off', 5600, 26.6, .4),
    ('off-6300', 'off', 6300, 26.3, .4),
    ('off-7000', 'off', 7000, 26.1, .4),
]

def load(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)

def hnr(x, rpm, lo=60, hi=6000):
    """Harmonic-to-noise ratio in dB: power within +-1.2 Hz (at least one bin)
    of every multiple of the 720-degree cycle frequency (rpm / 120, so every
    half order) from lo to hi Hz, against the power between them. Hann
    windows of 65,536 samples (1.37 s), hopped by half, averaged; the same
    definition as hnr() in Tests/motor-lab.mjs."""
    n = 65536
    n = min(n, len(x))
    w = np.hanning(n); f = np.fft.rfftfreq(n, 1 / SR)
    P = 0
    for i in range(0, len(x) - n + 1, n // 2):
        P = P + np.abs(np.fft.rfft(w * x[i:i + n])) ** 2
    band = (f >= lo) & (f <= hi)
    f0 = rpm / 120
    d = np.abs(f - np.round(f / f0) * f0)
    harm = band & (d <= max(1.2, f[1]))
    return 10 * np.log10(P[harm].sum() / max(P[band & ~harm].sum(), 1e-30))

def warp(x, xs8, track_t, track_r, tc, rpm, n_out):
    """Resample so the engine phase advances at rpm / 120 cycles per second,
    with output sample n_out / 2 at source time tc."""
    dt = track_t[1] - track_t[0]
    phase = np.concatenate([[0], np.cumsum(track_r[:-1] / 120 * dt)])
    p_c = np.interp(tc, track_t, phase)
    p_out = p_c + (np.arange(n_out) - n_out / 2) * rpm / 120 / SR
    t_src = np.interp(p_out, phase, track_t)
    return np.interp(t_src * SR * 8, np.arange(len(xs8)), xs8)

def period(y, guess):
    """Autocorrelation lag (samples, fractional) nearest guess."""
    a = int(guess * .97); b = int(guess * 1.03) + 2
    m = len(y) - b
    ref = y[:m]
    c = np.array([np.dot(ref, y[k:k + m]) / np.sqrt(np.dot(y[k:k + m], y[k:k + m]) * np.dot(ref, ref)) for k in range(a, b)])
    j = int(np.argmax(c))
    if 0 < j < len(c) - 1:
        p, q, r = c[j - 1:j + 2]; j = j + .5 * (p - r) / (p - 2 * q + r)
    return a + j, float(c.max())

def template(loop, cycles, points=720):
    """One engine cycle averaged over the loop, low-passed to order 15,
    resampled to `points` per cycle."""
    L = len(loop); A = np.fft.rfft(loop)
    keep = np.zeros(len(A)); h = np.arange(1, 31) * cycles
    keep[h[h < len(A)]] = 1
    y = np.fft.irfft(A * keep, L)
    return np.interp(np.arange(points) * L / cycles / points, np.arange(L), y)

def align(loops):
    """Rotate every loop (circularly, by a fraction of a cycle) so all share
    one engine phase. The player starts every loop at once and keeps their
    rates proportional, so aligned loops stay in phase and the crossfades
    between neighbours (in rpm and in load) cannot beat. Each loop is
    aligned to the running sum of those already aligned, nearest rpm first."""
    order = sorted(range(len(loops)), key=lambda i: abs(loops[i]['rpm'] - 3600))
    ref = None
    for i in order:
        l = loops[i]; a = l['_audio']; N = l['cycles']; L = len(a)
        t = template(a, N)
        if ref is None:
            shift = 0
        else:
            c = np.fft.irfft(np.fft.rfft(ref) * np.conj(np.fft.rfft(t)), len(t))
            shift = int(np.argmax(c))
            t = np.roll(t, shift)
            l['alignCorr'] = round(float(c.max() / np.sqrt(np.dot(ref, ref) * np.dot(t, t))), 3)
        # Rotate the loop by the same fraction of a cycle.
        k = int(round(shift / len(t) * L / N))
        l['_audio'] = np.roll(a, k)
        ref = t / np.sqrt(np.mean(t ** 2)) if ref is None else ref + t / np.sqrt(np.mean(t ** 2))

def build(src, track, out, wav=None):
    x = load(src)
    tr = json.load(open(track)); T = np.array(tr['t']); R = np.array(tr['rpm'])
    xs8 = resample_poly(x, 8, 1)
    sos = butter(2, [25, 9000], 'bandpass', fs=SR, output='sos')
    loops = []
    for name, load_, target, tc, want in PLAN:
        # Nearest time to tc where the track meets the target rpm.
        near = np.abs(T - tc) < .35
        idx = np.where(near)[0]
        tc = float(T[idx[np.argmin(np.abs(R[idx] - target))]])
        # Whole cycles N in K/300 s: rpm = 36000 N / K.
        N = max(4, round(want * target / 120)); K = round(300 * N * 120 / target)
        rpm = 36000 * N / K; L = K * SR // 300
        # The track is good to about half a percent. Fine-tune it here: scale
        # and tilt it to maximise the harmonic-to-noise ratio of the warped
        # segment, which is the same as making its period exactly N cycles.
        n_seg = L + L // 2 + SR // 5
        best = (-1e9, 1, 0)
        for g in np.linspace(-.012, .012, 9):
            for sc in np.linspace(.992, 1.008, 33):
                Rk = R * (sc + g * (T - tc))
                v = hnr(warp(x, xs8, T, Rk, tc, rpm, n_seg), rpm, 60, 2000)
                if v > best[0]: best = (v, sc, g)
        _, sc, g = best
        Rk = R * (sc + g * (T - tc))
        y = sosfiltfilt(sos, warp(x, xs8, T, Rk, tc, rpm, n_seg))
        lag, corr = period(y, L)
        src_hnr = hnr(sosfiltfilt(sos, warp(x, xs8, T, Rk, tc, rpm, 65536 + 16384)), rpm)
        # Start on an upward zero crossing of the low-passed note near SR/10.
        low = sosfiltfilt(butter(2, rpm / 20 * 1.5, fs=SR, output='sos'), y)
        s0 = SR // 10 + int(np.argmax((low[SR // 10:SR // 10 + L // 4] < 0) & (low[SR // 10 + 1:SR // 10 + L // 4 + 1] >= 0)))
        X = min(L // 3, int(3 * 120 / rpm * SR))
        seg = y[s0:s0 + L + X].copy()
        fade = np.linspace(0, 1, X)
        loop = seg[:L].copy()
        loop[:X] = seg[:X] * fade + seg[L:L + X] * (1 - fade)
        # The loop is exactly N cycles long, so in its own FFT every half order
        # falls on a multiple of bin N. Bins next to them carry the cycle-to-
        # cycle variation of a real engine and are kept; the rest is mostly the
        # dyno's rollers and fans, turned down by CLEAN dB (not removed: a
        # perfectly periodic note would sound synthetic). Circular, so the
        # seam stays seamless.
        A = np.fft.rfft(loop); k = np.arange(len(A)); fk = k * SR / L
        near = np.minimum(k % N, N - k % N) <= 1
        A[~near] *= 10 ** (-CLEAN[load_] / 20)
        A[fk > 9000] *= np.exp(-(fk[fk > 9000] - 9000) / 2500)
        loop = np.fft.irfft(A, L)
        # Even out the level inside the loop: the recording swells and dips
        # over a second (the dyno, the sweep), which a loop would repeat as a
        # wobble at its own rate. Divide by most of the four-cycle RMS
        # envelope (circular, so still seamless).
        w4 = int(4 * 120 / rpm * SR)
        p2 = np.concatenate([loop[-w4:], loop, loop[:w4]]) ** 2
        env = np.sqrt(np.convolve(p2, np.ones(w4) / w4, 'same')[w4:-w4])
        before = 20 * np.log10(env.max() / env.min())
        loop = loop * (env.mean() / env) ** .8
        p2 = np.concatenate([loop[-w4:], loop, loop[:w4]]) ** 2
        env = np.sqrt(np.convolve(p2, np.ones(w4) / w4, 'same')[w4:-w4])
        after = 20 * np.log10(env.max() / env.min())
        rms = float(np.sqrt(np.mean(loop ** 2)))
        loops.append(dict(name=name, load=load_, rpm=round(rpm, 3), cycles=N, samples=int(L), seconds=L / SR, sourceTime=round(tc, 3),
                          sourceRpm=round(float(np.interp(tc, T, R)), 1), trackScale=round(float(sc), 5), trackTilt=round(float(g), 4),
                          correlation=round(corr, 3), cleanDb=CLEAN[load_], swingDb=[round(float(before), 1), round(float(after), 1)], sourceHnr=round(float(src_hnr), 2), level=round(20 * np.log10(rms), 2)))
        loops[-1]['_audio'] = loop
        print(f'{name:9} {rpm:7.1f} rpm  {N:3d} cycles {L / SR:.3f} s  t={tc:6.2f}  corr {corr:.3f}  scale {loops[-1]["trackScale"]}  srcHNR {src_hnr:5.1f} dB  level {loops[-1]["level"]:6.1f} dBFS')
    align(loops)
    # Normalise every loop to the same RMS; keep the source level in the manifest.
    os.makedirs(out, exist_ok=True)
    if wav: os.makedirs(wav, exist_ok=True)
    total = 0
    for l in loops:
        a = l.pop('_audio'); a = a / np.sqrt(np.mean(a ** 2)) * 10 ** (-18 / 20)
        l['peak'] = round(float(np.abs(a).max()), 3)
        l['loopHnr'] = round(float(hnr(np.tile(a, int(np.ceil(98304 / len(a))))[:98304], l['rpm'])), 2)
        M = SR // 10
        body = np.concatenate([a[-M:], a, a[:M]]).astype(np.float32)
        raw = os.path.join(out, l['name'] + '.raw')
        body.tofile(raw)
        l['file'] = l['name'] + '.m4a'; l['pad'] = M / SR
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', raw, '-c:a', 'aac', '-b:a', '72k',
                        '-movflags', '+faststart', os.path.join(out, l['file'])], check=True)
        if wav: subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', raw, os.path.join(wav, l['name'] + '.wav')], check=True)
        os.remove(raw)
        l['bytes'] = os.path.getsize(os.path.join(out, l['file'])); total += l['bytes']
    meta = dict(source='freesound.org/s/496171 (editboy23, CC0 1.0): Toyota Supra turbo straight six on a chassis dyno',
                sampleRate=SR, normalisedRms=-18, note='rpm is exact: whole cycles over samples; play from pad to pad + seconds', loops=loops)
    json.dump(meta, open(os.path.join(out, 'manifest.json'), 'w'), indent=1)
    print(f'{len(loops)} loops, {total / 1024:.0f} KiB')

if __name__ == '__main__':
    a = sys.argv[1:]
    wav = a[a.index('--wav') + 1] if '--wav' in a else None
    build(a[0], a[1], a[2], wav)
