"""Assemble the Hugging Face Space for the API in build/hf-space/ (gitignored): the Dockerfile's allow-list only (code,
the processed database, the LLM cache, the demo fixtures, the calibration), plus the Space's README header. Then push
that folder to the Space's git repository (DEPLOY.md). Refuses to run if a private folder would be included.

    .venv/Scripts/python.exe tools/build_hf_space.py
"""
from __future__ import annotations

import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "build" / "hf-space"
ALLOW = ["Dockerfile", ".dockerignore", "requirements.txt", "requirements-api.txt", "bunon", "api", "data/processed",
         "data/llm_cache", "data/demo", "data/calibration.json"]
NEVER = ("data/raw", "data/private", "data/Documents", "data/documents", ".env", "data/runtime")
HEADER = """---
title: Bunon API
emoji: 🧵
colorFrom: blue
colorTo: red
sdk: docker
app_port: 7860
pinned: false
---

The API of Bunon (subcontracting you can trust), a hackathon prototype. Factories are real but pseudonymous; capacity,
price and history are synthetic. Source: the project's GitHub repository. Docs at /docs.
"""


def main() -> None:
    assert not any(a.startswith(NEVER) for a in ALLOW)
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)
    for a in ALLOW:
        src, dst = ROOT / a, OUT / a
        dst.parent.mkdir(parents=True, exist_ok=True)
        if src.is_dir():
            shutil.copytree(src, dst, ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
        else:
            shutil.copy2(src, dst)
    (OUT / "README.md").write_text(HEADER, encoding="utf-8")
    bad = [p for p in OUT.rglob("*") if any(str(p.relative_to(OUT)).replace("\\", "/").startswith(n) for n in NEVER)]
    assert not bad, bad
    n = sum(1 for p in OUT.rglob("*") if p.is_file())
    print(f"wrote {OUT} ({n} files)")


if __name__ == "__main__":
    main()
