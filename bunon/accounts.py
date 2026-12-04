"""Accounts, sign-in sessions, workspaces and the demo subscription (SPEC.md D47).

- **Workspaces** hold orders: one per exporter organisation (an account) and one per one-click demo visitor. Each is its
  own store (`store.open_store`: a Postgres schema on the host, a SQLite file locally).
- **Accounts** sign up with email and password, as one of three kinds:
  - `exporter`: opens a new organisation workspace and may act in the exporter roles;
  - `floor_rep`: joins an exporter's workspace with its join code and may act only as the floor representative;
  - `factory_owner`: names its factory (a pseudonymous id, unverified, labelled so) and sees only the requests that
    exporters' workspaces sent to that factory (`factory_links`), as the factory owner.
- **Passwords** are hashed with scrypt from Python's standard library (`hashlib.scrypt`, random salt, constant-time
  check). **Sign-in sessions** are random tokens in an HttpOnly, SameSite=Lax cookie (Secure on HTTPS); only the
  token's SHA-256 is stored, and it expires after `SESSION_DAYS`.
- **Demo accounts** (`DEMO_ACCOUNTS`) are created at start-up with published passwords; "reset demo" empties their
  workspace. No personal data beyond the email an account signs up with.
- **Subscription (demo only):** `PLANS` are proposed prices; "start free trial" records the plan and an end date on
  the workspace. No payment is taken and no card details are ever asked for.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import threading
import time
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path

from bunon import config as C
from bunon import db

CORE_DB = C.ROOT / "data" / "runtime" / "core.db"
CORE_DB_ENV = "BUNON_CORE_DB"            # tests point the local core store elsewhere
COOKIE = "bunon_auth"
SESSION_DAYS = 14
KINDS = ("exporter", "factory_owner", "floor_rep")
SCRYPT = {"n": 2 ** 14, "r": 8, "p": 1, "dklen": 32}
MIN_PASSWORD, MAX_PASSWORD = 10, 200
TRIAL_DAYS = 14

# PLACEHOLDER (proposed prices, for the pitch only; RESEARCH_ASKS): exporters pay, factories are free.
PLANS = (
    {"plan_id": "starter", "name": "Starter", "price_bdt_month": 4_900, "for": "a small exporter",
     "features": ["1 active programme at a time", "AI reading of emails, replies and delivery orders",
                  "Daily follow-up, warning and rescue options", "Up to 3 team members"]},
    {"plan_id": "growth", "name": "Growth", "price_bdt_month": 14_900, "for": "a growing exporter",
     "features": ["Up to 10 active programmes", "Everything in Starter", "Floor representatives and QC records",
                  "Factory track records across your orders", "Up to 15 team members"]},
    {"plan_id": "group", "name": "Group", "price_bdt_month": 39_900, "for": "a group with several units",
     "features": ["Unlimited programmes", "Everything in Growth", "Several exporter units in one account",
                  "Priority help with set-up"]},
)

# Published demo logins (listed in DEPLOY.md and the submission form). Reset restores their workspace.
DEMO_PASSWORD = "bunon-demo-2026"
DEMO_ORG = "d" * 32
DEMO_ACCOUNTS = (
    {"email": "exporter@demo.bunon.app", "kind": "exporter", "factory_id": None},
    {"email": "floor@demo.bunon.app", "kind": "floor_rep", "factory_id": None},
    {"email": "factory@demo.bunon.app", "kind": "factory_owner", "factory_id": "F1558"},
)

SCHEMA = """
CREATE TABLE IF NOT EXISTS workspaces (
    workspace_id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('visitor', 'org')), name TEXT,
    is_demo INTEGER NOT NULL DEFAULT 0, join_code TEXT, plan_id TEXT, trial_started TEXT, trial_until TEXT,
    created_utc TEXT NOT NULL, last_seen_utc TEXT);
CREATE TABLE IF NOT EXISTS users (
    user_id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, pw_hash TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('exporter', 'factory_owner', 'floor_rep')), workspace_id TEXT,
    factory_id TEXT, is_demo INTEGER NOT NULL DEFAULT 0, created_utc TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS auth_sessions (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_utc TEXT NOT NULL, expires_utc TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS factory_links (
    workspace_id TEXT NOT NULL, order_id TEXT NOT NULL, factory_id TEXT NOT NULL, story_day INTEGER,
    PRIMARY KEY (workspace_id, order_id, factory_id));
"""

_ready: set[str] = set()


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(t: datetime) -> str:
    return t.isoformat(timespec="seconds")


@contextmanager
def _con():
    if db.using_postgres():
        schema = db.core_schema()
        if schema not in _ready:   # D48: once per process, under db.ddl_lock
            with db.ddl_lock:
                if schema not in _ready:
                    db.run_ddl(schema, lambda c: c.executescript(SCHEMA))
                    _ready.add(schema)
        with db.connect(schema) as con:
            yield con
        return
    path = Path(os.environ.get(CORE_DB_ENV) or CORE_DB)
    path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(path)
    con.row_factory = sqlite3.Row
    try:
        with con:
            if str(path) not in _ready:
                con.executescript(SCHEMA)
                _ready.add(str(path))
            yield con
    finally:
        con.close()


def _one(sql: str, args=()) -> dict | None:
    with _con() as con:
        r = con.execute(sql, args).fetchone()
    return dict(r) if r else None


def _all(sql: str, args=()) -> list[dict]:
    with _con() as con:
        return [dict(r) for r in con.execute(sql, args)]


def _run(sql: str, args=()) -> None:
    with _con() as con:
        con.execute(sql, args)


# --- passwords -------------------------------------------------------------------------------------------------------

def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    h = hashlib.scrypt(password.encode("utf-8"), salt=salt, **SCRYPT)
    return "scrypt${n}${r}${p}$".format(**SCRYPT) + base64.b64encode(salt).decode() + "$" + base64.b64encode(h).decode()


def check_password(password: str, stored: str) -> bool:
    try:
        algo, n, r, p, salt, h = stored.split("$")
        if algo != "scrypt":
            return False
        got = hashlib.scrypt(password.encode("utf-8"), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p),
                             dklen=len(base64.b64decode(h)))
        return hmac.compare_digest(got, base64.b64decode(h))
    except (ValueError, TypeError):
        return False


# --- workspaces ------------------------------------------------------------------------------------------------------

def new_id() -> str:
    return secrets.token_hex(16)


def ensure_workspace(workspace_id: str, kind: str, name: str | None = None, is_demo: bool = False) -> dict:
    w = workspace(workspace_id)
    if w is None:
        _run("INSERT INTO workspaces (workspace_id, kind, name, is_demo, join_code, created_utc, last_seen_utc) "
             "VALUES (?,?,?,?,?,?,?)", (workspace_id, kind, name, int(is_demo),
                                        secrets.token_hex(4).upper() if kind == "org" else None, _iso(_now()),
                                        _iso(_now())))
        w = workspace(workspace_id)
    return w


def workspace(workspace_id: str) -> dict | None:
    return _one("SELECT * FROM workspaces WHERE workspace_id = ?", (workspace_id,))


def touch(workspace_id: str) -> None:
    _run("UPDATE workspaces SET last_seen_utc = ? WHERE workspace_id = ?", (_iso(_now()), workspace_id))


# --- accounts --------------------------------------------------------------------------------------------------------

@dataclass(frozen=True)
class User:
    user_id: str
    email: str
    kind: str
    workspace_id: str | None
    factory_id: str | None
    is_demo: bool

    @property
    def roles(self) -> tuple[str, ...]:
        from bunon.store import EXPORTER_ROLES, FLOOR_REP_ROLE
        return {"exporter": EXPORTER_ROLES, "floor_rep": (FLOOR_REP_ROLE,), "factory_owner": ("Factory owner",)}[self.kind]


def _user(r: dict | None) -> User | None:
    if r is None:
        return None
    return User(r["user_id"], r["email"], r["kind"], r["workspace_id"], r["factory_id"], bool(r["is_demo"]))


EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[A-Za-z]{2,}$")
FACTORY = re.compile(r"^F\d{4}$")


class AccountError(ValueError):
    pass


def sign_up(email: str, password: str, kind: str, *, join_code: str | None = None, factory_id: str | None = None,
            org_name: str | None = None, is_demo: bool = False, known_factory=None) -> User:
    """Create an account. `known_factory(fid) -> bool` checks a factory id against the public list."""
    email = email.strip().lower()
    if not EMAIL.match(email):
        raise AccountError("enter a valid email address")
    if not MIN_PASSWORD <= len(password) <= MAX_PASSWORD:
        raise AccountError(f"the password needs {MIN_PASSWORD} to {MAX_PASSWORD} characters")
    if kind not in KINDS:
        raise AccountError("choose exporter, factory owner or floor representative")
    if _one("SELECT 1 AS x FROM users WHERE email = ?", (email,)):
        raise AccountError("an account with this email already exists; log in instead")
    ws, fid = None, None
    if kind == "exporter":
        ws = DEMO_ORG if is_demo else new_id()
        ensure_workspace(ws, "org", org_name or email.split("@")[1], is_demo)
    elif kind == "floor_rep":
        w = _one("SELECT * FROM workspaces WHERE kind = 'org' AND join_code = ?", ((join_code or "").strip().upper(),))
        if w is None:
            raise AccountError("that join code does not match an exporter; ask your exporter for it")
        ws = w["workspace_id"]
    else:
        fid = (factory_id or "").strip().upper()
        if not FACTORY.match(fid) or (known_factory is not None and not known_factory(fid)):
            raise AccountError("enter your factory's Bunon id (F followed by four digits) from the factory list")
    uid = new_id()
    _run("INSERT INTO users (user_id, email, pw_hash, kind, workspace_id, factory_id, is_demo, created_utc) "
         "VALUES (?,?,?,?,?,?,?,?)", (uid, email, hash_password(password), kind, ws, fid, int(is_demo), _iso(_now())))
    return _user(_one("SELECT * FROM users WHERE user_id = ?", (uid,)))


_fails: dict[str, list[float]] = {}
_fail_lock = threading.Lock()
MAX_FAILS, FAIL_WINDOW_S = 8, 15 * 60


def log_in(email: str, password: str) -> tuple[User, str]:
    """Returns the user and a new session token (set as the cookie). Too many failures lock the email for a while."""
    email = email.strip().lower()
    with _fail_lock:
        recent = [t for t in _fails.get(email, []) if time.time() - t < FAIL_WINDOW_S]
        _fails[email] = recent
        if len(recent) >= MAX_FAILS:
            raise AccountError("too many attempts; try again in a few minutes")
    r = _one("SELECT * FROM users WHERE email = ?", (email,))
    if r is None or not check_password(password, r["pw_hash"]):
        if r is None:
            check_password(password, hash_password("timing-equaliser"))
        with _fail_lock:
            _fails.setdefault(email, []).append(time.time())
        raise AccountError("wrong email or password")
    token = secrets.token_urlsafe(32)
    _run("INSERT INTO auth_sessions (token_hash, user_id, created_utc, expires_utc) VALUES (?,?,?,?)",
         (_token_hash(token), r["user_id"], _iso(_now()), _iso(_now() + timedelta(days=SESSION_DAYS))))
    return _user(r), token


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def user_for_token(token: str | None) -> User | None:
    if not token or len(token) > 100:
        return None
    s = _one("SELECT * FROM auth_sessions WHERE token_hash = ?", (_token_hash(token),))
    if s is None or s["expires_utc"] < _iso(_now()):
        return None
    return _user(_one("SELECT * FROM users WHERE user_id = ?", (s["user_id"],)))


def log_out(token: str | None) -> None:
    if token:
        _run("DELETE FROM auth_sessions WHERE token_hash = ?", (_token_hash(token),))


# --- factories: the requests exporters sent them ---------------------------------------------------------------------

def link_factories(workspace_id: str, order_id: str, factory_ids, story_day: int | None = None) -> None:
    """Record that an organisation's order asked these factories (after a person approved the requests)."""
    w = workspace(workspace_id)
    if w is None or w["kind"] != "org":
        return   # one-click demo visitors' orders are not shown to factory accounts
    for f in factory_ids:
        _run("INSERT OR REPLACE INTO factory_links (workspace_id, order_id, factory_id, story_day) VALUES (?,?,?,?)",
             (workspace_id, order_id, f, story_day))


def factory_requests(factory_id: str) -> list[dict]:
    return _all("SELECT l.workspace_id, l.order_id, l.factory_id, w.name FROM factory_links l JOIN workspaces w "
                "ON w.workspace_id = l.workspace_id WHERE l.factory_id = ? ORDER BY l.order_id", (factory_id,))


def factory_may_see(factory_id: str, workspace_id: str) -> bool:
    return bool(_one("SELECT 1 AS x FROM factory_links WHERE factory_id = ? AND workspace_id = ?",
                     (factory_id, workspace_id)))


# --- demo accounts and reset -----------------------------------------------------------------------------------------

def ensure_demo_accounts() -> None:
    ensure_workspace(DEMO_ORG, "org", "Demo exporter (fictional)", is_demo=True)
    for a in DEMO_ACCOUNTS:
        if _one("SELECT 1 AS x FROM users WHERE email = ?", (a["email"],)) is None:
            if a["kind"] == "floor_rep":
                code = workspace(DEMO_ORG)["join_code"]
                sign_up(a["email"], DEMO_PASSWORD, a["kind"], join_code=code, is_demo=True)
            else:
                sign_up(a["email"], DEMO_PASSWORD, a["kind"], factory_id=a["factory_id"], is_demo=True)


def reset_workspace(workspace_id: str) -> None:
    """The demo's reset: the workspace's orders, timeline and trial are emptied (demo workspaces only)."""
    from bunon import store
    w = workspace(workspace_id)
    if w is None or not (w["is_demo"] or w["kind"] == "visitor"):
        raise AccountError("only a demo workspace can be reset")
    store.drop_store(workspace_id)
    _run("DELETE FROM factory_links WHERE workspace_id = ?", (workspace_id,))
    _run("UPDATE workspaces SET plan_id = NULL, trial_started = NULL, trial_until = NULL WHERE workspace_id = ?",
         (workspace_id,))


# --- subscription (demo only: no payment) ----------------------------------------------------------------------------

def start_trial(workspace_id: str, plan_id: str) -> dict:
    if plan_id not in {p["plan_id"] for p in PLANS}:
        raise AccountError("unknown plan")
    if workspace(workspace_id) is None:
        raise AccountError("unknown workspace")
    start = _now()
    _run("UPDATE workspaces SET plan_id = ?, trial_started = ?, trial_until = ? WHERE workspace_id = ?",
         (plan_id, _iso(start), _iso(start + timedelta(days=TRIAL_DAYS)), workspace_id))
    return workspace(workspace_id)


def cleanup_visitors(days: int = 7) -> int:
    """Drop one-click demo visitors' workspaces idle for `days` (run at start-up). Accounts are never removed here."""
    from bunon import store
    cutoff = _iso(_now() - timedelta(days=days))
    gone = 0
    for w in _all("SELECT workspace_id FROM workspaces WHERE kind = 'visitor' AND COALESCE(last_seen_utc, created_utc) < ?",
                  (cutoff,)):
        try:
            store.drop_store(w["workspace_id"])
        except Exception:
            continue
        _run("DELETE FROM workspaces WHERE workspace_id = ?", (w["workspace_id"],))
        gone += 1
    return gone
