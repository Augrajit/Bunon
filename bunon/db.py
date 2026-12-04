"""Where the order stores live (SPEC.md D47): SQLite files on the local disk, or Postgres when `DATABASE_URL` is set.

Render's free disk is wiped when the service sleeps or redeploys, so on the host every workspace (a demo visitor or an
account's organisation) is a Postgres schema instead of a SQLite file: `w_<id>` with the same tables, plus the shared
`core` schema (accounts, sign-in sessions, workspaces, the decision log). Local runs and the tests keep SQLite.

The SQL in `store.py` is written for SQLite; `PgConnection` translates the few SQLite-only forms it uses (`?`
placeholders, `INSERT OR REPLACE`, `PRAGMA table_info`, `rowid`, `AUTOINCREMENT`, `REAL`), so both backends run the
same code. Connections come from a small pool; each transaction sets its own `search_path` with `SET LOCAL`, which
also works behind Neon's transaction-mode pooler. Prepared statements are off for the same reason.

Tests: `BUNON_TEST_DATABASE_URL` (Neon's `test` branch) is used only by the tests, only for schemas named
`bunon_test_*`, and never when it points at the same host as `DATABASE_URL` (`test_url()`).
"""
from __future__ import annotations

import os
import re
import threading
from contextlib import contextmanager
from typing import Iterator
from urllib.parse import urlparse

URL_ENV = "DATABASE_URL"
STORAGE_ENV = "BUNON_STORAGE"   # "local": SQLite whatever DATABASE_URL says (run_local.bat sets it; the laptop demo)
TEST_URL_ENV = "BUNON_TEST_DATABASE_URL"
PREFIX_ENV = "BUNON_SCHEMA_PREFIX"   # tests: "bunon_test_"; the host: "" (schemas "core" and "w_<id>")


def database_url() -> str | None:
    """The Postgres URL to use, or None for local SQLite. BUNON_STORAGE=local wins over any DATABASE_URL (from the
    environment or .env), so a laptop run never reaches the hosted database."""
    from bunon.llm import _load_dotenv
    _load_dotenv()
    if os.environ.get(STORAGE_ENV, "").strip().lower() == "local":
        return None
    return os.environ.get(URL_ENV) or None


def using_postgres() -> bool:
    return database_url() is not None


def prefix() -> str:
    p = os.environ.get(PREFIX_ENV, "")
    if p and not re.fullmatch(r"[a-z_][a-z0-9_]{0,30}", p):
        raise ValueError(f"bad {PREFIX_ENV}")
    return p


def schema_for(workspace: str) -> str:
    if not re.fullmatch(r"[0-9a-z_]{1,40}", workspace):
        raise ValueError("bad workspace id")
    return f"{prefix()}w_{workspace}"


def core_schema() -> str:
    return f"{prefix()}core"


def _host(url: str) -> str:
    return (urlparse(url).hostname or "").lower()


def test_url() -> str | None:
    """The test branch's URL, or None. Refuses one that points at the main database (same host as DATABASE_URL)."""
    from bunon.llm import _load_dotenv
    _load_dotenv()
    url = os.environ.get(TEST_URL_ENV)
    if not url:
        return None
    main = os.environ.get(URL_ENV)
    main_host = os.environ.get("BUNON_MAIN_DB_HOST", "")   # set by tests/conftest.py before it blanks DATABASE_URL
    if (main and (url == main or _host(url) == _host(main))) or (main_host and _host(url) == main_host):
        raise RuntimeError(f"{TEST_URL_ENV} points at the same database host as {URL_ENV}: refusing to run tests on it")
    return url


# --- translation -----------------------------------------------------------------------------------------------------

def translate_ddl(script: str) -> list[str]:
    """SQLite CREATE TABLE statements -> Postgres. Every table gets `_row BIGSERIAL` (SQLite's rowid order)."""
    out = []
    for stmt in (s.strip() for s in script.split(";")):
        if not stmt:
            continue
        s = stmt.replace("INTEGER PRIMARY KEY AUTOINCREMENT", "BIGSERIAL PRIMARY KEY")
        s = re.sub(r"\bREAL\b", "DOUBLE PRECISION", s)
        if s.upper().startswith("CREATE TABLE"):
            s = s[: s.rindex(")")] + ", _row BIGSERIAL)"
        out.append(s)
    return out


class Row(dict):
    """A dict row that also answers r[0] (the SQLite code reads both)."""

    def __getitem__(self, k):
        if isinstance(k, int):
            return list(self.values())[k]
        return super().__getitem__(k)


class Cursor:
    def __init__(self, rows: list[Row], lastrowid: int | None = None):
        self._rows, self.lastrowid = rows, lastrowid

    def fetchone(self):
        return self._rows[0] if self._rows else None

    def fetchall(self):
        return list(self._rows)

    def __iter__(self):
        return iter(self._rows)


_INSERT_OR_REPLACE = re.compile(r"^\s*INSERT OR REPLACE INTO (\w+) \(([^)]*)\) VALUES", re.I)
_PRAGMA = re.compile(r"^\s*PRAGMA table_info\((\w+)\)\s*$", re.I)


class PgConnection:
    """The SQLite-style calls store.py makes, on one psycopg connection inside one transaction."""

    def __init__(self, con, schema: str):
        self.con, self.schema = con, schema

    def _rows(self, cur) -> list[Row]:
        if cur.description is None:
            return []
        names = [d.name for d in cur.description]
        return [Row(zip(names, r)) for r in cur.fetchall()]

    def _pkeys(self, table: str) -> list[str]:
        key = (self.schema, table)
        if key not in _PK:
            cur = self.con.execute(
                "SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = "
                "ANY(i.indkey) WHERE i.indrelid = %s::regclass AND i.indisprimary", (f"{self.schema}.{table}",))
            _PK[key] = [r[0] for r in cur.fetchall()]
        return _PK[key]

    def _columns(self, table: str) -> list[str]:
        key = (self.schema, table)
        if key not in _COLS:
            cur = self.con.execute("SELECT column_name FROM information_schema.columns WHERE table_schema = %s AND "
                                   "table_name = %s ORDER BY ordinal_position", (self.schema, table))
            _COLS[key] = [r[0] for r in cur.fetchall()]
        return _COLS[key]

    def execute(self, sql: str, args=()) -> Cursor:
        m = _PRAGMA.match(sql)
        if m:
            cur = self.con.execute("SELECT column_name AS name FROM information_schema.columns WHERE table_schema = %s "
                                   "AND table_name = %s ORDER BY ordinal_position", (self.schema, m.group(1)))
            return Cursor(self._rows(cur))
        m = _INSERT_OR_REPLACE.match(sql)
        if m:   # SQLite's REPLACE: the row ends up with the given values, every other column at its default and a new
            #     rowid (it moves to the end). One atomic upsert, so two requests writing the same row at once cannot
            #     both insert (a delete then an insert could: D48, found on the live site).
            table, cols = m.group(1), [c.strip() for c in m.group(2).split(",")]
            pk = self._pkeys(table)
            sets = [f"{c} = EXCLUDED.{c}" for c in cols if c not in pk]
            sets += [f"{c} = DEFAULT" for c in self._columns(table) if c not in cols and c not in pk]
            self.con.execute(f"INSERT INTO {table} ({', '.join(cols)}) VALUES ({', '.join(['%s'] * len(cols))}) "
                             f"ON CONFLICT ({', '.join(pk)}) DO UPDATE SET {', '.join(sets)}", tuple(args))
            return Cursor([])
        sql = re.sub(r"\browid\b", "_row", sql).replace("?", "%s")
        returning = sql.lstrip().upper().startswith("INSERT INTO EVENTS")
        cur = self.con.execute(sql + (" RETURNING seq" if returning else ""), tuple(args))
        if returning:
            return Cursor([], cur.fetchone()[0])
        return Cursor(self._rows(cur))

    def executemany(self, sql: str, seq) -> None:
        for args in seq:
            self.execute(sql, args)

    def executescript(self, script: str) -> None:
        for s in translate_ddl(script):
            self.con.execute(s)


_pools: dict[str, object] = {}
_lock = threading.Lock()
_made: set[tuple[str, str]] = set()   # (url, schema) created in this process: one round trip less per transaction
_PK: dict[tuple[str, str], list[str]] = {}
_COLS: dict[tuple[str, str], list[str]] = {}
ddl_lock = threading.RLock()          # one thread at a time creates or migrates a schema in this process
_DUPLICATE = ("UniqueViolation", "DuplicateSchema", "DuplicateTable", "DuplicateObject", "DuplicateColumn")


def _pool(url: str):
    with _lock:
        if url not in _pools:
            from psycopg_pool import ConnectionPool
            _pools[url] = ConnectionPool(url, min_size=1, max_size=int(os.environ.get("BUNON_DB_POOL", "5")),
                                         kwargs={"prepare_threshold": None, "autocommit": False}, open=True,
                                         timeout=30)
        return _pools[url]


def run_ddl(schema: str, fn=None, url: str | None = None) -> None:
    """Create a schema and run `fn(PgConnection)` (its tables and migrations) in a transaction of its own, under a
    lock. Concurrent first requests (D48) would otherwise race: Postgres can raise a duplicate-key error for
    CREATE ... IF NOT EXISTS run at the same moment. Another process doing the same is retried."""
    import psycopg
    url = url or database_url()
    with ddl_lock:
        for attempt in range(3):
            try:
                with _pool(url).connection() as con:
                    with con.transaction():
                        con.execute(f'CREATE SCHEMA IF NOT EXISTS "{schema}"')
                        con.execute(f'SET LOCAL search_path TO "{schema}"')
                        if fn is not None:
                            fn(PgConnection(con, schema))
                _made.add((url, schema))
                return
            except psycopg.Error as e:
                if type(e).__name__ in _DUPLICATE and attempt < 2:
                    continue
                raise


@contextmanager
def connect(schema: str, url: str | None = None) -> Iterator[PgConnection]:
    """One transaction on `schema` (created first if missing). Commits on success, rolls back on error."""
    url = url or database_url()
    if not url:
        raise RuntimeError("no DATABASE_URL")
    if (url, schema) not in _made:
        run_ddl(schema, None, url)
    with _pool(url).connection() as con:
        with con.transaction():
            con.execute(f'SET LOCAL search_path TO "{schema}"')
            yield PgConnection(con, schema)


def drop_schema(schema: str, url: str | None = None) -> None:
    url = url or database_url()
    with _pool(url).connection() as con:
        with con.transaction():
            con.execute(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE')
    _made.discard((url, schema))
    for cache in (_PK, _COLS):
        for k in [k for k in cache if k[0] == schema]:
            cache.pop(k)


def close_pools() -> None:
    with _lock:
        for p in _pools.values():
            p.close()
        _pools.clear()
