"""Bunon API: FastAPI over bunon/service.py (FRONTEND_PLAN.md, SPEC.md D36).

    .venv/Scripts/python.exe -m uvicorn api.main:app --port 8000      # local; docs at /docs

Rules kept from the Streamlit app:
- every number comes from the engine or is counted from the visitor's store; the front end only formats it;
- AI text carries its source (cache / live / template) and passed the quote or placeholder checks in agent.py;
- roles are checked in service.py (only exporter roles approve, only factory roles answer, only the floor
  representative posts a floor count, only the quality inspector records QC); nothing is sent without a person;
- one SQLite store per visitor (X-Bunon-Session: a random 32-hex id), the same LLM caps per visitor and per day.

Environment: BUNON_LLM_MODE (offline default), BUNON_STORE_DIR, BUNON_API_ORIGINS (comma-separated CORS origins),
BUNON_API_WARM=0 to skip the boot precompute (tests).
"""
from __future__ import annotations

import os
import secrets
import threading
import time
from contextlib import asynccontextmanager
from datetime import date

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from api import models as M
from bunon import attribution as at
from bunon import calibrate as cal
from bunon import config as C
from bunon import flow as fl
from bunon import llm
from bunon import loop as lp
from bunon import optimizer as op
from bunon import outlook as ol
from bunon import profiles as fprof
from bunon import programme as pg
from bunon import service as sv
from bunon.llm import LLMClient
from bunon import accounts as ac
from bunon import db
from bunon.store import EXPORTER_ROLES, FACTORY_ROLES, FLOOR_REP_ROLE, ROLES, open_store, session_db_path

ENGINE = fl.Engine()
NOTICE = ("Prototype. Factories are real but pseudonymous (Open Supply Hub, IDs only); capacity, price and delivery "
          "history are synthetic (seed 42); factory messages are simulated, written by the developer.")
STREAMLIT_BACKUP = "https://buunon.streamlit.app/"
WHATIF_EXAMPLES = (
    "If the Ashulia stoppage turns severe, what happens to our plan, and what should we do?",
    "Should we stop using F2184 and keep any district under 50%? Compare that with the current plan.",
    "If a nationwide hartal lasts 2 days, can any plan still reach our target?",
)


def boot() -> None:
    """At start: load the engine snapshot built into the image (BUNON_ENGINE_SNAPSHOT, SPEC D40) if it matches this
    code; otherwise precompute the demo plans in the background. /health says when the demo is ready."""
    try:   # D47: the published demo logins (idempotent); the store is Postgres on the host, SQLite locally
        ac.ensure_demo_accounts()
        ac.cleanup_visitors()
        print(f"bunon: accounts ready ({'postgres' if db.using_postgres() else 'local sqlite'})", flush=True)
    except Exception as e:  # the demo buttons still work without accounts
        print(f"bunon: accounts not ready: {type(e).__name__}: {e}", flush=True)
    snap = os.environ.get("BUNON_ENGINE_SNAPSHOT")
    if snap:
        ok = ENGINE.load(snap)
        print(f"bunon: engine snapshot {ENGINE.snapshot_status}", flush=True)  # in the host's log
        if ok:
            return
    if os.environ.get("BUNON_API_WARM", "1") != "0":
        threading.Thread(target=ENGINE.warm, daemon=True).start()


@asynccontextmanager
async def lifespan(_: FastAPI):
    boot()
    yield


app = FastAPI(title="Bunon API", version="0.1.0", lifespan=lifespan,
              responses={202: {"model": M.Computing, "description": "Still computing: ask again (D41)"}},
              description="Order flow for the Bunon front end. Numbers from the engine; AI text labelled by source.")
_origins = [o.strip() for o in os.environ.get("BUNON_API_ORIGINS", "http://localhost:5173").split(",") if o.strip()]
app.add_middleware(CORSMiddleware, allow_origins=_origins, allow_methods=["GET", "POST"], allow_credentials=True,
                   allow_headers=["X-Bunon-Session", "X-Bunon-Role", "X-Bunon-Workspace", "Content-Type"])


@app.exception_handler(PermissionError)
async def _forbidden(_: Request, e: PermissionError):
    return JSONResponse(status_code=403, content={"detail": str(e)})


@app.exception_handler(fl.Computing)
async def _computing(_: Request, e: fl.Computing):
    return JSONResponse(status_code=202, content=M.Computing(what=e.what, stage=e.stage, fraction=round(e.fraction, 3),
                                                             elapsed_s=round(e.elapsed_s, 1)).model_dump())


@app.exception_handler(ValueError)
async def _conflict(_: Request, e: ValueError):
    return JSONResponse(status_code=409, content={"detail": str(e)})


# --- session and role ----------------------------------------------------------------------------------------------

class Ctx:
    """`session` is the workspace whose orders this request reads: a one-click demo visitor's, an account's
    organisation, or (for a factory-owner account) the exporter workspace whose request it is answering."""

    def __init__(self, session: str, role: str | None, user: ac.User | None = None):
        self.session, self.role, self.user = session, role, user
        self.book = sv.OrderBook(open_store(session))

    @property
    def demo(self) -> bool:
        """A one-click visitor's workspace or a published demo account's: everything the demo shows."""
        return self.user is None or _demo_workspace(self.session)

    def client(self) -> LLMClient:
        """The AI client for an order's steps. D52: a demo workspace replays cached answers only, so no click on the
        demo path waits for (or pays for) a live call; without a cached answer the code's template is used, labelled."""
        return llm.offline_copy(self.live_client()) if self.demo else self.live_client()

    def live_client(self) -> LLMClient:
        """May call the AI live (BUNON_LLM_MODE=live): only for text a visitor brings, like their own buyer's email."""
        llm.set_visitor(self.session)  # per-visitor live-call cap (same thread as the call)
        return LLMClient()

    def email_client(self, text: str) -> LLMClient:
        demo_email = C.DEMO_EMAIL_PATH.read_text(encoding="utf-8")
        return self.client() if text.split() == demo_email.split() else self.live_client()

    def need_role(self) -> str:
        if self.role is None:
            raise HTTPException(400, "send the X-Bunon-Role header")
        return self.role


_seen: dict[str, float] = {}
_demo_ws: dict[str, bool] = {}   # a workspace never changes between demo and real


def _demo_workspace(ws: str) -> bool:
    if ws not in _demo_ws:
        w = ac.workspace(ws)
        _demo_ws[ws] = w is None or bool(w["is_demo"]) or w["kind"] == "visitor"
    return _demo_ws[ws]


def _touch(ws: str) -> None:
    """Note a workspace's last use (at most every 10 minutes), so idle demo visitors can be cleared later."""
    if time.time() - _seen.get(ws, 0) > 600:
        _seen[ws] = time.time()
        try:
            ac.touch(ws)
        except Exception:
            pass


def _path(request: Request) -> str:
    p = request.url.path
    root = request.scope.get("root_path", "")
    return p[len(root):] if root and p.startswith(root) else p


def _factory_owner_may(path: str, fid: str) -> bool:
    """A factory-owner account sees only its own factory's side of an exporter's order (never the plan, others'
    requests or the exporter's numbers)."""
    import re
    return bool(re.fullmatch(rf"/factory/{fid}/[a-z-]+|/orders|/orders/[^/]+|/orders/[^/]+/ratings(/reply)?", path))


def account(request: Request) -> ac.User | None:
    try:
        return ac.user_for_token(request.cookies.get(ac.COOKIE))
    except Exception:  # the accounts store is down: treat as signed out
        return None


def ctx(request: Request,
        x_bunon_session: str | None = Header(None, description="One-click demo: 32-hex visitor id from POST /session"),
        x_bunon_role: str | None = Header(None, description="Role to act in (GET /me lists an account's roles)"),
        x_bunon_workspace: str | None = Header(None, description="Factory-owner accounts: the exporter workspace "
                                                                 "whose request is open (GET /me/factory-requests)")) -> Ctx:
    if x_bunon_role is not None and x_bunon_role not in ROLES:
        raise HTTPException(400, f"unknown role {x_bunon_role!r}")
    user = account(request)
    if user is not None:   # D47: an account (cookie); its roles and workspace come from the account
        if x_bunon_role is not None and x_bunon_role not in user.roles:
            raise HTTPException(403, f"this account acts only as: {', '.join(user.roles)}")
        if user.kind == "factory_owner":
            if not _factory_owner_may(_path(request), user.factory_id):
                raise HTTPException(403, "a factory account sees only its own requests and record")
            ws = x_bunon_workspace or ""
            if not ac.factory_may_see(user.factory_id, ws):
                raise HTTPException(404, "no request to your factory from that exporter (GET /me/factory-requests)")
        else:
            ws = user.workspace_id
        _touch(ws)
        return Ctx(ws, x_bunon_role, user)
    try:
        session_db_path(x_bunon_session or "")
    except ValueError:
        raise HTTPException(401, "log in, or start the one-click demo (POST /session)")
    _touch(x_bunon_session)
    return Ctx(x_bunon_session, x_bunon_role)


def _order(c: Ctx, order_id: str) -> str:
    if c.book.store.order(order_id) is None or not _visible(c, order_id):
        raise HTTPException(404, f"no order {order_id} in this session")
    return order_id


def _visible(c: Ctx, order_id: str) -> bool:
    if c.user is None or c.user.kind != "factory_owner":
        return True
    return any(r["order_id"] == order_id and r["workspace_id"] == c.session
               for r in ac.factory_requests(c.user.factory_id))


def _iso(d) -> str | None:
    return None if d is None else d.isoformat()


# --- health, session, meta -----------------------------------------------------------------------------------------

@app.get("/health", response_model=M.Health)
def health():
    return M.Health(ok=True, ready=ENGINE.ready(), snapshot=ENGINE.snapshot_status, computing=ENGINE.progress())


@app.post("/session", response_model=M.SessionOut)
def new_session():
    sid = secrets.token_hex(16)
    open_store(sid)  # creates the visitor's store
    try:
        ac.ensure_workspace(sid, "visitor")
    except Exception:
        pass
    return M.SessionOut(session_id=sid, roles=M.Roles(exporter=list(EXPORTER_ROLES),
                                                      floor_representative=FLOOR_REP_ROLE,
                                                      factory=list(FACTORY_ROLES)))


# --- accounts, plans, demo reset (D47) -------------------------------------------------------------------------------

def _secure(request: Request) -> bool:
    """Secure cookies on HTTPS (Render terminates TLS and says so in X-Forwarded-Proto); BUNON_COOKIE_SECURE=1/0
    overrides."""
    force = os.environ.get("BUNON_COOKIE_SECURE")
    if force in ("0", "1"):
        return force == "1"
    return request.url.scheme == "https" or request.headers.get("x-forwarded-proto", "") == "https"


def _account_out(u: ac.User) -> M.Account:
    return M.Account(email=u.email, kind=u.kind, factory_id=u.factory_id, is_demo=u.is_demo, roles=list(u.roles))


def _workspace_out(ws: str | None, show_code: bool) -> M.WorkspaceOut | None:
    w = ac.workspace(ws) if ws else None
    if w is None:
        return None
    return M.WorkspaceOut(workspace_id=w["workspace_id"], kind=w["kind"], name=w["name"], is_demo=bool(w["is_demo"]),
                          join_code=w["join_code"] if show_code else None, plan_id=w["plan_id"],
                          trial_until=w["trial_until"])


def _me(request: Request, u: ac.User | None, session: str | None) -> M.MeOut:
    storage = "postgres" if db.using_postgres() else "local"
    if u is not None:
        ws = u.workspace_id if u.kind != "factory_owner" else None
        return M.MeOut(account=_account_out(u), workspace=_workspace_out(ws, u.kind == "exporter"), storage=storage)
    try:
        session_db_path(session or "")
    except ValueError:
        return M.MeOut(account=None, workspace=None, storage=storage)
    return M.MeOut(account=None, workspace=_workspace_out(session, False), storage=storage)


def _with_cookie(out, token: str, request: Request) -> JSONResponse:
    r = JSONResponse(out.model_dump(mode="json"))
    r.set_cookie(ac.COOKIE, token, max_age=ac.SESSION_DAYS * 86400, httponly=True, samesite="lax",
                 secure=_secure(request), path="/")
    return r


def _known_factory(fid: str) -> bool:
    return fid in set(ENGINE.world.factories["factory_id"])


@app.post("/auth/signup", response_model=M.MeOut)
def sign_up(body: M.SignUpIn, request: Request):
    """Create an account (email and password; the password is stored only as a scrypt hash) and sign in."""
    try:
        ac.sign_up(body.email, body.password, body.kind, join_code=body.join_code, factory_id=body.factory_id,
                   org_name=body.org_name, known_factory=_known_factory)
        u, token = ac.log_in(body.email, body.password)
    except ac.AccountError as e:
        raise HTTPException(400, str(e))
    return _with_cookie(_me(request, u, None), token, request)


@app.post("/auth/login", response_model=M.MeOut)
def log_in(body: M.LogInIn, request: Request):
    try:
        u, token = ac.log_in(body.email, body.password)
    except ac.AccountError as e:
        raise HTTPException(401, str(e))
    return _with_cookie(_me(request, u, None), token, request)


@app.post("/auth/logout", response_model=M.Ok)
def log_out(request: Request):
    ac.log_out(request.cookies.get(ac.COOKIE))
    r = JSONResponse(M.Ok(detail="logged out").model_dump())
    r.delete_cookie(ac.COOKIE, path="/")
    return r


@app.get("/me", response_model=M.MeOut)
def me(request: Request, x_bunon_session: str | None = Header(None)):
    """Who is signed in (an account, or a one-click demo visitor), its roles, workspace and demo plan."""
    return _me(request, account(request), x_bunon_session)


@app.get("/me/factory-requests", response_model=list[M.FactoryRequest])
def factory_requests(request: Request):
    u = account(request)
    if u is None or u.kind != "factory_owner":
        raise HTTPException(403, "for factory-owner accounts")
    return [M.FactoryRequest(workspace_id=r["workspace_id"], order_id=r["order_id"], exporter=r["name"])
            for r in ac.factory_requests(u.factory_id)]


@app.get("/demo/logins", response_model=list[M.DemoLogin])
def demo_logins():
    """The published demo accounts (fictional; "Reset demo" restores their data)."""
    notes = {"exporter": "the exporter's organisation (all exporter roles)",
             "floor_rep": "the exporter's floor representative (same organisation)",
             "factory_owner": "the owner of factory F1558 (sees only its own requests)"}
    return [M.DemoLogin(email=a["email"], password=ac.DEMO_PASSWORD, kind=a["kind"], note=notes[a["kind"]])
            for a in ac.DEMO_ACCOUNTS]


@app.post("/demo/jump", response_model=M.OrderOut)
def demo_jump(c: Ctx = Depends(ctx)):
    """D52, demo workspaces only: take the latest order (or the demo order, when there is none) to day 12 through the normal
    steps with their default choices, stopping before the floor report. Labelled on the timeline."""
    role = c.need_role()
    if not c.demo or (c.user is not None and c.user.kind == "factory_owner"):
        raise HTTPException(403, "the jump to day 12 works only in a demo workspace")
    ids = c.book.store.order_ids()
    if ids:
        oid = ids[-1]
    else:
        order = fl.demo_intake_order()
        if order is None:
            raise HTTPException(409, "the demo email has no stored reading")
        oid = c.book.confirm_order(order, role, sv.PlanSettings(), "cache", buyer="fictional demo buyer")
    fl.jump_to_day12(ENGINE, c.book, oid, role, c.client())
    ac.link_factories(c.session, oid, list(c.book.requests(oid)), c.book.day(oid))
    return _order_out(c, oid)


@app.get("/plans", response_model=M.PlansOut)
def plans():
    return M.PlansOut(plans=[M.Plan(plan_id=p["plan_id"], name=p["name"], price_bdt_month=p["price_bdt_month"],
                                    audience=p["for"], features=list(p["features"])) for p in ac.PLANS],
                      trial_days=ac.TRIAL_DAYS,
                      note="Proposed prices. Demo only: starting a trial takes no payment and asks for no card details. "
                           "Factories use Bunon free.")


@app.post("/account/trial", response_model=M.WorkspaceOut)
def start_trial(body: M.TrialIn, c: Ctx = Depends(ctx)):
    """Start a free trial of a plan on this workspace (demo only: no payment, no card)."""
    if c.user is not None and c.user.kind != "exporter":
        raise HTTPException(403, "plans are for exporters; factories use Bunon free")
    if c.user is None:
        ac.ensure_workspace(c.session, "visitor")
    try:
        ac.start_trial(c.session, body.plan_id)
    except ac.AccountError as e:
        raise HTTPException(400, str(e))
    return _workspace_out(c.session, c.user is not None)


@app.post("/demo/reset", response_model=M.Ok)
def reset_demo(c: Ctx = Depends(ctx)):
    """Restore a demo workspace to the start of the demo (its orders, timeline and trial are cleared)."""
    if c.user is not None and c.user.kind == "factory_owner":
        raise HTTPException(403, "reset the demo from the exporter's demo account")
    if c.user is None:
        ac.ensure_workspace(c.session, "visitor")
    try:
        ac.reset_workspace(c.session)
    except ac.AccountError as e:
        raise HTTPException(403, str(e))
    return M.Ok(detail="the demo is back at its start")


def _calibration() -> M.Calibration:
    import json
    k = json.loads(cal.PATH.read_text(encoding="utf-8"))  # the committed calibration and its anchor (SPEC D31)
    return M.Calibration(target=k["target"], naive_p=k["naive_p"], bunon_p=k["bunon_p"], late_mult=k["late_mult"],
                         date=k["date"], note=k["note"])


@app.get("/meta", response_model=M.Meta)
def meta():
    return M.Meta(notice=NOTICE, data_as_of=C.DATA_AS_OF.isoformat(), story_start=C.AS_OF.isoformat(),
                  llm_mode=llm.current_mode(), calibration=_calibration(), streamlit_backup=STREAMLIT_BACKUP,
                  photo_reading=llm.photo_reading_enabled(), doc_upload_reading=llm.photo_reading_enabled())


# --- intake ---------------------------------------------------------------------------------------------------------

@app.get("/demo/email", response_model=M.Text)
def demo_email():
    return M.Text(text=C.DEMO_EMAIL_PATH.read_text(encoding="utf-8"))


def _intake_out(intake) -> M.IntakeOut:
    text = lambda x: ", ".join(map(str, x)) if isinstance(x, (list, tuple)) else str(x)  # noqa: E731
    fields = [M.Field_(name=k, value=None if f.value is None else text(f.value), quote=f.source_span,
                       status=f.status, note=f.note) for k, f in intake.fields.items()]
    pre = {}
    for k in ("total_qty", "deadline", "fob_usd_per_piece", "late_penalty_pct_per_week", "quality_aql"):
        f = intake.fields.get(k)
        if f is not None and f.status == "ok":
            pre[k] = f.value.isoformat() if isinstance(f.value, date) else f.value
    return M.IntakeOut(fields=fields, issues=list(intake.issues), source=intake.meta.source if intake.meta else None,
                       prefill=pre, own_capacity_default=C.DEMO_OWN_CAPACITY)


@app.post("/intake/parse", response_model=M.IntakeOut)
def intake_parse(body: M.Text, c: Ctx = Depends(ctx)):
    return _intake_out(sv.read_email(body.text, c.email_client(body.text)))


def _styles():
    return pg.load_styles() if C.DEMO_PROGRAMME else []


@app.get("/programme", response_model=M.ProgrammeOut)
def programme():
    sts = _styles()
    return M.ProgrammeOut(styles=[M.StyleOut(style_id=s.style_id, item=s.item, qty=s.qty, ranges=list(s.ranges),
                                             colours=list(s.colours), qty_by_range=dict(s.qty_by_range),
                                             fabric_kg_per_piece=pg.fabric_kg_per_piece(s),
                                             material_bdt_per_piece=pg.material_bdt_per_piece(s)) for s in sts],
                          pieces=sum(s.qty for s in sts),
                          source="anonymised delivery orders (data/demo/docs/), read in code; no AI")


# --- delivery orders at intake (D44) ---------------------------------------------------------------------------------

DOC_MESSAGES = {
    "disabled": "Reading uploaded documents is not enabled on this server (it needs a paid Gemini key). The demo's "
                "anonymised delivery orders still read; otherwise type the styles.",
    "unavailable": "This document has no stored reading and the AI is not available here. Type the styles instead.",
    "timeout": f"The document is taking longer than {C.DOC_TIME_LIMIT_S} s: too slow on this server. It keeps reading "
               "in the background; check again in a moment, or type the styles.",
}


@app.get("/demo/docs", response_model=list[M.DemoDoc])
def demo_docs():
    from bunon import docread as dr
    return [M.DemoDoc(name=n, style=n.removesuffix(".txt"), label=f"Delivery order {n.removesuffix('.txt')} (anonymised)")
            for n in dr.demo_docs()]


def _doc_out(job) -> M.DocJobOut:
    from bunon import docread as dr
    status = job.status()
    r = job.reading or dr.blank(job.name, job.sha256, "", [])
    msg = DOC_MESSAGES.get(status)
    if status == "error":
        msg = f"Something went wrong: {job.error}. Try again, or type the styles."
    return M.DocJobOut(
        job_id=job.id, status=status, name=job.name, sha256=job.sha256,
        elapsed_s=round((job.finished or time.time()) - job.started, 1), limit_s=C.DOC_TIME_LIMIT_S,
        source=r.source or None, message=msg,
        fields=[M.DocField(name=f.name, label=f.label, kind=f.kind, value=f.value, quote=f.quote, status=f.status,
                           note=f.note) for f in r.fields],
        tables={t: [M.DocLine(values=x.values, quote=x.quote, status=x.status, rejected=x.rejected, quotes=x.quotes)
                    for x in ls] for t, ls in r.tables.items()},
        issues=list(r.issues) if status == "done" else [])


@app.post("/intake/documents", response_model=M.DocJobOut)
def read_document(body: M.DocIn, c: Ctx = Depends(ctx)):
    """Read a delivery order (D44): a demo one (anonymised text) or an uploaded PDF with a text layer. Every value comes
    with its quote for the person to check; nothing is saved here. Poll GET /intake/documents/{job_id} while running."""
    import base64
    from bunon import docread as dr
    c.need_role()
    if body.demo:
        try:
            text, name, demo = dr.demo_text(body.demo), body.demo, True
        except FileNotFoundError:
            raise HTTPException(404, "no such demo delivery order")
    elif body.pdf_base64:
        try:
            data = base64.b64decode(body.pdf_base64, validate=True)
        except ValueError:
            raise HTTPException(422, "pdf_base64 is not valid base64")
        try:
            text, name, demo = dr.pdf_text(data), "uploaded PDF", False
        except ValueError as e:
            raise HTTPException(422, str(e))
    else:
        raise HTTPException(422, "send a demo delivery order's name, or pdf_base64")
    session = c.session
    job = fl.read_document(ENGINE, session, name, text, demo, c.client if demo else c.live_client)
    return _doc_out(job)


@app.get("/intake/documents/{job_id}", response_model=M.DocJobOut)
def document_status(job_id: str, c: Ctx = Depends(ctx)):
    job = fl.doc_job(ENGINE, job_id, c.session)
    if job is None:
        raise HTTPException(404, "no such document in this session")
    return _doc_out(job)


@app.post("/intake/documents/check", response_model=list[M.DocFinding])
def check_documents(body: M.DocCheckIn):
    """The code's cross-checks (D44) on the values the person confirmed: totals, fabric net and booking, missing ship
    date or factory details, and each style's fabric rate against the other styles in the same size range. No AI."""
    from bunon import doccheck as dc
    docs = [dc.Doc(d.name, {f.name: (f.value, f.quote) for f in d.fields},
                   {t: [{"values": x.values, "quote": x.quote, "quotes": x.quotes, "typed": x.typed} for x in ls] for t, ls in d.tables.items()})
            for d in body.docs]
    return [M.DocFinding(kind=f.kind, style=f.style, title=f.title,
                         left=M.Side(label=f.left.label, value=str(f.left.value), quote=f.left.quote),
                         right=M.Side(label=f.right.label, value=str(f.right.value), quote=f.right.quote) if f.right else None,
                         note=f.note) for f in dc.check_all(docs)]


def _confirmed_styles(styles: list[M.StyleIn]):
    from bunon import docread as dr
    ids = [s.style_id for s in styles]
    if len(set(ids)) != len(ids):
        raise HTTPException(422, "each style may appear once")
    return [dr.style_order(s.style_id, s.item, s.qty, [r.model_dump() for r in s.rows]) for s in styles]


# --- orders ---------------------------------------------------------------------------------------------------------

def _order_out(c: Ctx, oid: str) -> M.OrderOut:
    row, o, d = c.book.store.order(oid), c.book.order(oid), c.book.day(oid)
    return M.OrderOut(order_id=oid, buyer=row["buyer"], total_qty=o.total_qty, own_capacity_qty=o.own_capacity_qty,
                      subcontract_qty=o.subcontract_qty, deadline=o.deadline.isoformat(), styles=len(o.styles),
                      day=d, date=c.book.date_of(d).isoformat(), step=fl.step(c.book, oid))


@app.post("/orders", response_model=M.OrderOut)
def confirm_order(body: M.ConfirmIn, c: Ctx = Depends(ctx)):
    role = c.need_role()
    if body.own_capacity_qty >= body.total_qty:
        raise HTTPException(409, "your own capacity covers the order: nothing to subcontract")
    intake = sv.read_email(body.email, c.email_client(body.email))
    order = sv.order_from_intake(intake, body.total_qty, body.own_capacity_qty, date.fromisoformat(body.deadline),
                                 body.fob_usd_per_piece, body.late_penalty_pct_per_week, body.quality_aql,
                                 styles=_confirmed_styles(body.styles) if body.styles else (_styles() or None))
    oid = c.book.confirm_order(order, role, sv.PlanSettings(), intake.meta.source if intake.meta else None,
                               buyer="fictional demo buyer")
    return _order_out(c, oid)


@app.get("/orders", response_model=list[M.OrderOut])
def orders(c: Ctx = Depends(ctx)):
    return [_order_out(c, oid) for oid in c.book.store.order_ids() if _visible(c, oid)]


@app.get("/orders/{order_id}", response_model=M.OrderOut)
def order(order_id: str, c: Ctx = Depends(ctx)):
    return _order_out(c, _order(c, order_id))


@app.get("/orders/{order_id}/timeline", response_model=list[M.Event])
def timeline(order_id: str, c: Ctx = Depends(ctx)):
    return [M.Event(day=e["story_day"], date=e["story_date"], kind=e["kind"], summary=e["summary"],
                    role=e["actor_role"], source=e["source"]) for e in c.book.timeline(_order(c, order_id))]


@app.post("/orders/{order_id}/advance", response_model=M.OrderOut)
def advance(order_id: str, body: M.AdvanceIn, c: Ctx = Depends(ctx)):
    oid = _order(c, order_id)
    fl.advance(c.book, oid, body.to, c.need_role())
    return _order_out(c, oid)


def _styles_of(ln) -> list[str]:
    return [s for s, _ in ln.styles]


def _on_time(fid: str, shared: bool | None) -> M.OnTime:
    """The record a factory shares, and the model's estimate beside it."""
    jobs, k = ENGINE.records().get(fid, (0, 0))
    hidden = shared is False
    return M.OnTime(jobs=None if hidden else jobs, on_time=None if hidden else k,
                    estimate=ol.estimate(ENGINE.world, fid) if jobs else None,   # no jobs: only the average of the others
                    thin=not hidden and 0 < jobs < C.THIN_HISTORY_JOBS)


@app.get("/orders/{order_id}/plan", response_model=M.PlanOut)
def plan(order_id: str, c: Ctx = Depends(ctx)):
    oid = _order(c, order_id)
    b = fl.bundle(ENGINE, c.book, oid)
    rec, by_id = b.rec, {x.factory_id: x for x in b.cands}
    if b.feasible:
        c.book.propose(oid, rec, "Initial plan")
    r, p = rec.risk, rec.plan
    bl = b.comp["baseline"]
    return M.PlanOut(
        plan_id=p.plan_id, status=fl.status_of(c.book, oid, p.plan_id), feasible=b.feasible,
        chance=r.p_meet_qty if r else None, chance_se=r.p_meet_se if r else None, target=b.settings.target,
        target_met=b.comp["ours"].target_met, pieces=p.total_allocated, buffer_pcs=p.buffer_qty,
        cost_total_bdt=p.cost_total, cost_production_bdt=p.cost_production, cost_material_bdt=p.cost_material,
        cost_transport_bdt=p.cost_transport, cost_fixed_bdt=p.cost_fixed,
        expected_short_pcs=r.expected_short_pcs if r and b.params.styles else None,
        expected_reject_pcs=r.expected_reject_pcs if r and b.params.styles else None,
        short_cost_bdt=op.quality_cost_bdt(r, b.params) if r and b.params.styles else None,
        naive_chance=bl.risk.p_meet_qty if bl.risk else None,
        naive_cost_bdt=bl.plan.cost_total if bl.risk else None,
        naive_short_cost_bdt=op.quality_cost_bdt(bl.risk, b.params) if bl.risk and b.params.styles else None, whole_styles=bool(b.params.styles),
        lines=[M.PlanLine(factory_id=ln.factory_id, district=by_id[ln.factory_id].district, styles=_styles_of(ln),
                          pieces=ln.qty, share=ln.share, cm_bdt_per_piece=ln.unit_price_bdt,
                          transit_days=by_id[ln.factory_id].transit_days,
                          production_days=by_id[ln.factory_id].window_days,
                          fail_share=(r.fail_contribution.get(ln.factory_id, 0.0) if r else 0.0),
                          record=_on_time(ln.factory_id, c.book.record_shared(ln.factory_id)))
               for ln in p.lines],
        why=[M.WhyFactory(factory_id=w.chosen.factory_id, pieces=next(x.qty for x in p.lines if x.factory_id == w.chosen.factory_id),
                          text=w.text, rows=[M.WhyRow(factory_id=x.factory_id, jobs=x.jobs, on_time=x.on_time,
                                                      cm_bdt_per_piece=x.cm_bdt, reject_rate=x.reject_rate,
                                                      expected_bdt=x.expected_bdt) for x in (w.chosen, *w.rivals)])
             for w in ol.why_chosen(b, ENGINE.records(), lambda f: c.book.record_shared(f) is not False)],
        estimate_note=ol.estimate_note())


@app.get("/orders/{order_id}/memo", response_model=M.Memo)
def memo(order_id: str, c: Ctx = Depends(ctx)):
    m = sv.plan_memo(fl.bundle(ENGINE, c.book, _order(c, order_id), full=True), c.client())
    if m is None:
        raise HTTPException(409, "no feasible plan to explain")
    return M.Memo(markdown=m.rendered_md, source=m.source, errors=list(m.errors))


@app.get("/orders/{order_id}/new-entrants", response_model=list[M.NewEntrant])
def new_entrants(order_id: str, c: Ctx = Depends(ctx)):
    b = fl.bundle(ENGINE, c.book, _order(c, order_id))
    profs, out = fprof.load(), []
    for x in sv.new_entrants(b):
        p, t = profs[x.factory_id], ENGINE.trial(b, x.factory_id)
        base = b.rec
        out.append(M.NewEntrant(
            factory_id=x.factory_id, district=x.district, owner_background=p.owner_background,
            vouches=[M.Vouch(who=v["who"], date=v["date"], note=v["note"]) for v in p.vouches],
            site_visits=[M.Visit(by=v["by"], date=v["date"], findings=v["findings"]) for v in p.site_visits],
            simulated=p.placeholder, trial_style=t[0] if t else None,
            trial_chance=t[1].risk.p_meet_qty if t else None,
            trial_chance_delta=(t[1].risk.p_meet_qty - base.risk.p_meet_qty) if t else None,
            trial_cost_delta_bdt=(t[1].plan.cost_total - base.plan.cost_total) if t else None,
            trial_short_cost_delta_bdt=(op.quality_cost_bdt(t[1].risk, b.params)
                                        - op.quality_cost_bdt(base.risk, b.params)) if t else None,
            unproven_cap=b.params.unproven_cap_pct))
    return out


@app.post("/orders/{order_id}/decisions", response_model=M.Ok)
def decide(order_id: str, body: M.DecisionIn, c: Ctx = Depends(ctx)):
    oid, role = _order(c, order_id), c.need_role()
    b = fl.bundle(ENGINE, c.book, oid)
    if body.step == "plan":
        pt, label = b.rec, "Initial plan"
    elif body.step == "split":
        res, _, _, _ = fl.split(ENGINE, c.book, oid, c.client())
        if res is None or res.recommended.risk is None:
            raise HTTPException(409, "no split to decide")
        pt, label = res.recommended, "Split from offers"
    else:
        fu = fl.follow_up(ENGINE, c.book, oid, c.client())
        opt = fl.chosen_option(c.book, oid, fu) if fu else None
        if opt is None or opt.kind != "move" or opt.replan is None:
            raise HTTPException(409, "choose the move option first")
        pt, label = opt.replan.new, "Rescue: move the shortfall"
    if pt.risk is None:
        raise HTTPException(409, "no feasible plan to decide")
    c.book.decide(oid, body.step, pt, label, body.decision, role, fl.plan_summary(pt))
    if body.step == "split" and body.decision == "approved":   # D49: each factory confirms its order next
        c.book.send_order_confirmations(oid, [ln.model_dump() for ln in pt.plan.lines], role)
    return M.Ok(detail=f"{label} {body.decision}")


@app.get("/orders/{order_id}/confirmations", response_model=list[M.OrderConfirmation])
def order_confirmations(order_id: str, c: Ctx = Depends(ctx)):
    """D49: each factory's order after the split and its answer (production waits for every confirmation)."""
    return [M.OrderConfirmation(**x) for x in c.book.order_confirmations(_order(c, order_id))]


@app.get("/factory/{factory_id}/order", response_model=M.OrderConfirmation | None)
def factory_order(factory_id: str, order_id: str, c: Ctx = Depends(ctx)):
    """The order this factory is asked to confirm on this exporter's order, if any."""
    return next((M.OrderConfirmation(**x) for x in c.book.order_confirmations(_order(c, order_id))
                 if x["factory_id"] == factory_id), None)


@app.post("/factory/{factory_id}/order", response_model=M.Ok)
def answer_factory_order(factory_id: str, body: M.OrderAnswerIn, c: Ctx = Depends(ctx)):
    c.book.answer_order(_order(c, body.order_id), factory_id, body.decision, body.note, c.need_role())
    return M.Ok(detail="order confirmed" if body.decision == "confirm" else "issue sent to the exporter")


# --- step 2: sourcing round, offers, split ---------------------------------------------------------------------------

@app.get("/orders/{order_id}/round", response_model=M.RoundOut)
def sourcing_round(order_id: str, c: Ctx = Depends(ctx)):
    oid = _order(c, order_id)
    b = fl.bundle(ENGINE, c.book, oid)
    if not fl.was_approved(c.book, oid, b.rec.plan.plan_id) and not c.book.store.rows("sourcing_rounds", oid):
        raise HTTPException(409, "approve the plan first")
    drafts = c.book.draft_round(oid, b, fl.personas(),
                                c.client() if not c.book.store.rows("sourcing_rounds", oid) else None)
    reqs = c.book.requests(oid)
    planned = {ln.factory_id for ln in b.rec.plan.lines}
    return M.RoundOut(drafts=[M.Draft(standby=m["factory_id"] not in planned, factory_id=m["factory_id"], qty=reqs[m["factory_id"]]["qty"],
                                      finish_by=reqs[m["factory_id"]]["finish_by"], language=m["language"],
                                      text=m["text"], written_by="llm" if m["draft_of"] == "llm" else "template",
                                      sent=m["sent_day"] is not None,
                                      record_shared=c.book.record_shared(m["factory_id"])) for m in drafts],
                      sent=c.book.round_sent(oid))


@app.post("/orders/{order_id}/round/approve", response_model=M.Ok)
def approve_round(order_id: str, c: Ctx = Depends(ctx)):
    oid = _order(c, order_id)
    if not c.book.store.rows("sourcing_rounds", oid):
        raise HTTPException(409, "draft the round first (GET .../round)")
    c.book.approve_round(oid, c.need_role())
    ac.link_factories(c.session, oid, list(c.book.requests(oid)), c.book.day(oid))   # D47: factory accounts see them
    return M.Ok(detail="requests sent in the app")


@app.get("/orders/{order_id}/offers", response_model=M.OffersOut)
def offers(order_id: str, c: Ctx = Depends(ctx)):
    oid = _order(c, order_id)
    rows, _ = fl.offers(ENGINE, c.book, oid, c.client())
    got = {r["factory_id"] for r in rows}
    return M.OffersOut(offers=[M.Offer(**r) for r in rows],
                       waiting_for=[f for f in c.book.requests(oid) if f not in got])


@app.get("/orders/{order_id}/split", response_model=M.SplitOut)
def split(order_id: str, c: Ctx = Depends(ctx)):
    oid = _order(c, order_id)
    res, _, _, terms = fl.split(ENGINE, c.book, oid, c.client())
    if res is None:
        raise HTTPException(409, "no offers yet")
    pt, off = res.recommended, {o.factory_id: o for o in terms}
    ok = pt.risk is not None
    return M.SplitOut(plan_id=pt.plan.plan_id if ok else None,
                      status=fl.status_of(c.book, oid, pt.plan.plan_id) if ok else None, feasible=ok,
                      chance=pt.risk.p_meet_qty if ok else None, target_met=res.target_met,
                      pieces=pt.plan.total_allocated, buffer_pcs=pt.plan.buffer_qty,
                      cost_total_bdt=pt.plan.cost_total if ok else None,
                      lines=[M.SplitLine(factory_id=ln.factory_id, styles=_styles_of(ln), pieces=ln.qty,
                                         offered_or_asked=off[ln.factory_id].qty or off[ln.factory_id].requested,
                                         share=ln.share) for ln in pt.plan.lines])


# --- step 4: updates, forecast, warning, rescue, attribution ---------------------------------------------------------

@app.get("/orders/{order_id}/updates", response_model=M.UpdatesOut)
def updates(order_id: str, c: Ctx = Depends(ctx)):
    st = fl.updates(ENGINE, c.book, _order(c, order_id), c.client())
    if st is None:
        raise HTTPException(409, "no updates yet (approve the split and move to day 12)")
    return M.UpdatesOut(updates=[M.UpdateMsg(**u) for u in st["updates"]],
                        floor_reports=[M.FloorReport(**f) for f in st["floor_reports"]],
                        mismatches=[M.Mismatch(**x) for x in st["mismatches"]],
                        mismatch_threshold=C.REPORT_MISMATCH_PCT, floor_report_open=st["floor_report_open"],
                        floor_report_correctable=st["floor_report_correctable"],
                        floor_script=[M.ScriptedCount(factory_id=r["factory_id"], pieces_done=r["pieces_done"],
                                                      workers_present=r.get("workers_present"),
                                                      workers_planned=r.get("workers_planned"),
                                                      note=r.get("note", "")) for r in st["floor_script"]])


@app.post("/orders/{order_id}/floor-report", response_model=M.Ok)
def floor_report(order_id: str, body: M.FloorReportIn, c: Ctx = Depends(ctx)):
    if body.pieces_done is None:
        raise HTTPException(422, "Enter the number of pieces you counted (0 if none are finished).")
    if min(body.pieces_done, body.workers_present or 0, body.workers_planned or 0) < 0:
        raise HTTPException(422, "A count cannot be negative.")
    if body.workers_planned and (body.workers_present or 0) > body.workers_planned:
        raise HTTPException(422, "More workers present than planned: check the two numbers.")
    c.book.floor_report(_order(c, order_id), body.factory_id, body.pieces_done, body.workers_present,
                        body.workers_planned if body.workers_planned else None, body.note, c.need_role())
    return M.Ok(detail="floor report posted")


def _follow_up(c: Ctx, order_id: str) -> fl.FollowUp:
    fu = fl.follow_up(ENGINE, c.book, _order(c, order_id), c.client())
    if fu is None:
        raise HTTPException(409, "no verified update yet")
    return fu


def _choice(x: ol.Choice | None) -> M.LossChoice | None:
    return None if x is None else M.LossChoice(kind=x.kind, title=x.title, total_bdt=x.total_bdt, risk_bdt=x.risk_bdt,
                                               with_risk_bdt=round(x.total_bdt) + round(x.risk_bdt))   # adds up as shown


def _loss_out(x: ol.Losses | None) -> M.LossOut | None:
    return None if x is None else M.LossOut(
        do_nothing=_choice(x.do_nothing), normal_bdt=x.normal_bdt, delay_bdt=x.delay_bdt, own=[_choice(o) for o in x.own],
        buyer=_choice(x.buyer), verdict=x.verdict, best=list(x.best), cancel_loss_bdt=x.cancel_loss_bdt, tie_pct=C.TIE_PCT)


def _before(x: dict | None) -> M.BeforeFloor | None:
    return None if x is None else M.BeforeFloor(
        factory_id=x["factory_id"], factory_count=x["factory_count"], floor_count=x["floor_count"], order_shortfall=x["short"],
        loss=_loss_out(x["loss"]), level=x["level"][0], days_to_act=x["level"][1])


@app.get("/orders/{order_id}/forecast", response_model=M.ForecastOut)
def forecast(order_id: str, c: Ctx = Depends(ctx)):
    fu = _follow_up(c, order_id)
    v, fc = fu.view, fu.view.forecasts[0]
    rows = [(f, s, got, v.point.plan.style_qty.get(s, 0)) for f, s, got, _ in
            lp.projected_by_style(v.point, fc.projections)] if fc.whole_styles else []
    return M.ForecastOut(
        day=fc.day, date=c.book.date_of(fc.day).isoformat(),
        forecasts=[M.FactoryForecast(factory_id=f.factory_id, planned=f.planned, pieces_done=f.pieces_done,
                                     projected=f.projected, shortfall=f.shortfall, output_ratio=f.output_ratio,
                                     rate_seen=f.rate_seen, rate_plan=f.rate_plan, workers_present=f.workers_present,
                                     workers_planned=f.workers_planned, reporter=f.reporter,
                                     styles=[s for s, _ in lp.styles_at(v.point, f.factory_id)])
                   for f in v.forecasts],
        chance_before=fc.p_before, chance_after=fc.p_after, previous_chance=fu.prev_p, level=fu.level,
        chance_note=ol.chance_note(v), days_to_act=fu.days_to_act, loss=_loss_out(fu.loss), before=_before(fu.before),
        output_warn_ratio=C.OUTPUT_WARN_RATIO, last_rescue_day=v.last_day,
        last_rescue_date=_iso(c.book.date_of(v.last_day)) if v.last_day is not None else None,
        last_rescue_by=v.last_by, order_shortfall=fc.order_shortfall,
        short_by_style=[M.ShortStyle(factory_id=f, style=s, projected=got, ordered=q) for f, s, got, q in rows
                        if got < q], whole_styles=fc.whole_styles)


@app.get("/orders/{order_id}/warning", response_model=M.WarningOut)
def warning(order_id: str, c: Ctx = Depends(ctx)):
    e = fl.explanation(_follow_up(c, order_id), c.client())
    return M.WarningOut(explanation=M.Explanation(**e) if e else None)


@app.get("/orders/{order_id}/rescue", response_model=M.RescueOut)
def rescue(order_id: str, c: Ctx = Depends(ctx)):
    fu = _follow_up(c, order_id)
    opt = fl.chosen_option(c.book, order_id, fu)
    out = []
    blocked, loss = ol.move_blocked_note(fu.view), fu.loss
    for o in fu.view.options:
        pid = o.replan.new.plan.plan_id if o.replan is not None else None
        out.append(M.RescueOpt(kind=o.kind, title=o.title, allowed=o.allowed, chance=o.p_after,
                               cash_cost_bdt=o.cost_delta_bdt, short_cost_bdt=o.quality_cost_bdt,
                               total_cost_bdt=None if o.quality_cost_bdt is None
                               else (o.cost_delta_bdt or 0.0) + o.quality_cost_bdt,
                               cancel_risk_bdt=ol.cancel_risk_bdt(o.p_after, loss.cancel_loss_bdt) if loss else None,
                               needs_buyer=o.kind == "renegotiate_date",
                               note=blocked if o.kind == "move" and not o.allowed and blocked else o.note, plan_id=pid,
                               plan_status=fl.status_of(c.book, order_id, pid) if pid else None))
    return M.RescueOut(options=out, chosen=opt.kind if opt else None,
                       needed=fu.view.forecasts[0].order_shortfall > 0,
                       cancel_loss_bdt=loss.cancel_loss_bdt if loss else None)


@app.post("/orders/{order_id}/rescue/choice", response_model=M.Ok)
def rescue_choice(order_id: str, body: M.ChoiceIn, c: Ctx = Depends(ctx)):
    fu = _follow_up(c, order_id)
    role = c.need_role()
    if fl.chosen_option(c.book, order_id, fu) is not None:
        raise HTTPException(409, "a rescue was already chosen")
    opt = fl.choose(c.book, order_id, fu, body.kind, role)
    return M.Ok(detail=f"chosen: {opt.title}")


@app.get("/orders/{order_id}/rescue/messages", response_model=M.RescueMsgsOut)
def rescue_messages(order_id: str, c: Ctx = Depends(ctx)):
    fu = _follow_up(c, order_id)
    client = c.client()
    msgs = fl.rescue_drafts(ENGINE, c.book, order_id, fu, client)
    return M.RescueMsgsOut(messages=[M.RescueMsg(**{k: v for k, v in m.items() if k != "msg_id"}) for m in msgs],
                           replies=[M.RescueReply(**r) for r in fl.rescue_replies(c.book, order_id, fu, client)])


@app.post("/orders/{order_id}/rescue/messages/send", response_model=M.Ok)
def send_rescue(order_id: str, c: Ctx = Depends(ctx)):
    fu = _follow_up(c, order_id)
    n = fl.send_rescue(ENGINE, c.book, order_id, fu, c.need_role(), c.client())
    sent = {m["factory_id"] for m in c.book.store.messages(order_id) if m["direction"] == "out" and m["sent_day"] is not None}
    ac.link_factories(c.session, order_id, sorted(sent), c.book.day(order_id))
    return M.Ok(detail=f"{n} message(s) approved and sent in the app")


def _delays(c: Ctx, oid: str) -> list:
    f = ENGINE.world.factories
    return c.book.delays(oid, dict(zip(f["factory_id"], f["district"])))


@app.get("/orders/{order_id}/attribution", response_model=M.AttributionOut)
def attribution(order_id: str, c: Ctx = Depends(ctx)):
    oid, out = _order(c, order_id), []
    for d in _delays(c, oid):
        match = c.book.matching_events(oid, d)
        fab = c.book.fabric_evidence(oid, d)
        res = sv.suggest_cause(d, list(match), c.client(), fabric=fab)
        c.book.record_suggestion(oid, d, res)
        row = c.book.attribution(oid, d.delay_id) or {}
        decided = row.get("category") if row.get("human_decision") else None
        out.append(M.Delay(delay_id=d.delay_id, factory_id=d.factory_id, delay_days=d.delay_days,
                           cause_quote=d.cause_quote, suggested=res.category,
                           suggested_label=at.LABELS.get(res.category) if res.category else None,
                           explanation=res.explanation, evidence=list(res.evidence_event_ids), notes=list(res.notes),
                           source=res.meta.source if res.meta else None, decided=decided,
                           decided_label=at.LABELS.get(decided) if decided else None,
                           decided_by=row.get("human_decision"), disputed=bool(row.get("disputed_by_factory")),
                           fabric=_fabric_check(fab)))
    return M.AttributionOut(delays=out, categories=dict(at.LABELS))


def _fabric_check(fab) -> M.FabricCheck | None:
    if fab is None:
        return None
    return M.FabricCheck(stated_quote=fab.stated_quote, needed_day=fab.needed_day, needed_date=fab.needed_date,
                         needed_source="the plan: fabric is needed when production starts (the demo delivery orders "
                                       "state no handover date)",
                         challans=[M.ChallanSeen(challan_no=r["challan_no"], received_date=r["received_date"],
                                                 day=r["story_day"], date_as_written=r.get("date_as_written"),
                                                 source=r["source"], kg=r["kg"]) for r in fab.challans],
                         late=fab.late, summary=fab.summary)


@app.post("/orders/{order_id}/attribution", response_model=M.Ok)
def decide_attribution(order_id: str, body: M.AttributionIn, c: Ctx = Depends(ctx)):
    oid = _order(c, order_id)
    d = next((x for x in _delays(c, oid) if x.delay_id == body.delay_id), None)
    if d is None:
        raise HTTPException(404, "no such delay")
    c.book.decide_attribution(oid, d, body.category, c.need_role(),
                              [e.event_id for e in c.book.matching_events(oid, d)])
    return M.Ok(detail=f"cause recorded: {at.LABELS[body.category]}")


# --- step 5-6: QC, record, payments ---------------------------------------------------------------------------------

@app.get("/orders/{order_id}/qc", response_model=M.QcOut)
def qc(order_id: str, c: Ctx = Depends(ctx)):
    oid = _order(c, order_id)
    if c.book.day(oid) < lp.QC_DAY:
        raise HTTPException(409, f"goods arrive on day {lp.QC_DAY}")
    fu = fl.follow_up(ENGINE, c.book, oid, c.client())
    return M.QcOut(prefill=[M.QcRow(**r) for r in fl.qc_prefill(c.book, oid, fu)],
                   recorded=[M.QcRecorded(factory_id=q["factory_id"], received=q["received"], good=q["good"],
                                          rejected=q["rejected"], lot_rejected=bool(q["lot_rejected"]),
                                          day=q["story_day"]) for q in c.book.store.rows("qc_records", oid)])


@app.post("/orders/{order_id}/qc", response_model=M.Ok)
def record_qc(order_id: str, body: M.QcIn, c: Ctx = Depends(ctx)):
    oid, role = _order(c, order_id), c.need_role()
    if c.book.day(oid) < lp.QC_DAY:
        raise HTTPException(409, f"goods arrive on day {lp.QC_DAY}")
    alloc = c.book.approved_allocation(oid)
    allowed = {ln["factory_id"] for ln in alloc["lines"]} if alloc else set()
    bad = [r.factory_id for r in body.rows if r.factory_id not in allowed or not 0 <= r.rejected <= r.received]
    if bad:
        raise HTTPException(422, "check the rows for " + ", ".join(bad) + ": rejected must be between 0 and received")
    for r in body.rows:
        c.book.record_qc(oid, r.factory_id, r.received, r.rejected, r.lot_rejected, role, r.day)
    return M.Ok(detail=f"QC recorded for {len(body.rows)} factories")


@app.get("/orders/{order_id}/record", response_model=M.RecordOut)
def record(order_id: str, c: Ctx = Depends(ctx)):
    oid = _order(c, order_id)
    return M.RecordOut(factories=[M.TrackRow(**r) for r in c.book.track_record(oid)],
                       due=[M.Due(**d) for d in c.book.amounts_due(oid)],
                       exporter=M.ExporterRecord(**c.book.exporter_record(oid)),
                       payment_term_days=C.PAYMENT_TERM_DAYS)


@app.post("/orders/{order_id}/payments", response_model=M.Ok)
def payments(order_id: str, c: Ctx = Depends(ctx)):
    oid, role = _order(c, order_id), c.need_role()
    unpaid = [d for d in c.book.amounts_due(oid) if d["paid_day"] is None]
    if not unpaid:
        raise HTTPException(409, "nothing is due")
    for d in unpaid:
        c.book.record_payment(oid, d["factory_id"], role)
    return M.Ok(detail=f"payment recorded for {len(unpaid)} factories")


# --- photos of a register page or a fabric challan (D43) ----------------------------------------------------------------

PHOTO_MESSAGES = {
    "disabled": "Photo reading is not enabled on this server (it needs a paid Gemini key). Type the values instead.",
    "unavailable": "This photo has no stored reading and the AI is not available here. Type the values instead.",
    "timeout": f"The photo is taking longer than {C.PHOTO_TIME_LIMIT_S} s: too slow on this server. It keeps reading "
               "in the background; check again in a minute, or type the values.",
}


@app.get("/demo/photos", response_model=list[M.DemoPhoto])
def demo_photos():
    return [M.DemoPhoto(**p) for p in fl.demo_photos()]


@app.get("/demo/photos/{name}")
def demo_photo(name: str):
    from fastapi.responses import Response
    try:
        data, mime = fl.demo_photo_bytes(name)
    except ValueError:
        raise HTTPException(404, "no such demo photo")
    return Response(content=data, media_type=mime, headers={"Cache-Control": "max-age=3600"})


def _pf(f) -> M.PhotoField:
    return M.PhotoField(name=f.name, label=f.label, kind=f.kind, value=f.value, as_written=f.as_written,
                        ai_estimate=f.ai_estimate, checks=list(f.checks), blocking=f.blocking, attention=f.attention)


def _photo_out(job) -> M.PhotoJobOut:
    from bunon import photos as ph
    status = job.status()
    r = job.reading
    fields = [_pf(f) for f in (r.fields if r else ph.blank_fields(job.kind))]
    rows = [[_pf(f) for f in row] for row in (r.rows if r else [])]
    msg = PHOTO_MESSAGES.get(status)
    if status == "error":
        msg = f"Something went wrong: {job.error}. Try again, or type the values."
    return M.PhotoJobOut(job_id=job.id, status=status, kind=job.kind, sha256=job.sha256,
                         elapsed_s=round((job.finished or time.time()) - job.started, 1), limit_s=C.PHOTO_TIME_LIMIT_S,
                         source=r.source if r else None, message=msg, fields=fields, rows=rows)


@app.post("/orders/{order_id}/photos", response_model=M.PhotoJobOut)
def read_photo(order_id: str, body: M.PhotoIn, c: Ctx = Depends(ctx)):
    """Read a photo of a register page or a fabric challan (D43). The fields come back for a person to confirm or
    correct; nothing is saved here. Poll GET .../photos/{job_id} while the status is running."""
    import base64
    oid = _order(c, order_id)
    c.need_role()
    if body.demo:
        try:
            image, mime = fl.demo_photo_bytes(body.demo)
        except ValueError:
            raise HTTPException(404, "no such demo photo")
    else:
        if not body.image_base64 or not body.mime:
            raise HTTPException(422, "send a demo photo's name, or image_base64 and mime")
        try:
            image = base64.b64decode(body.image_base64, validate=True)
        except ValueError:
            raise HTTPException(422, "image_base64 is not valid base64")
        mime = body.mime
    session = c.session
    job = fl.read_photo(ENGINE, c.book, oid, session, body.kind, image, mime, body.factory_id,
                        lambda: (llm.set_visitor(session), LLMClient())[1])
    return _photo_out(job)


@app.get("/orders/{order_id}/photos/{job_id}", response_model=M.PhotoJobOut)
def photo_status(order_id: str, job_id: str, c: Ctx = Depends(ctx)):
    _order(c, order_id)
    job = fl.photo_job(ENGINE, job_id, c.session)
    if job is None:
        raise HTTPException(404, "no such photo in this session")
    return _photo_out(job)


@app.post("/orders/{order_id}/register-update", response_model=M.Ok)
def register_update(order_id: str, body: M.RegisterIn, c: Ctx = Depends(ctx)):
    """Save a register page the person confirmed (from a photo or typed) as the factory's daily update."""
    uid = c.book.register_update(_order(c, order_id), body.factory_id, body.pieces_done, body.workers_present,
                                 body.workers_planned, body.line, body.notes, c.need_role(),
                                 date.fromisoformat(body.date), body.photo_sha256)
    return M.Ok(detail=f"register page saved ({uid.split(':')[-1]})")


@app.get("/orders/{order_id}/fabric", response_model=M.FabricOut)
def fabric(order_id: str, c: Ctx = Depends(ctx)):
    oid = _order(c, order_id)
    return M.FabricOut(rows=[M.FabricRow(**r) for r in fl.fabric_view(ENGINE, c.book, oid)], needed_by_day=lp.REPLY_DAY,
                       note="Booked = the approved split's cut pieces x Bunon's standard fabric per piece (with the "
                            "waste allowance). Fabric is needed when production starts.")


@app.post("/orders/{order_id}/fabric-receipts", response_model=M.Ok)
def fabric_receipt(order_id: str, body: M.ChallanIn, c: Ctx = Depends(ctx)):
    """Save a fabric challan the person confirmed (from a photo or typed)."""
    n = c.book.record_fabric_receipt(_order(c, order_id), body.factory_id, date.fromisoformat(body.date),
                                     body.challan_no, [r.model_dump() for r in body.rows], c.need_role(),
                                     body.photo_sha256, body.date_as_written)
    return M.Ok(detail=f"{n} line(s) of fabric received")


# --- ratings (D37) ---------------------------------------------------------------------------------------------------

@app.get("/orders/{order_id}/ratings", response_model=M.RatingsOut)
def ratings(order_id: str, c: Ctx = Depends(ctx)):
    oid = _order(c, order_id)
    rows = c.book.ratings(oid)
    qc = [q["factory_id"] for q in c.book.store.rows("qc_records", oid)]
    if c.user is not None and c.user.kind == "factory_owner":   # D47: only its own factory's ratings
        rows = [r for r in rows if r["factory_id"] == c.user.factory_id]
        qc = [f for f in qc if f == c.user.factory_id]
    done = {(r["side"], r["factory_id"]) for r in rows}
    return M.RatingsOut(
        questions=c.book.RATING_QUESTIONS,
        ratings=[M.Rating(rating_id=r["rating_id"], factory_id=r["factory_id"], side=r["side"],
                          rater_role=r["rater_role"], scores=r["scores"], comment=r["comment"], reply=r["reply"],
                          reply_role=r["reply_role"], day=r["story_day"],
                          simulated=("simulated · written by the developer" if r["placeholder"] else "simulated")
                          if r["is_simulated"] else None) for r in rows],
        open_for_exporter=[f for f in qc if ("exporter", f) not in done],
        open_for_factory=[f for f in qc if ("factory", f) not in done])


@app.post("/orders/{order_id}/ratings", response_model=M.Ok)
def rate(order_id: str, body: M.RatingIn, c: Ctx = Depends(ctx)):
    c.book.rate(_order(c, order_id), body.factory_id, body.side, body.scores, body.comment, c.need_role())
    return M.Ok(detail="rating saved")


@app.post("/orders/{order_id}/ratings/reply", response_model=M.Ok)
def reply_rating(order_id: str, body: M.RatingReplyIn, c: Ctx = Depends(ctx)):
    c.book.reply_to_rating(_order(c, order_id), body.rating_id, body.text, c.need_role())
    return M.Ok(detail="reply saved")


# --- analyst, maths -------------------------------------------------------------------------------------------------

def _ask_out(job: fl.AskJob) -> M.AskJobOut:
    status = job.status(job.limit_s)
    answer = None
    if job.run is not None:
        r = job.run
        answer = M.AskOut(answer_markdown=r.answer_md, source=r.source,
                          calls=[M.ToolCall(name=x.name, args=x.args, ok=x.ok, facts=x.facts, error=x.error)
                                 for x in r.calls], examples=list(WHATIF_EXAMPLES))
    message = {"timeout": f"This question is taking longer than {job.limit_s:.0f} s: too slow on this server's small "
                          "CPU share. It keeps working in the background; ask the same question again in a few minutes, "
                          "or try one of the examples (they answer instantly).",
               "error": f"Something went wrong: {job.error}. Try again."}.get(status)
    return M.AskJobOut(job_id=job.id, status=status, question=job.question,
                       elapsed_s=round(min(time.time(), job.finished or time.time()) - job.started, 1),
                       limit_s=job.limit_s, steps=[M.AskStep(**x) for x in job.steps], answer=answer, message=message)


@app.post("/orders/{order_id}/ask", response_model=M.AskJobOut)
def ask(order_id: str, body: M.AskIn, c: Ctx = Depends(ctx)):
    """Start a what-if question (D41). Answers at once when it was answered before (the examples always are);
    otherwise poll GET .../ask/{job_id}, which lists each step as it runs."""
    oid = _order(c, order_id)
    session = c.session
    job = fl.ask(ENGINE, c.book.order(oid), body.question, session, lambda: (llm.set_visitor(session), LLMClient())[1])
    return _ask_out(job)


@app.get("/orders/{order_id}/ask/{job_id}", response_model=M.AskJobOut)
def ask_status(order_id: str, job_id: str, c: Ctx = Depends(ctx)):
    _order(c, order_id)
    job = fl.ask_job(ENGINE, job_id, c.session)
    if job is None:
        raise HTTPException(404, "no such question in this session")
    return _ask_out(job)


@app.get("/orders/{order_id}/maths", response_model=M.MathsOut)
def maths(order_id: str, c: Ctx = Depends(ctx)):
    b = fl.bundle(ENGINE, c.book, _order(c, order_id), full=True)
    comp = []
    for k in ("baseline", "baseline_buffered", "ours"):
        x = b.comp[k]
        pt = x.recommended if k == "ours" else x
        comp.append(M.PlanCompare(name=k, chance=pt.risk.p_meet_qty if pt.risk else None,
                                  pieces=pt.plan.total_allocated, buffer_pcs=pt.plan.buffer_qty,
                                  cost_total_bdt=pt.plan.cost_total,
                                  short_cost_bdt=op.quality_cost_bdt(pt.risk, b.params)
                                  if pt.risk and b.params.styles else None))
    rep = {k: v for k, v in ENGINE.report().items() if isinstance(v, (int, float, str))}
    return M.MathsOut(funnel=rep, comparison=comp, frontier=[M.FrontierPoint(**f) for f in b.frontier],
                      candidates=[_cand(x) for x in fl.ranked(b)], calibration=_calibration())


def _cand(x) -> M.CandidateOut:
    return M.CandidateOut(factory_id=x.factory_id, district=x.district, proven=x.proven,
                          window_capacity_declared=x.window_capacity_declared,
                          window_capacity_risk_adj=x.window_capacity_risk_adj, unit_price_bdt=x.unit_price_bdt,
                          transit_days=x.transit_days, window_days=x.window_days, p_fail=x.p_fail,
                          short_share=x.short_share, workers=x.workers, capability=x.capability,
                          qc_defect=x.qc_defect)


# --- marketplace ----------------------------------------------------------------------------------------------------

@app.get("/factories", response_model=M.FactoriesOut)
def factories(order_id: str | None = None, c: Ctx = Depends(ctx)):
    b = (fl.bundle(ENGINE, c.book, _order(c, order_id)) if order_id else fl._remember(ENGINE.plans(op.demo_order())))
    new = {x.factory_id for x in sv.new_entrants(b)}
    ranked = fl.ranked(b)
    shared = {x.factory_id: c.book.record_shared(x.factory_id) for x in ranked}
    return M.FactoriesOut(factories=[M.FactoryCard(factory_id=x.factory_id, district=x.district, proven=x.proven,
                                                   capacity_risk_adj=x.window_capacity_risk_adj, workers=x.workers,
                                                   capability=x.capability, qc_defect=x.qc_defect,
                                                   record=_on_time(x.factory_id, shared[x.factory_id]),
                                                   record_shared=shared[x.factory_id],
                                                   new_entrant=x.factory_id in new) for x in ranked],
                          estimate_note=ol.estimate_note(),
                          note="Ranked by capacity, then workers, then capability, then quality (interview). "
                               "Capacity, workers and history are synthetic.")


@app.get("/factories/{factory_id}/profile", response_model=M.ProfileOut)
def profile(factory_id: str):
    p = fprof.load().get(factory_id)
    if p is None:
        raise HTTPException(404, "no profile")
    return M.ProfileOut(factory_id=p.factory_id, owner_background=p.owner_background,
                        vouches=[M.Vouch(who=v["who"], date=v["date"], note=v["note"]) for v in p.vouches],
                        site_visits=[M.Visit(by=v["by"], date=v["date"], findings=v["findings"])
                                     for v in p.site_visits],
                        eligible_new_entrant=fprof.eligible_new_entrant(p), simulated=p.placeholder)


# --- factory side (phone view) -------------------------------------------------------------------------------------

@app.get("/factory/{factory_id}/inbox", response_model=list[M.InboxMsg])
def inbox(factory_id: str, order_id: str | None = None, c: Ctx = Depends(ctx)):
    c.book.record_persona_choices(fl.personas())
    msgs = c.book.store.messages(order_id, factory_id=factory_id)
    # a factory sees what was sent to it and what it (or its simulated persona) said; never unsent drafts
    return [M.InboxMsg(msg_id=m["msg_id"], order_id=m["order_id"], kind=m["kind"], direction=m["direction"],
                       text=m["text"], language=m["language"], day=m["story_day"],
                       sent=m["direction"] == "in" or m["sent_day"] is not None)
            for m in msgs if m["direction"] == "in" or m["sent_day"] is not None]


@app.post("/factory/{factory_id}/reply", response_model=M.Ok)
def factory_reply(factory_id: str, body: M.FactoryReplyIn, c: Ctx = Depends(ctx)):
    d = c.book.factory_reply(_order(c, body.order_id), factory_id, body.decision, body.qty, body.delay_days,
                             body.text, c.need_role())
    return M.Ok(detail=f"recorded as {d}")


@app.get("/factory/{factory_id}/update-form", response_model=M.FactoryFormOut)
def factory_form(factory_id: str, order_id: str, c: Ctx = Depends(ctx)):
    try:
        return M.FactoryFormOut(**c.book.factory_form(_order(c, order_id), factory_id))
    except ValueError as e:
        raise HTTPException(409, str(e))


@app.post("/factory/{factory_id}/update", response_model=M.Ok)
def factory_update(factory_id: str, body: M.FactoryUpdateIn, c: Ctx = Depends(ctx)):
    c.book.factory_update(_order(c, body.order_id), factory_id, body.pieces_done, body.delay_days, body.cause_text,
                          c.need_role(), body.workers_present, body.workers_planned)
    return M.Ok(detail="update posted")


@app.get("/factory/{factory_id}/record", response_model=M.FactoryRecordOut)
def factory_record(factory_id: str, c: Ctx = Depends(ctx)):
    c.book.record_persona_choices(fl.personas())
    return M.FactoryRecordOut(factory_id=factory_id, platform=c.book.factory_platform_record(factory_id),
                              synthetic_history=M.SyntheticRecord(**sv.factory_record(ENGINE.public["history"],
                                                                                      factory_id)),
                              record_shared=c.book.record_shared(factory_id),
                              record=_on_time(factory_id, True), estimate_note=ol.estimate_note(),
                              spare_days=C.PLANNED_SLACK_DAYS, assumed_target=ol.assumed_target())   # its own page


@app.post("/factory/{factory_id}/sharing", response_model=M.Ok)
def sharing(factory_id: str, body: M.SharingIn, c: Ctx = Depends(ctx)):
    c.book.set_record_sharing(factory_id, body.share_with_new_exporters, c.need_role())
    return M.Ok(detail="sharing choice saved")


@app.post("/factory/{factory_id}/dispute", response_model=M.Ok)
def dispute(factory_id: str, body: M.DisputeIn, c: Ctx = Depends(ctx)):
    c.book.dispute_attribution(_order(c, body.order_id), body.delay_id, factory_id, body.text, c.need_role())
    return M.Ok(detail="dispute recorded")
