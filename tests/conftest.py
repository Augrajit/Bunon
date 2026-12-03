"""Test-wide guards (SPEC.md D47): no test ever reaches the main database or the real local account store.

- `DATABASE_URL` (the main Neon branch, on Render) is removed for the whole run, and `.env` cannot bring it back:
  `llm._load_dotenv` only sets variables that are missing, so it is set here to an empty value first.
- The local accounts store goes to a temporary file.
- Postgres is tested only in tests/test_postgres.py, with `BUNON_TEST_DATABASE_URL` (Neon's `test` branch), which
  `db.test_url()` refuses when it points at the same host as `DATABASE_URL`.
"""
from __future__ import annotations

import os
import tempfile

from bunon import db
from bunon.llm import _load_dotenv

_load_dotenv()
_MAIN = os.environ.get(db.URL_ENV, "")
os.environ["BUNON_MAIN_DB_HOST"] = db._host(_MAIN) if _MAIN else ""   # db.test_url() compares with it too
if _MAIN:
    test = os.environ.get(db.TEST_URL_ENV, "")
    if test and db._host(test) == db._host(_MAIN):
        raise RuntimeError(f"{db.TEST_URL_ENV} points at the main database host: refusing to run any test")
os.environ[db.URL_ENV] = ""   # never the main database in tests
os.environ.setdefault("BUNON_CORE_DB", os.path.join(tempfile.mkdtemp(prefix="bunon-core-"), "core.db"))
