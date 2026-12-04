"""The order store: SQLite tables for one order's life, plus an append-only event log (PLAN_V2 §4).

One database per visitor session (`data/runtime/sessions/<visitor>.db`, gitignored), so demo visitors on the
shared host never see each other's orders. `events` is append-only and is the order's timeline; the other
tables hold current state. Track records (later milestone) are computed from events with source='platform'
only; synthetic history is never written here as if it were platform evidence.

Every row carries the STORY CLOCK: `story_day` (0 = the day the order arrived) and the matching calendar
date, so the demo can jump between days. No personal data: roles, never names.
"""
from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Iterator, Literal

from bunon import config as C

SESSIONS_DIR = C.ROOT / "data" / "runtime" / "sessions"
SESSIONS_DIR_ENV = "BUNON_STORE_DIR"  # tests point the per-session stores elsewhere

EXPORTER_ROLES = ("Owner / director", "Merchandiser", "Production manager", "Quality inspector")
FACTORY_ROLES = ("Factory owner", "Floor supervisor")
# D31: the exporter's floor representative posts the daily update from inside the factory. Exporter staff, but it
# only reports: it is not in EXPORTER_ROLES, so it cannot confirm or approve anything.
FLOOR_REP_ROLE = "Floor representative"
ROLES = EXPORTER_ROLES + (FLOOR_REP_ROLE,) + FACTORY_ROLES

EventSource = Literal["platform", "synthetic_history", "simulated_persona"]

SCHEMA = """
CREATE TABLE IF NOT EXISTS orders (
    order_id TEXT PRIMARY KEY, created_utc TEXT NOT NULL, buyer TEXT, product TEXT NOT NULL,
    total_qty INTEGER NOT NULL, own_capacity_qty INTEGER NOT NULL, subcontract_qty INTEGER NOT NULL,
    order_date TEXT NOT NULL, deadline TEXT NOT NULL, tolerance_pct REAL, safety_margin_pct REAL,
    loss_on_failure_bdt REAL, quality_terms TEXT, source_spans TEXT, order_json TEXT NOT NULL,
    status TEXT NOT NULL, story_day INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sourcing_rounds (
    round_id TEXT PRIMARY KEY, order_id TEXT NOT NULL, story_day INTEGER NOT NULL,
    factory_ids TEXT NOT NULL, requested_qty TEXT NOT NULL, requested_date TEXT);
CREATE TABLE IF NOT EXISTS messages (
    msg_id TEXT PRIMARY KEY, order_id TEXT NOT NULL, factory_id TEXT NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('out', 'in')), channel TEXT NOT NULL DEFAULT 'in_app', kind TEXT,
    author_role TEXT, text TEXT NOT NULL, language TEXT, draft_of TEXT, approved_by_role TEXT,
    approved_day INTEGER, sent_day INTEGER, story_day INTEGER NOT NULL, is_simulated INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS offers (
    offer_id TEXT PRIMARY KEY, order_id TEXT NOT NULL, msg_id TEXT, factory_id TEXT NOT NULL,
    decision TEXT, qty INTEGER, price_bdt_per_piece REAL, ship_date TEXT, conditions TEXT, quotes TEXT,
    parse_status TEXT, story_day INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS allocations (
    order_id TEXT NOT NULL, version INTEGER NOT NULL, plan_id TEXT NOT NULL, label TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('proposed', 'approved', 'rejected', 'superseded')),
    lines TEXT NOT NULL, p_meet REAL, cost_total_bdt REAL, decided_by_role TEXT, story_day INTEGER NOT NULL,
    PRIMARY KEY (order_id, version));
CREATE TABLE IF NOT EXISTS progress_updates (
    update_id TEXT PRIMARY KEY, order_id TEXT NOT NULL, factory_id TEXT NOT NULL, story_day INTEGER NOT NULL,
    text TEXT NOT NULL, pieces_done_cum INTEGER, delay_days INTEGER, cause_text TEXT, cause_category TEXT,
    quotes TEXT, parse_status TEXT, is_simulated INTEGER NOT NULL DEFAULT 0,
    workers_present INTEGER, workers_planned INTEGER, reporter TEXT NOT NULL DEFAULT 'factory');
CREATE TABLE IF NOT EXISTS forecasts (
    order_id TEXT NOT NULL, story_day INTEGER NOT NULL, factory_id TEXT NOT NULL,
    expected_good_by_deadline REAL, p10 REAL, p90 REAL, p_meet_order REAL, last_rescue_day INTEGER, projected INTEGER,
    PRIMARY KEY (order_id, story_day, factory_id));
CREATE TABLE IF NOT EXISTS rescue_options (
    option_id TEXT PRIMARY KEY, order_id TEXT NOT NULL, story_day INTEGER NOT NULL, kind TEXT NOT NULL,
    details TEXT, p_meet_after REAL, cost_delta_bdt REAL, chosen INTEGER NOT NULL DEFAULT 0, approved_by_role TEXT);
CREATE TABLE IF NOT EXISTS qc_records (
    qc_id TEXT PRIMARY KEY, order_id TEXT NOT NULL, factory_id TEXT NOT NULL, story_day INTEGER NOT NULL,
    received INTEGER NOT NULL, good INTEGER NOT NULL, rejected INTEGER NOT NULL, lot_rejected INTEGER NOT NULL,
    inspector_role TEXT NOT NULL, CHECK (good + rejected = received));
CREATE TABLE IF NOT EXISTS payments (
    payment_id TEXT PRIMARY KEY, order_id TEXT NOT NULL, factory_id TEXT NOT NULL, amount_bdt REAL NOT NULL,
    due_day INTEGER, paid_day INTEGER);
CREATE TABLE IF NOT EXISTS events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, ts_utc TEXT NOT NULL, order_id TEXT, story_day INTEGER NOT NULL,
    story_date TEXT NOT NULL, kind TEXT NOT NULL, subject TEXT, actor_role TEXT, summary TEXT NOT NULL,
    payload TEXT, source TEXT NOT NULL DEFAULT 'platform');
CREATE TABLE IF NOT EXISTS attributions (
    delay_id TEXT PRIMARY KEY, order_id TEXT NOT NULL, factory_id TEXT NOT NULL, category TEXT,
    reason_quote TEXT, evidence_event_ids TEXT, ai_suggestion TEXT, human_decision TEXT,
    disputed_by_factory INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS fabric_receipts (
    receipt_id TEXT PRIMARY KEY, order_id TEXT NOT NULL, factory_id TEXT NOT NULL, received_date TEXT,
    story_day INTEGER NOT NULL, challan_no TEXT, style TEXT NOT NULL, colour TEXT, rolls INTEGER, kg REAL NOT NULL,
    source TEXT NOT NULL, photo_sha256 TEXT, confirmed_by_role TEXT NOT NULL, date_as_written TEXT);
CREATE TABLE IF NOT EXISTS ratings (
    rating_id TEXT PRIMARY KEY, order_id TEXT NOT NULL, factory_id TEXT NOT NULL,
    side TEXT NOT NULL CHECK (side IN ('exporter', 'factory')), rater_role TEXT, scores TEXT NOT NULL,
    comment TEXT, reply TEXT, reply_role TEXT, story_day INTEGER NOT NULL, is_simulated INTEGER NOT NULL DEFAULT 0,
    placeholder INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS share_settings (
    factory_id TEXT NOT NULL, field TEXT NOT NULL,
    visibility TEXT NOT NULL CHECK (visibility IN ('private', 'exporters_worked_with', 'all_exporters')),
    PRIMARY KEY (factory_id, field));
"""


def session_db_path(visitor: str) -> Path:
    import re
    if not re.fullmatch(r"[0-9a-f]{32}", visitor or ""):
        raise ValueError("visitor id must be a 32-character hex id")
    import os
    return Path(os.environ.get(SESSIONS_DIR_ENV) or SESSIONS_DIR) / f"{visitor}.db"


def cleanup_sessions(max_age_hours: float = 24.0, now: float | None = None) -> int:
    """Delete visitor stores not modified for `max_age_hours` (run at app start on the host, so demo
    sessions do not pile up). Returns how many files were removed; files in use or locked are skipped."""
    import os
    import time
    folder = Path(os.environ.get(SESSIONS_DIR_ENV) or SESSIONS_DIR)
    if not folder.exists():
        return 0
    cutoff = (now if now is not None else time.time()) - max_age_hours * 3600
    removed = 0
    for f in folder.glob("*.db"):
        try:
            if f.stat().st_mtime < cutoff:
                f.unlink()
                removed += 1
        except OSError:  # locked (Windows) or already gone: try again next start
            continue
    return removed


def open_store(workspace: str) -> "Store":
    """A workspace's store (D47): a Postgres schema when DATABASE_URL is set (the host), else a SQLite file."""
    from bunon import db
    if db.using_postgres():
        return Store(schema=db.schema_for(workspace))
    return Store(session_db_path(workspace))


def drop_store(workspace: str) -> None:
    """Delete a workspace's orders and timeline (the demo's reset)."""
    from bunon import db
    if db.using_postgres():
        db.drop_schema(db.schema_for(workspace))
        Store._ready.discard(db.schema_for(workspace))
    else:
        session_db_path(workspace).unlink(missing_ok=True)


class Store:
    """Thin wrapper over one SQLite file, or one Postgres schema (D47, `db.py`). Every write is a short transaction."""

    _ready: set[str] = set()   # Postgres schemas already created and migrated in this process

    def __init__(self, path: Path | None = None, *, schema: str | None = None):
        if (path is None) == (schema is None):
            raise ValueError("give a SQLite path or a Postgres schema")
        self.schema = schema
        self.path = Path(path) if path is not None else None
        if self.path is not None:
            self.path.parent.mkdir(parents=True, exist_ok=True)
        elif schema in Store._ready:
            return
        if schema is not None:   # D48: tables and migrations once per process, under db.ddl_lock
            from bunon import db
            with db.ddl_lock:
                if schema not in Store._ready:
                    db.run_ddl(schema, self._migrate)
                    Store._ready.add(schema)
            return
        with self._con() as con:
            self._migrate(con)

    @staticmethod
    def _migrate(con) -> None:
        """The tables, and columns added since the first stores were made."""
        con.executescript(SCHEMA)
        cols = {r["name"] for r in con.execute("PRAGMA table_info(messages)")}
        if "kind" not in cols:  # stores created before D14's review
            con.execute("ALTER TABLE messages ADD COLUMN kind TEXT")
        if "projected" not in {r["name"] for r in con.execute("PRAGMA table_info(forecasts)")}:
            con.execute("ALTER TABLE forecasts ADD COLUMN projected INTEGER")
        if "date_as_written" not in {r["name"] for r in con.execute("PRAGMA table_info(fabric_receipts)")}:
            con.execute("ALTER TABLE fabric_receipts ADD COLUMN date_as_written TEXT")  # D45

    @contextmanager
    def _con(self) -> Iterator[sqlite3.Connection]:
        if self.schema is not None:
            from bunon import db
            with db.connect(self.schema) as pc:
                yield pc
            return
        con = sqlite3.connect(self.path)
        con.row_factory = sqlite3.Row
        try:
            with con:
                yield con
        finally:
            con.close()

    # --- clock ---------------------------------------------------------------------------------
    @staticmethod
    def story_date(order_date: date, day: int) -> date:
        return order_date + timedelta(days=day)

    # --- events ----------------------------------------------------------------------------------
    def add_event(self, order_id: str | None, story_day: int, story_date: date, kind: str, summary: str,
                  actor_role: str | None = None, subject: str | None = None, payload: dict | None = None,
                  source: EventSource = "platform") -> int:
        if actor_role is not None and actor_role not in ROLES:
            raise ValueError(f"unknown role {actor_role!r}")
        with self._con() as con:
            cur = con.execute(
                "INSERT INTO events (ts_utc, order_id, story_day, story_date, kind, subject, actor_role, summary,"
                " payload, source) VALUES (?,?,?,?,?,?,?,?,?,?)",
                (datetime.now(timezone.utc).isoformat(timespec="seconds"), order_id, story_day,
                 story_date.isoformat(), kind, subject, actor_role, summary,
                 json.dumps(payload or {}, default=str), source))
            return int(cur.lastrowid)

    def events(self, order_id: str) -> list[dict]:
        with self._con() as con:
            rows = con.execute("SELECT * FROM events WHERE order_id = ? ORDER BY story_day, seq", (order_id,))
            return [dict(r) for r in rows]

    # --- orders ----------------------------------------------------------------------------------
    ORDER_COLUMNS = frozenset(("order_id", "created_utc", "buyer", "product", "total_qty", "own_capacity_qty",
                               "subcontract_qty", "order_date", "deadline", "tolerance_pct", "safety_margin_pct",
                               "loss_on_failure_bdt", "quality_terms", "source_spans", "order_json", "status",
                               "story_day"))

    def _check_columns(self, cols) -> None:
        bad = set(cols) - self.ORDER_COLUMNS
        if bad:
            raise ValueError(f"unknown order columns {sorted(bad)}")

    def insert_order(self, row: dict) -> None:
        self._check_columns(row)
        cols = ", ".join(row)
        with self._con() as con:
            con.execute(f"INSERT INTO orders ({cols}) VALUES ({', '.join('?' * len(row))})", tuple(row.values()))

    def order(self, order_id: str) -> dict | None:
        with self._con() as con:
            r = con.execute("SELECT * FROM orders WHERE order_id = ?", (order_id,)).fetchone()
            return dict(r) if r else None

    def order_ids(self) -> list[str]:
        with self._con() as con:
            return [r["order_id"] for r in con.execute("SELECT order_id FROM orders ORDER BY rowid")]

    def latest_order_id(self) -> str | None:
        with self._con() as con:
            r = con.execute("SELECT order_id FROM orders ORDER BY created_utc DESC, rowid DESC LIMIT 1").fetchone()
            return r["order_id"] if r else None

    def set_order(self, order_id: str, **fields) -> None:
        self._check_columns(fields)
        sets = ", ".join(f"{k} = ?" for k in fields)
        with self._con() as con:
            con.execute(f"UPDATE orders SET {sets} WHERE order_id = ?", (*fields.values(), order_id))

    # --- allocations -------------------------------------------------------------------------------
    def add_allocation(self, order_id: str, plan_id: str, label: str, lines: list[dict], p_meet: float | None,
                       cost_total_bdt: float | None, story_day: int) -> int:
        with self._con() as con:
            v = con.execute("SELECT COALESCE(MAX(version), 0) + 1 FROM allocations WHERE order_id = ?",
                            (order_id,)).fetchone()[0]
            con.execute("INSERT INTO allocations VALUES (?,?,?,?,?,?,?,?,?,?)",
                        (order_id, v, plan_id, label, "proposed", json.dumps(lines), p_meet, cost_total_bdt,
                         None, story_day))
            return int(v)

    def allocations(self, order_id: str) -> list[dict]:
        with self._con() as con:
            rows = con.execute("SELECT * FROM allocations WHERE order_id = ? ORDER BY version", (order_id,))
            return [dict(r, lines=json.loads(r["lines"])) for r in rows]

    def find_allocation(self, order_id: str, plan_id: str) -> dict | None:
        rows = [a for a in self.allocations(order_id) if a["plan_id"] == plan_id]
        return rows[-1] if rows else None

    def set_allocation_status(self, order_id: str, version: int, status: str, role: str | None) -> None:
        with self._con() as con:
            if status == "approved":  # an approved plan replaces any earlier approved one
                con.execute("UPDATE allocations SET status = 'superseded' WHERE order_id = ? AND status = "
                            "'approved' AND version != ?", (order_id, version))
            con.execute("UPDATE allocations SET status = ?, decided_by_role = ? WHERE order_id = ? AND version = ?",
                        (status, role, order_id, version))

    # --- generic rows for the loop tables (columns checked against the schema) --------------------------
    LOOP_TABLES = frozenset(("sourcing_rounds", "messages", "offers", "progress_updates", "forecasts",
                             "rescue_options", "qc_records", "payments", "attributions", "ratings",
                             "fabric_receipts"))

    def _columns(self, table: str) -> set[str]:
        if table not in self.LOOP_TABLES:
            raise ValueError(f"unknown table {table!r}")
        with self._con() as con:
            return {r["name"] for r in con.execute(f"PRAGMA table_info({table})")}

    def insert(self, table: str, row: dict) -> None:
        bad = set(row) - self._columns(table)
        if bad:
            raise ValueError(f"unknown {table} columns {sorted(bad)}")
        with self._con() as con:
            con.execute(f"INSERT OR REPLACE INTO {table} ({', '.join(row)}) VALUES ({', '.join('?' * len(row))})",
                        tuple(row.values()))

    def share_visibility(self, factory_id: str, field: str) -> str | None:
        with self._con() as con:
            r = con.execute("SELECT visibility FROM share_settings WHERE factory_id = ? AND field = ?",
                            (factory_id, field)).fetchone()
        return r[0] if r else None

    def set_share_visibility(self, factory_id: str, field: str, visibility: str) -> None:
        with self._con() as con:
            con.execute("INSERT OR REPLACE INTO share_settings (factory_id, field, visibility) VALUES (?, ?, ?)",
                        (factory_id, field, visibility))

    def rows(self, table: str, order_id: str) -> list[dict]:
        self._columns(table)
        with self._con() as con:
            return [dict(r) for r in con.execute(f"SELECT * FROM {table} WHERE order_id = ? ORDER BY rowid",
                                                 (order_id,))]

    def update_messages(self, order_id: str, msg_ids: list[str], **fields) -> None:
        bad = set(fields) - self._columns("messages")
        if bad:
            raise ValueError(f"unknown messages columns {sorted(bad)}")
        sets = ", ".join(f"{k} = ?" for k in fields)
        with self._con() as con:
            con.executemany(f"UPDATE messages SET {sets} WHERE order_id = ? AND msg_id = ?",
                            [(*fields.values(), order_id, m) for m in msg_ids])

    # --- messages (used from the sourcing milestone on) -----------------------------------------------
    def messages(self, order_id: str | None = None, factory_id: str | None = None) -> list[dict]:
        q, args = "SELECT * FROM messages WHERE 1=1", []
        if order_id:
            q, args = q + " AND order_id = ?", [*args, order_id]
        if factory_id:
            q, args = q + " AND factory_id = ?", [*args, factory_id]
        with self._con() as con:
            return [dict(r) for r in con.execute(q + " ORDER BY story_day, rowid", args)]
