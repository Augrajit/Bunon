"""One mp3 per segment with edge-tts, plus the time each word is spoken (make_video.py times its clicks by them)."""
import asyncio
import json
import sys
from pathlib import Path

import edge_tts

from segments import SEGMENTS, spoken

HERE = Path(__file__).resolve().parent
VOICE, RATE = "en-IN-PrabhatNeural", "+5%"


async def one(k, text: str) -> None:
    words = []
    with open(HERE / f"seg{k}.mp3", "wb") as f:
        async for c in edge_tts.Communicate(spoken(text), VOICE, rate=RATE, boundary="WordBoundary").stream():
            if c["type"] == "audio":
                f.write(c["data"])
            elif c["type"] == "WordBoundary":
                words.append([round(c["offset"] / 1e7, 2), c["text"]])
    (HERE / "frames").mkdir(exist_ok=True)
    (HERE / "frames" / f"seg{k}_words.json").write_text(json.dumps(words), encoding="utf-8")


async def main() -> None:
    for k in [int(a) if a.isdigit() else a for a in sys.argv[1:]] or SEGMENTS:
        await one(k, SEGMENTS[k])

asyncio.run(main())
