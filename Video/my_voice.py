"""Use a person's recordings (video/my_voice/) instead of the AI voice: clean each one, and find when each word is said.

Enhancing: low rumble cut, light noise reduction, a little less boxiness and more clarity, gentle compression, one
loudness for all. The words and the pace are left alone; only the silence before and after is trimmed.
Word times: the AI voice reads the same text and its word times are known, so the two recordings are lined up by
sound (dynamic time warping on their spectra) and the times carried over. Everything runs on this computer.
"""
import json
import re
import subprocess
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
KEYS = [1, 2, 3, 4, 5, 6, 7, "7b", 8]
SR, HOP = 16000, 160
CLEAN = ("highpass=f=80,afftdn=nr=14:nf=-58:tn=1,equalizer=f=280:t=q:w=1.0:g=-2.5,equalizer=f=3400:t=q:w=0.9:g=2.5,"
         "equalizer=f=9000:t=q:w=0.8:g=1.5,deesser=i=0.25,acompressor=threshold=-24dB:ratio=2.5:attack=12:release=180:makeup=2")


def ff(*a, **k):
    return subprocess.run(["ffmpeg", "-hide_banner", "-y", *map(str, a)], check=True, capture_output=True, **k)


def pcm(path) -> np.ndarray:
    return np.frombuffer(ff("-i", path, "-ac", 1, "-ar", SR, "-f", "f32le", "-").stdout, np.float32)


def mfcc(x: np.ndarray) -> np.ndarray:
    n = 512
    fr = np.lib.stride_tricks.sliding_window_view(np.pad(x, (n // 2, n)), n)[::HOP] * np.hanning(n)
    p = np.abs(np.fft.rfft(fr)) ** 2
    mel = np.linspace(2595 * np.log10(1 + 100 / 700), 2595 * np.log10(1 + 7000 / 700), 34)
    hz = 700 * (10 ** (mel / 2595) - 1)
    f = np.fft.rfftfreq(n, 1 / SR)
    fb = np.array([np.clip(np.minimum((f - a) / (b - a), (c - f) / (c - b)), 0, None) for a, b, c in zip(hz, hz[1:], hz[2:])])
    e = np.log(p @ fb.T + 1e-6)
    e = np.maximum(e, e.max() - 9)
    q = e.shape[1]
    c = e @ np.cos(np.pi * (np.arange(q)[:, None] + 0.5) * np.arange(14) / q)      # DCT-II: the spectrum's shape
    c[:, 0] *= 0.5
    c = (c - c.mean(0)) / (c.std(0) + 1e-6)
    return np.hstack([c, np.gradient(c, axis=0) * 2])


def align(ref: np.ndarray, mine: np.ndarray):
    """For each frame of the reference, the matching frame of the recording; and the mean distance along the path."""
    a, b = mfcc(ref), mfcc(mine)
    d = np.sqrt(np.maximum((a**2).sum(1)[:, None] + (b**2).sum(1)[None] - 2 * a @ b.T, 0))
    n, m = d.shape
    D = np.full((n + 1, m + 1), np.inf)
    D[0, 0] = 0
    for i in range(1, n + 1):
        row, up, di = D[i], D[i - 1], d[i - 1]
        best = np.minimum(up[:-1], up[1:] + 0.6)
        prev = np.inf
        for j in range(m):
            prev = min(best[j], prev + 0.6) + di[j]
            row[j + 1] = prev
    i, j, path, cost = n, m, {}, []
    while i > 0 and j > 0:
        path[i - 1] = j - 1
        cost.append(d[i - 1, j - 1])
        s = np.argmin([D[i - 1, j - 1], D[i - 1, j] + 0.6, D[i, j - 1] + 0.6])
        i, j = (i - 1, j - 1) if s == 0 else (i - 1, j) if s == 1 else (i, j - 1)
    return path, float(np.mean(cost))


def main() -> None:
    for n, k in enumerate(KEYS, 1):
        src = HERE / "my_voice" / ("Recording.m4a" if n == 1 else f"Recording ({n}).m4a")
        x = pcm(src)
        # speech starts and ends where the level rises clearly above the room's noise
        lv = 20 * np.log10(np.sqrt(np.convolve(x**2, np.ones(480) / 480, "same")[::160]) + 1e-9)
        floor = np.percentile(lv, 5)
        on = np.where(lv > max(floor + 14, np.percentile(lv, 95) - 28))[0] / 100
        a, b = max(0, on[0] - 0.12), min(len(x) / SR, on[-1] + 0.25)
        trim = f"atrim={a:.3f}:{b:.3f},asetpts=PTS-STARTPTS"
        probe = ff("-i", src, "-af", f"{trim},aformat=channel_layouts=mono,{CLEAN},loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json",
                   "-f", "null", "-").stderr.decode()
        m = json.loads(re.findall(r"\{[^{}]*input_i[^{}]*\}", probe)[-1])
        ln = (f"loudnorm=I=-16:TP=-1.5:LRA=11:linear=true:measured_I={m['input_i']}:measured_TP={m['input_tp']}:"
              f"measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:offset={m['target_offset']}")
        out = HERE / f"my{k}.wav"
        ff("-i", src, "-af", f"{trim},aformat=channel_layouts=mono,{CLEAN},{ln},afade=t=in:d=0.04,aresample=48000", "-ac", 1, out)
        words = json.loads((HERE / "frames" / "ai_voice" / f"seg{k}_words.json").read_text(encoding="utf-8"))
        path, cost = align(pcm(HERE / "frames" / "ai_voice" / f"seg{k}.mp3"), pcm(out))
        mine = [[round(path.get(int(t * 100), 0) / 100, 2), w] for t, w in words]
        (HERE / "frames" / f"seg{k}_words.json").write_text(json.dumps(mine), encoding="utf-8")
        print(f"{k}: room {floor:.0f} dB, cut {a:.2f}-{b:.2f} of {len(x)/SR:.2f} s, in {m['input_i']} LUFS, match {cost:.2f}", flush=True)
        print("   ", " ".join(f"{w}@{t}" for t, w in mine))


if __name__ == "__main__":
    main()
