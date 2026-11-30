"""Write the API's OpenAPI schema to api/openapi.json (the contract the front end's types are generated from).

    .venv/Scripts/python.exe -m api.export_openapi
"""
from __future__ import annotations

import json
import os
from pathlib import Path

OUT = Path(__file__).with_name("openapi.json")


def schema() -> dict:
    os.environ.setdefault("BUNON_API_WARM", "0")
    from api.main import app
    return app.openapi()


def text() -> str:
    return json.dumps(schema(), indent=1, ensure_ascii=False, sort_keys=True) + "\n"


if __name__ == "__main__":
    OUT.write_text(text(), encoding="utf-8")
    print("wrote", OUT)
