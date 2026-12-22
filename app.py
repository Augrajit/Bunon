"""Bunon: Streamlit UI walking through the scripted story (PLAN.md §8).

Run:  streamlit run app.py
LLM answers are replayed from data/llm_cache first. With BUNON_LLM_MODE=live and GEMINI_API_KEY (in .env
locally, or in the host's secrets) new text goes to the LLM, within the live-call caps in bunon/config.py.
"""
from __future__ import annotations

import json
import sys
from datetime import date

import pandas as pd
import plotly.graph_objects as go
import streamlit as st


def _reload_bunon_if_changed() -> None:
    """Streamlit reruns this script on every change, but keeps already-imported `bunon` modules in
    memory. After a push, the host then runs new app code against old modules (seen 15 Nov 2026:
    AttributeError on newly added functions). Fix: hash the sources; if they differ from what this
    process loaded, reload the package in dependency order and drop caches built from old classes."""
    import hashlib
    import importlib
    from pathlib import Path

    import bunon
    order = ["config", "schemas", "textnum", "llm", "data_gen", "reliability", "simulation",
             "programme", "profiles", "calibrate", "optimizer", "agent", "analyst", "store", "decisions", "personas", "loop", "attribution", "service"]
    src = Path(bunon.__file__).parent
    digest = hashlib.sha1(b"".join((src / f"{m}.py").read_bytes() for m in order)).hexdigest()
    if getattr(bunon, "_source_digest", None) != digest:
        for m in order:
            importlib.reload(importlib.import_module(f"bunon.{m}"))
        st.cache_data.clear()
        st.cache_resource.clear()
        bunon._source_digest = digest


_reload_bunon_if_changed()

from bunon import agent as ag  # noqa: E402
from bunon import analyst  # noqa: E402  (after the reload check, so names bind to current code)
from bunon import attribution as at  # noqa: E402
from bunon import config as C  # noqa: E402
from bunon import decisions as dl
from bunon import loop as lp
from bunon import optimizer as op
from bunon import personas
from bunon import programme as pg
from bunon import reliability as rl
from bunon import service as sv
from bunon.data_gen import load_public
from bunon.llm import LLMClient, budget_status, current_mode, set_visitor
from bunon.schemas import OrderConstraints, ReplanResult
from bunon import profiles as fprof  # noqa: E402
from bunon.store import EXPORTER_ROLES, FACTORY_ROLES, FLOOR_REP_ROLE, ROLES, Store, cleanup_sessions, session_db_path
from bunon.textnum import literal_numbers

st.set_page_config(page_title="Bunon: subcontracting you can trust", page_icon="🧵", layout="wide")


def _secrets_to_env() -> None:
    """Hosted: settings live in Streamlit secrets. Copy the few we use into the environment (never printed)."""
    import os
    try:
        sec = dict(st.secrets)
    except Exception:  # no secrets file (local run): .env is used instead
        return
    for k in ("GEMINI_API_KEY", C.LLM_MODE_ENV, "BUNON_LIVE_CALLS_PER_VISITOR", "BUNON_LIVE_CALLS_PER_DAY"):
        if k in sec and not os.environ.get(k):
            os.environ[k] = str(sec[k])


_secrets_to_env()
if "visitor" not in st.session_state:  # anonymous per-browser-session id, used only for the live-call cap
    import uuid
    st.session_state["visitor"] = uuid.uuid4().hex
set_visitor(st.session_state["visitor"])

# =============================================================================
# Look and feel: one CSS block (base theme and font are in .streamlit/config.toml)
# =============================================================================

THEME_CSS = """
<style>
:root { --bn-accent:#1E3A5F; --bn-accent-hover:#16304F; --bn-accent-soft:#EEF2F7; --bn-text:#0F172A;
        --bn-muted:#475569; --bn-border:#DDE2EA; --bn-canvas:#F6F7F9; }
[data-testid="stMainBlockContainer"] { padding-top:3rem; padding-bottom:4rem; max-width:1240px; }
h1 { font-size:2rem !important; line-height:1.2 !important; font-weight:700 !important; letter-spacing:-0.02em; color:var(--bn-text); }
h2 { font-size:1.3rem !important; font-weight:600 !important; letter-spacing:-0.01em; color:var(--bn-text);
     border-bottom:1px solid var(--bn-border); padding-bottom:.45rem !important; margin-top:2rem !important; }
h3 { font-size:1.08rem !important; font-weight:600 !important; color:var(--bn-text); }
[data-testid="stCaptionContainer"], [data-testid="stCaptionContainer"] * { color:var(--bn-muted) !important; }
/* surfaces: metrics and bordered containers are flat white panels with a hairline border */
[data-testid="stMetric"] { background:#FFFFFF; border:1px solid var(--bn-border); border-radius:6px; padding:14px 16px; }
[data-testid="stMetricLabel"] p { font-size:.8rem !important; text-transform:uppercase; letter-spacing:.04em; color:var(--bn-muted); }
[data-testid="stMetric"], .bn-step { transition:border-color .15s ease; }
[data-testid="stMetric"]:hover, .bn-step:hover { border-color:#AEB8C7; }
.stButton > button, [data-testid="stFormSubmitButton"] > button, [data-testid="stDownloadButton"] > button {
  font-weight:600; transition:background-color .15s ease, border-color .15s ease; }
/* a short fade when a page or panel appears */
@keyframes bnFade { from { opacity:0; } to { opacity:1; } }
[data-testid="stMainBlockContainer"] > div, [data-testid="stMetric"] { animation:bnFade .22s ease-out both; }
/* sidebar */
[data-testid="stSidebar"] { background:var(--bn-canvas); }
.bn-side-label { font-size:.72rem; font-weight:600; letter-spacing:.08em; text-transform:uppercase; color:#64748B; margin:.6rem 0 .3rem; }
.bn-nav a { display:block; padding:6px 10px; margin:1px 0; border-radius:4px; border-left:2px solid transparent;
            color:#334155 !important; text-decoration:none !important; font-size:.92rem; }
.bn-nav a:hover { background:#E8ECF2; border-left-color:var(--bn-accent); color:var(--bn-text) !important; }
/* brand and labels */
.bn-brand { display:flex; align-items:center; gap:10px; font-size:1.25rem !important; font-weight:700; color:var(--bn-text);
            letter-spacing:-0.01em; margin:0 0 .4rem 0; }
.bn-mark { display:inline-flex; align-items:center; justify-content:center; width:30px; height:30px; border-radius:6px;
           background:var(--bn-accent); color:#FFFFFF; font-size:.95rem; font-weight:700; }
.bn-badge { display:inline-block; padding:3px 10px; border-radius:4px; background:#FFF7EB; color:#7A4B0C;
            border:1px solid #E7C58C; font-size:.74rem; font-weight:600; letter-spacing:.06em; text-transform:uppercase; }
/* login page: the photo fills the window behind a dark overlay */
.bn-login-eyebrow { color:#C9D6E8 !important; font-size:.78rem; font-weight:600; letter-spacing:.12em; text-transform:uppercase; margin:0 0 1rem; }
.bn-login-title { color:#FFFFFF !important; font-size:2.6rem !important; line-height:1.12; font-weight:700; letter-spacing:-0.025em; margin:0 0 1rem; }
.bn-login-text { color:#E2E8F0 !important; font-size:1.08rem !important; line-height:1.6; max-width:34rem; margin:0 0 1.4rem; }
.bn-login-brand { display:flex; align-items:center; gap:10px; color:#FFFFFF; font-size:1.3rem; font-weight:700; margin:0 0 3.2rem; }
.bn-login-brand .bn-mark { background:#FFFFFF; color:var(--bn-accent); }
.bn-credit { font-size:.78rem; color:var(--bn-muted); margin-top:.4rem; }
.bn-credit a { color:inherit !important; }
.bn-credit-fixed { position:fixed; left:18px; bottom:12px; z-index:5; font-size:.74rem; color:rgba(255,255,255,.72); }
.bn-credit-fixed a { color:rgba(255,255,255,.85) !important; }
/* welcome page */
.bn-banner { border-radius:8px; padding:56px 52px; margin-bottom:1.2rem; background-size:cover; background-position:center 62%; }
.bn-banner .bn-login-title { font-size:2.3rem !important; margin-bottom:.8rem; }
.bn-banner .bn-login-text { margin:0; }
.bn-step { background:#FFFFFF; border:1px solid var(--bn-border); border-top:3px solid var(--bn-accent); border-radius:6px;
           padding:18px 18px 20px; min-height:270px; }
.bn-step-num { font-size:.72rem; font-weight:700; letter-spacing:.1em; color:var(--bn-accent); margin-bottom:.5rem; }
.bn-step h4 { margin:0 0 .45rem 0; padding:0; font-size:1rem; line-height:1.3; font-weight:600; color:var(--bn-text); }
.bn-step p { margin:0; color:var(--bn-muted); font-size:.9rem; line-height:1.5; }
/* factory app: a phone frame on the laptop */
.st-key-phone { max-width:400px; margin:0 auto; background:#FFFFFF; border:10px solid #0F172A !important;
                border-radius:32px !important; padding:18px 16px !important; }
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation:none !important; transition:none !important; }
}
</style>
"""
st.markdown(THEME_CSS, unsafe_allow_html=True)
st.markdown("Older version, see [bunon.onrender.com](https://bunon.onrender.com)")


# =============================================================================
# Demo login and welcome (no real authentication: nothing is checked or stored)
# =============================================================================

TAGLINE = ("Pick the subcontract factories that will actually deliver, price the buffer, "
           "and re-plan when things go wrong.")
BADGE = '<span class="bn-badge">Synthetic data prototype</span>'
BRAND = '<span class="bn-mark">B</span>Bunon'
PHOTO = C.ROOT / "assets" / "factory_floor.jpg"
PHOTO_CREDIT = ('Photo: <a href="https://commons.wikimedia.org/wiki/File:Working_conditions_of_Garment_workers_in_Bangladesh.jpg" '
                'target="_blank">Fahad Faisal</a>, '
                '<a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank">CC BY-SA 4.0</a>, '
                'via Wikimedia Commons (resized)')
SVG_CREDIT = "Illustration: original SVG made for Bunon (2026)"


@st.cache_resource(show_spinner=False)
def _hero() -> tuple[str, str]:
    """(data URI, credit HTML): the licensed factory photo if present, else the original SVG."""
    import base64
    if PHOTO.exists():
        return "data:image/jpeg;base64," + base64.b64encode(PHOTO.read_bytes()).decode("ascii"), PHOTO_CREDIT
    svg = (C.ROOT / "assets" / "hero_sewing.svg").read_bytes()
    return "data:image/svg+xml;base64," + base64.b64encode(svg).decode("ascii"), SVG_CREDIT


def _enter(page: str) -> None:
    st.session_state["authed"] = True
    st.session_state["page"] = page


def login_page() -> None:
    uri, credit = _hero()
    st.markdown(f"""<style>
[data-testid="stApp"] {{ background:
   linear-gradient(90deg, rgba(9,20,36,.92) 0%, rgba(9,20,36,.80) 42%, rgba(9,20,36,.45) 100%),
   url("{uri}") center / cover no-repeat fixed; }}
[data-testid="stHeader"] {{ background:transparent; }}
[data-testid="stMainBlockContainer"] {{ padding-top:9vh; }}
.st-key-login_card {{ background:#FFFFFF; border-radius:8px; border:none !important; padding:28px 28px 22px !important;
   box-shadow:0 20px 50px rgba(0,0,0,.35); }}
</style>
<div class="bn-credit-fixed">{credit}</div>""", unsafe_allow_html=True)
    left, gap, right = st.columns([1.25, 0.15, 0.9])
    with left:
        st.markdown(f'<div class="bn-login-brand">{BRAND}</div>'
                    '<p class="bn-login-eyebrow">Subcontract allocation for garment exporters</p>'
                    '<p class="bn-login-title">Deliver the order, even when a factory doesn\'t.</p>'
                    f'<p class="bn-login-text">{TAGLINE}</p>{BADGE}', unsafe_allow_html=True)
    with right:
        with st.container(border=True, key="login_card"):
            st.subheader("Sign in")
            st.caption("Demo access. No account needed. Nothing you type here is checked or stored.")
            st.button("Continue as demo exporter", type="primary", width="stretch",
                      on_click=_enter, args=("welcome",), key="demo_login")
            with st.form("demo_login_form", border=False):
                st.text_input("Email", value="demo.exporter@example.com")
                st.text_input("Password", value="demo-password", type="password")
                st.form_submit_button("Sign in", width="stretch", on_click=_enter, args=("welcome",))
            st.caption("A human approves every decision. Nothing is ever sent to a factory automatically.")


STEPS = (
    ("Paste the buyer email", "Bunon reads quantity, deadline and compliance, quoting the email for each. "
     "You confirm the order."),
    ("Review the reliability forecast", "How likely each compliant factory is to deliver good pieces on time, "
     "from its (synthetic) history."),
    ("Compare plans", "The naive plan, the naive plan with the same buffer, and Bunon's plan: on-time "
     "probability and cost."),
    ("Handle a reply or disruption", "A factory declines or counters, or the news reports a flood or strike. "
     "Bunon re-plans."),
    ("Approve the decision memo", "A short memo built only from computed numbers. You approve; you send "
     "the draft orders."),
)


def welcome_page() -> None:
    uri, credit = _hero()
    st.markdown(
        f'<div class="bn-banner" style="background-image:linear-gradient(90deg, rgba(9,20,36,.90) 0%, '
        f'rgba(9,20,36,.72) 50%, rgba(9,20,36,.30) 100%), url(&quot;{uri}&quot;)">'
        '<p class="bn-login-eyebrow">Demo workspace</p>'
        '<p class="bn-login-title">Welcome, demo exporter</p>'
        '<p class="bn-login-text">You can make 100,000 of a 150,000-piece T-shirt order in-house. Bunon finds the '
        'subcontract factories for the other 50,000 that are most likely to deliver by the deadline.</p></div>',
        unsafe_allow_html=True)
    b1, b2 = st.columns([1, 3], vertical_alignment="center")
    b1.button("Start a new order", type="primary", on_click=_enter, args=("app",), key="start_order", width="stretch")
    b2.markdown(f'{BADGE} <span class="bn-credit">&nbsp; {credit}</span>', unsafe_allow_html=True)
    st.header("How to use Bunon")
    cols = st.columns(len(STEPS))
    for i, (col, (title, text)) in enumerate(zip(cols, STEPS), start=1):
        col.markdown(f'<div class="bn-step"><div class="bn-step-num">STEP {i:02d}</div>'
                     f'<h4>{title}</h4><p>{text}</p></div>', unsafe_allow_html=True)
    st.caption("The factory list is real (Open Supply Hub), shown only as pseudonymous IDs. Capacity, prices and "
               "delivery history are synthetic. The buyer email is fictional.")


def _logout() -> None:
    """Forget the session, including its order store (a new login starts a new story on day 0)."""
    old = st.session_state.get("_book")
    keep = {"visitor"}  # the anonymous live-call counter id survives a logout
    for k in list(st.session_state):
        if k not in keep:
            del st.session_state[k]
    if old is not None:
        old.store.path.unlink(missing_ok=True)


if not st.session_state.get("authed"):
    login_page()
    st.stop()
if st.session_state.get("page", "welcome") == "welcome":
    with st.sidebar:
        st.markdown(f'<div class="bn-brand">{BRAND}</div>', unsafe_allow_html=True)
        st.button("Start a new order", key="nav_start_side", on_click=_enter, args=("app",), width="stretch")
        st.button("Log out", key="logout_welcome", on_click=_logout, width="stretch")
    welcome_page()
    st.stop()


SYNTH = "🧪 synthetic"
SOURCE_BADGE = {"cache": "🤖 LLM (cached answer)", "live": "🤖 LLM (live)",
                "template": "📄 Template (no valid LLM answer; numbers still from the tools)"}


# =============================================================================
# Cached computations (keyed on plain values so Streamlit can hash them). The engine calls themselves
# live in bunon/service.py, which has no Streamlit import (PLAN_V2 decision C).
# =============================================================================

@st.cache_resource(show_spinner="Loading factories and fitting the reliability model…")
def world():
    return op.load_world()


@st.cache_data(show_spinner=False)
def report() -> dict:
    meta = load_public()["meta"]
    return json.loads(meta.loc[meta["key"] == "report", "value"].iloc[0])


@st.cache_data(show_spinner=False)
def history() -> pd.DataFrame:
    return load_public()["history"]


def llm_once(spinner: str, fn, *a):
    """Run an LLM step once per input for this visitor. Not st.cache_data on purpose: a failed or
    capped attempt must not be served to every later visitor. Repeats across visitors are cheap
    anyway, because successful answers sit in the disk cache (data/llm_cache)."""
    store = st.session_state.setdefault("_llm_results", {})
    k = (fn.__name__, *a)
    if k not in store:
        with st.spinner(spinner):
            store[k] = fn(*a)
    return store[k]


def _styles_cell(ln) -> dict:
    """Whole styles (SPEC.md D30): the styles a factory makes, in production order (empty for the piece split)."""
    return {"Styles (in order)": ", ".join(s for s, _ in ln.styles)} if ln.styles else {}


def _read_email(email: str):
    return sv.read_email(email, LLMClient())


def read_email(email: str):
    return llm_once("Reading the email…", _read_email, email)


@st.cache_data(show_spinner="Solving the allocation and simulating 20,000 outcomes per plan…")
def run_plans(order_json: str, s: sv.PlanSettings) -> sv.PlanBundle:
    return sv.compute_plans(world(), OrderConstraints.model_validate_json(order_json), s, report()["compliant_tee"])


def _memo_for(args: tuple):
    return sv.plan_memo(run_plans(*args), LLMClient())


def memo_for(*args):
    return llm_once("Writing the decision memo…", _memo_for, args)


def _replan_memo(args: tuple, rp_json: str):
    rp = ReplanResult.model_validate_json(rp_json)
    return sv.replan_memo(run_plans(*args), rp, LLMClient())


@st.cache_data(show_spinner="Re-planning: confirmed factories locked, new ones start late…")
def _replan_numbers(args: tuple, days: int):
    return sv.replan_after_decline(world(), run_plans(*args), days)


def run_replan(args: tuple, days: int):
    rp, cands_late = _replan_numbers(args, days)
    if rp.new.risk is None:
        return rp, None, cands_late
    return rp, llm_once("Writing the re-plan memo…", _replan_memo, args, rp.model_dump_json()), cands_late


def _read_reply(text: str, planned_qty: int):
    return sv.read_reply(text, planned_qty, LLMClient())


def read_reply(text: str, planned_qty: int):
    return llm_once("Reading the reply…", _read_reply, text, planned_qty)


@st.cache_data(show_spinner="Re-planning with the factory's reply…")
def _reply_replan_numbers(args: tuple, factory_id: str, decision: str, qty, delay, days: int):
    return sv.replan_after_reply(world(), run_plans(*args), factory_id, decision, qty, delay, days)


def run_reply_replan(args: tuple, factory_id: str, decision: str, qty, delay, days: int):
    rp, cands_late = _reply_replan_numbers(args, factory_id, decision, qty, delay, days)
    if rp.new.risk is None:
        return rp, None, cands_late
    return rp, llm_once("Writing the re-plan memo…", _replan_memo, args, rp.model_dump_json()), cands_late


def _read_news(text: str):
    return sv.read_news(text, LLMClient())


def read_news(text: str):
    return llm_once("Reading the news…", _read_news, text)


@st.cache_data(show_spinner="Simulating the disruption and re-planning around it…")
def run_news(args: tuple, area: str, severity: str, duration):
    return sv.assess_news(world(), run_plans(*args), area, severity, duration)


def _run_question(args: tuple, question: str):
    return sv.ask(world(), run_plans(*args), question, LLMClient())


def run_question(args: tuple, question: str):
    return llm_once("The analyst is choosing and running tools…", _run_question, args, question)


# =============================================================================
# Session state: the order book (one SQLite store per visitor session) and the planning settings
# =============================================================================

@st.cache_resource(show_spinner=False)
def _cleanup_old_sessions() -> int:
    """Once per server process: delete visitor stores older than 24 hours."""
    return cleanup_sessions(24.0)


_cleanup_old_sessions()


def book() -> sv.OrderBook:
    # isinstance check: after a deploy the package is reloaded (hosting quirk) and an object built from the
    # old class must not be reused.
    if not isinstance(st.session_state.get("_book"), sv.OrderBook):
        st.session_state["_book"] = sv.OrderBook(Store(session_db_path(st.session_state["visitor"])))
    return st.session_state["_book"]


SETTING_DEFAULTS = (("slack", C.PLANNED_SLACK_DAYS), ("target", C.TARGET_P_MEET), ("unproven", C.UNPROVEN_CAP_PCT),
                    ("dcap", C.DISTRICT_CAP_SHARE), ("max_f", C.MAX_FACTORIES), ("excluded", []),
                    ("tol", C.DELIVERY_TOLERANCE_PCT), ("margin", C.SAFETY_MARGIN_DEFAULT_PCT),
                    ("loss", C.DEFAULT_LOSS_ON_FAILURE_BDT), ("partial", C.PARTIAL_LOTS_DEFAULT), ("shocks", True))


def settings() -> sv.PlanSettings:
    g = st.session_state
    return sv.PlanSettings(
        slack=int(g["slack"]), target=round(float(g["target"]), 2), unproven=round(float(g["unproven"]), 2),
        dcap=round(float(g["dcap"]), 2) if g["dcap"] < 1.0 else None, partial=bool(g["partial"]),
        shocks=bool(g["shocks"]), max_f=int(g["max_f"]), excluded=tuple(sorted(g["excluded"])),
        tol=round(float(g["tol"]), 3), margin=round(float(g["margin"]), 3), loss=float(g["loss"]))


def current_args() -> tuple | None:
    return (st.session_state["order_json"], settings()) if "order_json" in st.session_state else None


# =============================================================================
# Helpers
# =============================================================================

def bdt(x: float) -> str:
    return f"{x:,.0f} BDT"


def bdt_m(x: float) -> str:
    return f"{x / 1e6:,.2f}M BDT" if abs(x) >= 1e6 else f"{x / 1e3:,.0f}k BDT"


def plan_row(name, pt, cands) -> dict:
    shares = op.district_shares(pt.plan, cands) if pt.plan.lines else {}
    return {"Plan": name,
            "P(on time, within tolerance)": None if pt.risk is None else round(pt.risk.p_meet_qty, 3),
            "Buffer": f"{pt.buffer_pct:.1%}", "Factories": len(pt.plan.lines), "Pieces": pt.plan.total_allocated,
            "Cost (BDT)": round(pt.plan.cost_total), "Buffer price (BDT)": round(pt.plan.cost_buffer),
            "Districts": ", ".join(f"{k} {v:.0%}" for k, v in shares.items()), "Status": pt.plan.status}


def show_memo(memo):
    st.caption(SOURCE_BADGE[memo.source]
               + ("" if memo.source != "template" or not memo.errors else f" · {len(memo.errors)} issue(s) logged"))
    st.markdown(memo.rendered_md)
    if memo.errors:
        with st.expander("Why the LLM answer was not used"):
            st.write(memo.errors)


def approval_buttons(step: str, point, label: str, summary: str, order, cands, key: str, po_download: bool = True):
    """Approve / reject, recorded on the order's timeline with the acting role. Approval unlocks draft
    purchase-order text (download only): nothing is ever sent by the system."""
    role = st.session_state["role"]
    oid = st.session_state["order_id"]
    plan = point.plan
    state_key = f"decision_{key}_{plan.plan_id}"
    if role not in EXPORTER_ROLES:
        st.info("Switch to an exporter role in the sidebar to approve or reject.")
        return
    c1, c2, _ = st.columns([1, 1, 1])
    if c1.button("✅ Approve", key=f"approve_{key}", type="primary") or _pressed(f"approve_{key}"):
        book().decide(oid, step, point, label, "approved", role, summary)
        st.session_state[state_key] = "approved"
    if c2.button("✖ Reject", key=f"reject_{key}"):
        book().decide(oid, step, point, label, "rejected", role, summary)
        st.session_state[state_key] = "rejected"
    status = st.session_state.get(state_key)
    if status == "approved" and po_download:
        st.success(f"Approved by **{role}** and recorded on the timeline. Nothing has been sent: download the "
                   "drafts, review them and send them yourself.")
        st.download_button("⬇ Draft purchase-order requests (.txt)", dl.draft_po_text(order, plan, cands, role),
                           file_name=f"DRAFT_{plan.plan_id}.txt", key=f"po_{key}")
    elif status == "approved":
        st.success(f"Approved by **{role}** and recorded on the timeline. Any message it needs is drafted below "
                   "and goes out only when you approve it.")
    elif status == "rejected":
        st.warning("Rejected and recorded. Change the planning settings in the sidebar to get a different plan.")


def no_feasible_replan(what: str) -> None:
    """The optimiser found no plan that covers the order under the current limits. Say so plainly;
    there is nothing to approve and no memo to write."""
    st.error(f"**No feasible re-plan.** After {what}, no combination of factories covers the order under the "
             "current limits: confirmed factories cannot be cut, new ones start late, and the sidebar caps "
             "(number of factories, unproven share, district share) leave too little capacity. Nothing was "
             "changed or sent.")
    st.info("Try loosening a limit in the sidebar (for example more factories or a higher unproven cap), or "
            "escalate to the buyer early: the deadline and quantity are fixed.")


def _run_safely(fn, *a):
    try:
        return fn(*a)
    except Exception:
        import traceback
        st.error("The re-plan failed. Nothing was changed or sent. Technical details below.")
        with st.expander("Technical details"):
            st.code(traceback.format_exc())
        st.stop()


def prototype_notice() -> None:
    st.markdown(BADGE, unsafe_allow_html=True)
    st.warning(
        "**Prototype.** The factory list is real (Open Supply Hub), shown only as pseudonymous IDs. "
        "**All capacity, price and delivery-history figures are synthetic** (seeded, see DATA_PROVENANCE.md) and "
        "the interview-based values are placeholders. The buyer email is fictional. Nothing is ever sent to "
        "a factory: every decision needs a human.", icon="⚠️")


# =============================================================================
# Sidebar: who is acting (demo role switcher), which view, the story clock, planning settings
# =============================================================================

VIEWS = ("Order timeline", "Show the maths")
TIMELINE_NAV = (("order", "Day 0 · Order"), ("plans", "Day 0 · Plan"), ("sourcing", "Day 0 · Sourcing"),
                ("offers", "Day 2 · Offers"), ("split", "Day 2 · Split"), ("update", "Days 12–14 · Updates"),
                ("rescue", "Rescue"), ("qc", "Day 26 · QC"), ("record", "Track record"),
                ("payments", "Payments"),
                ("whatif", "Ask Bunon"), ("timeline", "Timeline"))

for _k, _v in SETTING_DEFAULTS:
    st.session_state.setdefault(_k, _v)
st.session_state.setdefault("role", "Merchandiser")

with st.sidebar:
    st.markdown(f'<div class="bn-brand">{BRAND}</div>', unsafe_allow_html=True)
    role = st.selectbox("Acting as (demo role switcher)", ROLES, key="role",
                        format_func=lambda r: f"{'Factory' if r in FACTORY_ROLES else 'Exporter'} · {r}",
                        help="No accounts: pick a role to see that person's view. Decisions are recorded by role, "
                             "never by name.")
    if role in FACTORY_ROLES:
        view = "Factory app"
    else:
        if st.session_state.get("view") not in VIEWS:
            st.session_state["view"] = VIEWS[0]
        view = st.radio("View", VIEWS, key="view", horizontal=True)
        if view == VIEWS[0]:
            st.markdown('<div class="bn-side-label">On this page</div><div class="bn-nav">'
                        + "".join(f'<a href="#{a}" target="_self">{t}</a>' for a, t in TIMELINE_NAV) + "</div>",
                        unsafe_allow_html=True)
    if "order_id" in st.session_state:
        d = book().day(st.session_state["order_id"])
        st.caption(f"🕒 Story clock: **day {d}** · {book().date_of(d):%a %d %b %Y} (order received on day 0)")
    nb1, nb2 = st.columns(2)
    nb1.button("Welcome", key="nav_welcome", on_click=_enter, args=("welcome",), width="stretch")
    nb2.button("Log out", key="logout", on_click=_logout, width="stretch")
    with st.expander("Planning settings", expanded=False):
        st.slider("Planned slack before latest finish (days)", 0, 10, key="slack")
        st.slider("Target P(on time, within tolerance)", 0.50, 0.99, step=0.01, key="target",
                  help="Probability that the good pieces delivered by the deadline reach (1 − tolerance) "
                       "of the subcontracted quantity.")
        st.slider("Accepted shortfall (tolerance)", 0.0, 0.05, step=0.005, key="tol", format="%.3f",
                  help="Success = good pieces after QC ≥ (1 − tolerance) × subcontracted quantity. "
                       "Placeholder 2% from the expert interview.")
        st.slider("Safety margin: minimum over-allocation", 0.0, 0.25, step=0.025, key="margin",
                  help="Optional; default 0%. Bunon may still recommend a larger buffer to reach the target.")
        st.number_input("Expected loss if the subcontracted part fails (BDT)", 0.0, 1e9, step=100_000.0,
                        key="loss", format="%.0f",
                        help="Your estimate: penalties, air freight, lost margin. Not read from the email. "
                             "Default is a placeholder.")
        st.slider("Max number of factories", 1, 5, key="max_f")
        st.slider("Cap on unproven factories (share of pieces)", 0.0, 0.30, step=0.05, key="unproven")
        st.slider("Max share of pieces per district (100% = no cap)", 0.30, 1.0, step=0.05, key="dcap")
        if st.session_state["excluded"]:
            st.caption("Excluded factories: " + ", ".join(st.session_state["excluded"]))
            if st.button("Clear exclusions"):
                st.session_state["excluded"] = []
                st.rerun()
        st.toggle("Partial lots count (work finished by the ship date ships)", key="partial",
                  help="Off = strict view: a factory that runs past its slack delivers nothing on time.")
        st.toggle("Correlated district/national shocks", key="shocks")
    if current_mode() == "live":
        b = budget_status()
        st.caption(f"Live LLM calls: {b['visitor_used']}/{b['visitor_cap']} for you, {b['day_used']}/{b['day_cap']} "
                   "today for the whole demo. Cached answers are free and unlimited.")
    st.caption(f"LLM mode: **{current_mode()}** · model `{C.LLM_MODEL}`. Order date (day 0) {C.AS_OF:%d %b %Y}. "
               f"Delivery point: {C.DELIVERY_POINT_NAME}. Python {sys.version.split()[0]}.")
    if st.button("↺ Restart the story"):
        old = st.session_state.get("_book")
        for k in list(st.session_state):
            if k not in ("role", "authed", "page", "visitor"):
                del st.session_state[k]
        if old is not None:
            old.store.path.unlink(missing_ok=True)
        st.rerun()


# =============================================================================
# View: factory app (phone frame). Factories are simulated personas in the demo.
# =============================================================================

def view_factory() -> None:
    st.title("Factory app")
    st.markdown(BADGE + ' <span class="bn-badge">Simulated factories</span>', unsafe_allow_html=True)
    st.caption("What a subcontract factory sees on its phone: requests from exporters, a short daily update, and "
               "its own track record. Free for factories. In this demo every factory is a simulated persona.")
    ids: list[str] = []
    oid = st.session_state.get("order_id")
    if oid:
        ids = list(book().requests(oid))  # the factories asked in this order's sourcing round
        if not ids:
            allocs = book().store.allocations(oid)
            if allocs:
                ids = [ln["factory_id"] for ln in allocs[-1]["lines"]]
    if not ids:
        try:
            ids = [p.factory_id for p in personas.load().personas if p.factory_id != "TBD"]
        except Exception:
            ids = []
    ids += [f for f in fprof.load() if f not in ids]  # D31: new entrants with a profile
    if not ids:
        st.info("No factory to show yet. Confirm an order and look at the plan first (switch to an exporter role).")
        return
    fid = st.selectbox("Factory (pseudonymous ID)", ids, key="factory_view_id")
    w = world()
    row = w.factories.loc[w.factories["factory_id"] == fid].iloc[0]
    with st.container(border=True, key="phone"):
        st.markdown(f"**{fid}** · {row['district']} · <span class='bn-badge'>Simulated</span>",
                    unsafe_allow_html=True)
        book().record_persona_choices(persona_file())
        prof = fprof.load().get(fid)
        if prof is not None:
            st.markdown("**My profile** <span class='bn-badge'>Simulated</span>", unsafe_allow_html=True)
            st.caption(prof.owner_background)
            for v in prof.vouches:
                st.caption(f"Vouch: {v['who']}, {v['date']}")
            for v in prof.site_visits:
                st.caption(f"Site visit: {v['date']}, {v['by']}")
            st.caption("Eligible for a trial style: a vouch and a recent site visit." if
                       fprof.eligible_new_entrant(prof) else "Not yet eligible: needs a vouch and a recent site visit.")
        if book().record_shared(fid) is None:  # joining: the factory must choose; there is no silent default
            st.markdown("**Welcome to Bunon. Who may see your record?**")
            st.caption(sv.OrderBook.SHARE_BENEFIT + " Exporters you work with always see the events from their "
                       "own orders. You can change this later.")
            if st.session_state["role"] not in FACTORY_ROLES:
                st.caption("This factory has not chosen yet. Switch to a factory role to choose.")
                return
            j1, j2 = st.columns(2)
            if j1.button("Share with new exporters", key=f"join_share_{fid}", type="primary"):
                book().set_record_sharing(fid, True, st.session_state["role"])
                st.rerun()
            if j2.button("Only exporters I work with", key=f"join_private_{fid}"):
                book().set_record_sharing(fid, False, st.session_state["role"])
                st.rerun()
            return
        st.markdown("**Inbox**")
        msgs = [m for m in book().store.messages(st.session_state.get("order_id"), factory_id=fid)
                if m["direction"] == "in" or m["sent_day"] is not None]  # drafts stay with the exporter
        if not msgs:
            st.caption("No requests yet. A request appears here only after the exporter approves it. "
                       "Nothing is ever sent automatically.")
        for m in msgs:
            st.markdown(f"Day {m['story_day']} · {'↘ from exporter' if m['direction'] == 'out' else '↗ you'}: "
                        f"{m['text']}")
        if oid:
            factory_forms(oid, fid, msgs)
        pr = book().factory_platform_record(fid)
        if pr["orders_asked"]:
            st.markdown("**My record on Bunon** <span class='bn-badge'>Simulated</span>", unsafe_allow_html=True)
            p1, p2 = st.columns(2)
            p1.metric("Requests answered", f"{pr['answered']} of {pr['orders_asked']}")
            p2.metric("On time", "—" if pr["on_time_rate"] is None else f"{pr['on_time_rate']:.0%}")
            p3, p4 = st.columns(2)
            p3.metric("QC pass", "—" if pr["qc_pass_rate"] is None else f"{pr['qc_pass_rate']:.1%}")
            p4.metric("Delays reported", f"{pr['delays_reported']}")
            st.caption("From this demo's orders only (requests, answers, updates, QC on the platform).")
        shared = book().record_shared(fid)
        if st.session_state["role"] in FACTORY_ROLES:
            want = st.toggle("Let exporters I have not worked with see my record", value=bool(shared),
                             key=f"share_{fid}", help=sv.OrderBook.SHARE_BENEFIT)
            if want != shared:
                book().set_record_sharing(fid, want, st.session_state["role"])
                st.rerun()
        st.caption(("Exporters you have not worked with see your record." if shared else
                    "Exporters you have not worked with see: **record not shared**.")
                   + " Exporters you have worked with always see the events from their own orders. Nobody can "
                   "edit, delete or hide single events, you included.")
        st.markdown("**My record** " + SYNTH)
        r = sv.factory_record(history(), fid)
        if r["jobs"]:
            c1, c2 = st.columns(2)
            c1.metric("Jobs done", f"{r['jobs']}")
            c2.metric("On time", f"{r['on_time_rate']:.0%}")
            c3, c4 = st.columns(2)
            c3.metric("Delivered in full", f"{r['full_rate']:.0%}")
            c4.metric("QC pass", f"{r['qc_pass_rate']:.1%}" if r["qc_pass_rate"] is not None else "—")
        else:
            st.caption("No past jobs on record.")
        st.caption("From synthetic history. On the platform, only verified events (offers, deliveries, QC results) "
                   "will count, and you choose what other exporters can see.")


def factory_forms(oid: str, fid: str, msgs: list[dict]) -> None:
    """The factory answers a request and posts its daily update. The numbers are typed by the factory itself,
    so no AI reads them; the exporter still approves everything that follows."""
    req = book().requests(oid).get(fid)
    sent = any(m["kind"] == "request" and m["direction"] == "out" for m in msgs)
    if req is None or not sent:
        return
    is_factory = st.session_state["role"] in FACTORY_ROLES
    offer = next((o for o in book().store.rows("offers", oid) if o["factory_id"] == fid), None)
    if offer is None:
        st.markdown("**Answer the request**")
        if not is_factory:
            st.caption("Switch to a factory role to answer.")
            return
        with st.form(f"answer_{fid}", border=False):
            choice = st.radio("Your answer", ("Accept", "Counter-offer", "Decline"), horizontal=True)
            qty = st.number_input("Pieces you can make", 0, 200_000, int(req["qty"]), step=100)
            late = st.number_input("Days late (0 if on time)", 0, 30, 0)
            note = st.text_input("Message to the exporter (optional)")
            if st.form_submit_button("Send answer", type="primary"):
                dec = {"Accept": "accept", "Counter-offer": "counter", "Decline": "reject"}[choice]
                book().factory_reply(oid, fid, dec, int(qty), int(late), note, st.session_state["role"])
                st.rerun()
        return
    st.caption(f"Your answer: {offer['decision']}" + (f", {offer['qty']:,} pieces" if offer["qty"] else ""))
    if offer["decision"] == "reject":
        return
    st.markdown("**Daily update**")
    if not is_factory:
        st.caption("Switch to a factory role to post an update.")
        return
    with st.form(f"update_{fid}", border=False):
        done = st.number_input("Pieces finished so far", 0, 200_000, 0, step=100)
        late = st.number_input("Days late (0 if on time)", 0, 30, 0, key=f"late_upd_{fid}")
        wc = st.columns(2)
        present = wc[0].number_input("Workers present today", 0, 10_000, 0, key=f"present_{fid}")
        planned = wc[1].number_input("Workers planned", 0, 10_000, 0, key=f"planned_{fid}")
        why = st.text_input("Reason, if late (optional)")
        if st.form_submit_button(f"Post update for day {book().day(oid)}", type="primary"):
            book().factory_update(oid, fid, int(done), int(late), why, st.session_state["role"],
                                  int(present) if planned else None, int(planned) if planned else None)
            st.rerun()
    for row in [a for a in book().store.rows("attributions", oid) if a["factory_id"] == fid and a["human_decision"]]:
        st.markdown(f"**Cause recorded for your delay:** {at.LABELS[row['category']]}")
        if row["disputed_by_factory"]:
            st.caption("You dispute this; the exporter and your record show the dispute.")
            continue
        with st.form(f"dispute_{fid}", border=False):
            why = st.text_input("Why you disagree", key=f"dispute_text_{fid}")
            if st.form_submit_button("Dispute this cause"):
                book().dispute_attribution(oid, row["delay_id"], fid, why, st.session_state["role"])
                st.rerun()


# =============================================================================
# View: show the maths (engine detail; not part of the scripted demo)
# =============================================================================

STEER_EXAMPLES = (
    "Use no more than three factories and keep new factories under 10%.",
    "Don't use F2184 and plan 6 days of slack. Also move the deadline to 27 December.",  # cached; F2184 is a demo candidate
)
_KEY = {"target_p": "target", "planned_slack_days": "slack", "max_factories": "max_f",
        "unproven_cap_pct": "unproven", "max_district_share": "dcap"}


def _apply_steer(accepted: list[dict], instruction: str):
    for a in accepted:
        if a["field"] == "excluded_ids":
            st.session_state["excluded"] = sorted(set(st.session_state["excluded"]) | set(a["value"]))
        else:
            st.session_state[_KEY[a["field"]]] = a["value"]
    book().record_steer(st.session_state.get("order_id"), instruction, accepted, st.session_state["role"])
    st.session_state.pop("steer", None)


def view_maths() -> None:
    st.title("Show the maths")
    prototype_notice()
    args = current_args()
    if args is None:
        st.info("Confirm an order on the order timeline first.")
        return
    s = args[1]
    b = run_plans(*args)
    order, cands, comp, match, rec, ours = b.order, b.cands, b.comp, b.match, b.rec, b.comp["ours"]
    w = world()

    st.header("Who can make it", anchor="funnel")
    rep = report()
    r1 = st.columns(3)
    r1[0].metric("Factories in export", f"{rep['raw_rows']:,}")
    r1[1].metric("Open", f"{rep['open_rows']:,}")
    r1[2].metric("Make T-shirts", f"{rep['tee_capable']:,}")
    r2 = st.columns(3)
    r2[0].metric("RSC or valid BSCI", f"{rep['compliant_tee']:,}")
    r2[1].metric("Spare capacity + deadline OK", f"{len(cands):,}", help=SYNTH)
    r2[2].metric("Proven (≥ 3 past jobs)", f"{sum(c.proven for c in cands):,}", help=SYNTH)
    st.caption("First four counts: real Open Supply Hub data. Last two depend on synthetic capacity and history, "
               "and on compliance still being valid on the deadline.")

    st.header(f"Reliability forecast {SYNTH}", anchor="reliability")
    st.dataframe(pd.DataFrame([{
        "Factory": c.factory_id, "District": c.district,
        "Declared capacity in window": c.window_capacity_declared, "Forecast deliverable": c.window_capacity_risk_adj,
        "P(delivered in full)": round(w.forecasts[c.factory_id].p_full, 2),
        f"P(on time within {s.slack} d)": round(rl.p_on_time(w.forecasts[c.factory_id], s.slack), 2),
        "QC defect rate": f"{w.forecasts[c.factory_id].qc_defect_mean:.1%}",
        "Past jobs": w.forecasts[c.factory_id].n_jobs,
        "Thin history": "yes" if w.forecasts[c.factory_id].thin_history else "",
        "CM price (BDT/pc)": round(c.unit_price_bdt, 1),
        "Workers": c.workers, "In-house printing / knitting / dyeing": c.capability,
    } for c in sorted(cands, key=lp.rank_key)[:15]]), hide_index=True, width="stretch")
    st.caption("Top 15 candidates, ranked as the interviewee does: capacity first, then workers, then capability, "
               "then quality. Thin-history factories get the population prior, so their forecasts are wider.")

    st.header("Plans compared", anchor="plans_compared")
    if not b.feasible:
        st.error("**No feasible plan** under the current settings (see the order timeline).")
        return
    bl, bb = comp["baseline"], comp["baseline_buffered"]
    h = st.columns(3)
    h[0].metric("Naive: declared capacity + lowest price", f"{bl.risk.p_meet_qty:.0%}" if bl.risk else "—",
                help="P(good pieces delivered by the deadline ≥ (1 − tolerance) × subcontracted quantity)")
    h[1].metric(f"Naive + same {rec.buffer_pct:.0%} buffer", f"{bb.risk.p_meet_qty:.0%}" if bb.risk else "—")
    h[2].metric("Bunon recommendation", f"{rec.risk.p_meet_qty:.0%}")
    rows = [plan_row("Naive baseline", bl, cands), plan_row("Naive + same buffer", bb, cands),
            plan_row("Bunon (ours)", rec, cands)]
    if match:
        rows.append(plan_row("Naive, buffer needed to match ours", match, cands))
    st.dataframe(pd.DataFrame(rows), hide_index=True, width="stretch")
    if match:
        st.info(f"To match our {rec.risk.p_meet_qty:.1%}, the naive rule needs a **{match.buffer_pct:.1%}** buffer "
                f"and costs **{bdt(match.plan.cost_total - rec.plan.cost_total)}** more.")
    fr = pd.DataFrame(b.frontier)
    fig = go.Figure()
    fig.add_trace(go.Scatter(x=fr["buffer"], y=fr["ours"], mode="lines+markers", name="Bunon"))
    fig.add_trace(go.Scatter(x=fr["buffer"], y=fr["baseline"], mode="lines+markers", name="Naive + same buffer"))
    fig.add_hline(y=s.target, line_dash="dot", annotation_text=f"target {s.target:.0%}")
    fig.update_layout(height=320, margin=dict(l=10, r=10, t=30, b=10), xaxis_tickformat=".0%", yaxis_tickformat=".0%",
                      xaxis_title="Over-allocation buffer", yaxis_title="P(on time, within tolerance)",
                      title="What the buffer buys", legend=dict(orientation="h", y=1.12),
                      colorway=["#1E3A5F", "#B7791F"])
    st.plotly_chart(fig, width="stretch")
    st.caption(f"Costs: CM price + exporter-supplied material ({C.MATERIAL_COST_BDT_PER_PIECE:.1f} BDT/pc, "
               f"placeholder) + transport + {bdt(C.FIXED_COST_PER_FACTORY_BDT)} per factory. Binding constraints: "
               f"{', '.join(rec.plan.binding_constraints) or 'none'}.")

    st.header("Ask for a change", anchor="steer")
    st.caption("Describe a change in plain language. The LLM may only change the planning settings in the sidebar "
               "(never the deadline, quantity or compliance), every value must be quoted from your words, and "
               "nothing changes until you apply it.")
    ex = st.columns(len(STEER_EXAMPLES))
    for i, e in enumerate(STEER_EXAMPLES):
        if ex[i].button(e, key=f"steer_ex_{i}"):
            st.session_state["steer_text"] = e
    instruction = st.text_input("Instruction", key="steer_text", placeholder="e.g. at most four factories")
    if st.button("Interpret") and instruction.strip():
        with st.spinner("Interpreting…"):
            st.session_state["steer"] = (instruction, ag.steer(instruction, {c.factory_id for c in cands}, LLMClient()))
    if "steer" in st.session_state:
        instr, sr = st.session_state["steer"]
        if sr.meta:
            st.caption(SOURCE_BADGE[sr.meta.source])
        current = {"target_p": s.target, "planned_slack_days": s.slack, "max_factories": s.max_f,
                   "unproven_cap_pct": s.unproven, "max_district_share": s.dcap,
                   "excluded_ids": st.session_state["excluded"] or "none"}
        if sr.accepted:
            st.dataframe(pd.DataFrame([{"Setting": a["label"], "Now": str(current[a["field"]]),
                                        "Proposed": str(a["value"]), "Your words": a["source_span"]}
                                       for a in sr.accepted]), hide_index=True, width="stretch")
            st.button("Apply these changes", type="primary", on_click=_apply_steer, args=(sr.accepted, instr))
        for u in sr.unsupported:
            st.warning(f"Not changed: “{u}”. Only planning settings can be changed here; the deadline, "
                       "quantity and compliance rules are fixed.")
        for r in sr.rejected:
            st.error(f"Not applied: {r}")
        if not (sr.accepted or sr.unsupported or sr.rejected):
            st.info("No change found in the instruction.")
    if current_mode() == "offline":
        st.caption("On the public demo, answers are replayed from a cache: the two example instructions work; other "
                   "wording falls back to the sidebar controls.")
    section_followup(args)


# =============================================================================
# View: the order timeline (the demo)
# =============================================================================

DAYS = sv.DECLINE_DAY
NEWS = json.loads((C.ROOT / "data" / "demo" / "news.json").read_text(encoding="utf-8"))
WHATIF_EXAMPLES = (
    "If the Ashulia stoppage turns severe, what happens to our plan, and what should we do?",
    "Should we stop using F2184 and keep any district under 50%? Compare that with the current plan.",
    "If a nationwide hartal lasts 2 days, can any plan still reach our target?",
)


def section_intake() -> None:
    st.header("Day 0 · Order received", anchor="order")
    st.caption("Paste the buyer's email. The LLM reads it into order terms; each value must come with a "
               "word-for-word quote from the email that states it, and anything that fails the check is left for "
               "you to enter.")
    email = st.text_area("Buyer email", C.DEMO_EMAIL_PATH.read_text(encoding="utf-8"), height=220)
    if st.button("Read the email", type="primary"):
        st.session_state["email_read"] = email
    intake = read_email(st.session_state["email_read"]) if "email_read" in st.session_state else None
    if intake is None:
        return
    if intake.meta:
        st.caption(SOURCE_BADGE[intake.meta.source])
    for issue in intake.issues:
        st.warning(issue)
    if intake.fields:
        icon = {"ok": "✅ found in email", "missing": "— not stated", "rejected": "⚠️ check failed"}
        st.dataframe(pd.DataFrame([{"Field": k, "Value": "" if f.value is None else str(f.value),
                                    "Quote from the email": f.source_span or "", "Check": icon[f.status],
                                    "Note": f.note} for k, f in intake.fields.items()]),
                     hide_index=True, width="stretch")

    def pre(name, default=None):
        f = intake.fields.get(name)
        return f.value if f is not None and f.status == "ok" else default

    if C.DEMO_PROGRAMME:
        sts = pg.load_styles()
        st.markdown(f"**Attached delivery orders: {len(sts)} styles, {sum(s.qty for s in sts):,} pieces.** "
                    "Read in code from the anonymised delivery orders (no AI). Each style goes whole to one factory.")
        st.dataframe(pd.DataFrame([{"Style": s.style_id, "Item": s.item, "Pieces": s.qty,
                                    "Size ranges": ", ".join(s.ranges), "Colours": ", ".join(s.colours)}
                                   for s in sts]), hide_index=True, width="stretch")
    with st.form("confirm_order"):
        st.markdown("**Check and confirm the order.** Blank fields were not verified in the email.")
        a, b, c = st.columns(3)
        total = a.number_input("Order quantity (pieces)", min_value=1, value=pre("total_qty"), step=1000)
        own = b.number_input("Your own capacity in the window (pieces)", min_value=0,
                             value=C.DEMO_OWN_CAPACITY, step=1000, help="Typed by you; never read from the email.")
        deadline = c.date_input("Deadline (fixed)", value=pre("deadline"), min_value=C.AS_OF)
        d, e, f = st.columns(3)
        fob = d.number_input("FOB (USD/piece)", min_value=0.0, value=pre("fob_usd_per_piece"), step=0.05)
        penalty = e.number_input("Late penalty (% of FOB per week)", min_value=0.0,
                                 value=pre("late_penalty_pct_per_week"), step=0.5)
        aql = f.number_input("AQL", min_value=0.0, value=pre("quality_aql"), step=0.5)
        if st.form_submit_button("Confirm order", type="primary"):
            if not total or not deadline:
                st.error("Quantity and deadline are required.")
            elif own >= total:
                st.error("Your own capacity covers the order: nothing to subcontract.")
            elif st.session_state["role"] not in EXPORTER_ROLES:
                st.error("Switch to an exporter role to confirm an order.")
            else:
                order = sv.order_from_intake(intake, total, own, deadline, fob, penalty, aql,
                                             styles=pg.load_styles() if C.DEMO_PROGRAMME else None)
                st.session_state["order_json"] = order.model_dump_json()
                st.session_state["order_id"] = book().confirm_order(
                    order, st.session_state["role"], settings(), intake.meta.source if intake.meta else None,
                    buyer="fictional demo buyer")
                for k in [k for k in st.session_state if k.startswith(("decision_", "replan"))]:
                    del st.session_state[k]
                st.rerun()  # redraw the sidebar with the story clock


@st.cache_data(show_spinner="Pricing a trial style for the new factory…")
def _trial(args: tuple, factory_id: str):
    return sv.trial_style(world(), run_plans(*args), factory_id)


def section_new_entrant(args) -> None:
    """D31: a factory with no history, eligible through a vouch and a recent site visit, may take one trial style
    under the unproven-factory cap. Shown with its price; the plan is not changed automatically."""
    b = run_plans(*args)
    profs = fprof.load()
    for c in sv.new_entrants(b):
        p = profs[c.factory_id]
        with st.container(border=True):
            st.markdown(f"**New entrant: {c.factory_id}** ({c.district}) · no past jobs · "
                        "<span class='bn-badge'>Simulated profile</span>", unsafe_allow_html=True)
            st.caption(f"Owner: {p.owner_background}")
            for v in p.vouches:
                st.caption(f"Vouched for by {v['who']} on {v['date']}: {v['note']}")
            for v in p.site_visits:
                st.caption(f"Site visit on {v['date']} by {v['by']}: {v['findings']}")
            t = _trial(args, c.factory_id)
            if t is None:
                st.caption("Eligible, but no style fits its capacity, minimum batch and the unproven cap.")
                continue
            sid, bp = t
            st.markdown(f"Eligible for **one trial style** under the {b.params.unproven_cap_pct:.0%} unproven-factory "
                        f"cap: giving it **{sid}** gives a chance of {bp.risk.p_meet_qty:.1%} "
                        f"({(bp.risk.p_meet_qty - b.rec.risk.p_meet_qty) * 100:+.1f} pts) and costs "
                        f"{bdt(bp.plan.cost_total - b.rec.plan.cost_total)} more, plus "
                        f"{bdt(op.quality_cost_bdt(bp.risk, b.params) - op.quality_cost_bdt(b.rec.risk, b.params))} "
                        "expected for short pieces. The plan above does not include it; a person decides.")


def show_replan(args, rp, rmemo, cands_late, key: str, what: str, label: str):
    b = run_plans(*args)
    rec, cands, order = b.rec, b.cands, b.order
    n = rp.new
    if n.risk is None:
        no_feasible_replan(what)
        return
    d = st.columns(3)
    d[0].metric("New P(on time, within tolerance)", f"{n.risk.p_meet_qty:.1%}",
                delta=f"{(n.risk.p_meet_qty - rec.risk.p_meet_qty) * 100:+.1f} pts")
    d[1].metric("New cost", bdt_m(n.plan.cost_total), delta=bdt(n.plan.cost_total - rec.plan.cost_total),
                delta_color="inverse")
    d[2].metric("New buffer", f"{max(0, n.plan.total_allocated - n.plan.target_qty) / n.plan.target_qty:.1%}")
    if n.risk.p_meet_qty < b.settings.target:
        st.error(f"The re-plan does not reach the {b.settings.target:.0%} target (best found: {n.risk.p_meet_qty:.1%}). "
                 "The deadline is fixed: escalate to the buyer early, or add capacity outside this plan.")
    declined = rp.reason.startswith(("declined", "rejected", "can supply nothing"))
    st.dataframe(pd.DataFrame([{
        "Factory": x["factory_id"], "Before": x["old_qty"], "After": x["new_qty"], "Change": x["new_qty"] - x["old_qty"],
        "Note": (("declined" if declined else "reply terms locked") if x["factory_id"] == rp.excluded_id else
                 f"new: starts on day {DAYS}" if x["old_qty"] == 0 else "confirmed: locked ≥ before"),
    } for x in rp.diff]), hide_index=True, width="stretch")
    st.subheader("Re-plan memo")
    show_memo(rmemo)
    all_cands = list({c.factory_id: c for c in [*cands, *cands_late]}.values())
    book().propose(st.session_state["order_id"], n, label)
    approval_buttons(key, n, label, f"{what}; {len(n.plan.lines)} factories, P {n.risk.p_meet_qty:.3f}, "
                     f"{bdt(n.plan.cost_total)}", order, all_cands, key)


def section_followup(args) -> None:
    b = run_plans(*args)
    rec, cands, order = b.rec, b.cands, b.order
    oid = st.session_state["order_id"]
    role = st.session_state["role"] if st.session_state["role"] in EXPORTER_ROLES else None
    st.header("What-ifs on the first plan: decline, reply, news", anchor="disruption")
    st.caption("Engine detail, not the order's story: what the first plan would do if its largest factory "
               "declined, if a factory replied with other terms, or if a news event hit. These do not move the "
               "order's story clock.")
    tab_decline, tab_reply, tab_news = st.tabs(["Scripted decline", "Factory reply (English / Bangla / Banglish)",
                                                "News (English / Bangla)"])
    with tab_decline:
        gone = op.largest_line(rec)
        st.write(f"On day {DAYS}, **{gone}**, the factory with the largest allocation, declines. Factories that "
                 "already confirmed keep their quantities (they may be asked for more, never less); new factories "
                 f"can only start now, so they have {DAYS} fewer production days. The deadline does not move.")
        if st.button(f"Simulate: {gone} declines on day {DAYS}", type="primary"):
            st.session_state["replan_for"] = args
        if st.session_state.get("replan_for") == args:
            rp, rmemo, cands_late = _run_safely(run_replan, args, DAYS)
            show_replan(args, rp, rmemo, cands_late, "replan", f"{gone} declined", "Re-plan after decline")

    with tab_reply:
        st.caption("Paste what a factory wrote back. The LLM classifies it as accept / reject / counter and pulls "
                   "out quantity, delay and conditions, each with a word-for-word quote that the code checks. The "
                   "code, not the LLM, settles the final category, and a counter-offer is locked into the re-plan.")
        # D33: the scripted example replies were for the pre-programme factories and are gone; the order's own
        # replies are in the order timeline. Paste any reply here to see how it is read.
        plan_ids = [ln.factory_id for ln in rec.plan.lines]
        planned = {ln.factory_id: ln.qty for ln in rec.plan.lines}
        if st.session_state.get("reply_factory") not in plan_ids:
            st.session_state["reply_factory"] = plan_ids[0]
        fid = st.selectbox("Reply from", plan_ids, key="reply_factory",
                           format_func=lambda f: f"{f} (planned {planned[f]:,} pieces)")
        text = st.text_area("Factory reply", key="reply_text", height=110,
                            placeholder="e.g. Bhai, 12,400 pcs pura parbo na, max 9 hajar dite parbo.")
        if st.button("Read the reply") and text.strip():
            st.session_state["reply_read"] = (text, fid, args)
        if st.session_state.get("reply_read", (None, None, None))[2] == args:
            rtext, rfid, _ = st.session_state["reply_read"]
            res = read_reply(rtext, planned[rfid])
            if res.meta:
                st.caption(SOURCE_BADGE[res.meta.source])
            for note in res.notes:
                st.warning(note)
            if res.decision:
                label = {"accept": "✅ Accept", "reject": "✖ Reject", "counter": "↔ Counter-offer"}[res.decision]
                changed = f" (the LLM said *{res.llm_decision}*)" if res.llm_decision != res.decision else ""
                st.markdown(f"**{rfid}: {label}**{changed}. Quote: “{res.decision_span}”")
                icon = {"ok": "✅ found in reply", "missing": "— not stated", "rejected": "⚠️ check failed"}
                rows = [{"Item": "Quantity (pieces)",
                         "Value": "" if res.quantity.value is None else f"{res.quantity.value:,}",
                         "Quote": res.quantity.source_span or "", "Check": icon[res.quantity.status]},
                        {"Item": "Delay (days)", "Value": "" if res.delay_days.value is None else str(res.delay_days.value),
                         "Quote": res.delay_days.source_span or "", "Check": icon[res.delay_days.status]}]
                # Conditions: show the LLM's English gloss only if it contains no numbers; the quote is the evidence.
                rows += [{"Item": "Condition", "Value": "(see quote)" if literal_numbers(str(c.value)) else c.value,
                          "Quote": c.source_span or "", "Check": icon[c.status]} for c in res.conditions]
                st.dataframe(pd.DataFrame(rows), hide_index=True, width="stretch")
                if res.decision == "accept":
                    st.success("No change to the plan: the factory confirmed the planned quantity.")
                elif st.button("Re-plan with this reply", type="primary"):
                    st.session_state["reply_replan"] = (rtext, rfid, args)
                if st.session_state.get("reply_replan") == (rtext, rfid, args) and res.decision != "accept":
                    qty, delay = sv.reply_terms(res)
                    rp, rmemo, cands_late = _run_safely(run_reply_replan, args, rfid, res.decision, qty, delay, DAYS)
                    show_replan(args, rp, rmemo, cands_late, "reply_replan", f"{rfid} replied ({res.decision})",
                                f"Re-plan after {rfid}'s reply")

    with tab_news:
        st.caption("Paste a headline or short news item (English or Bangla). The LLM names the area, the kind of "
                   "disruption, the duration and a severity label, each with a quote the code checks. **The LLM "
                   "chooses no numbers:** severity is turned into simulation parameters by a fixed table.")
        nx = st.columns(len(NEWS))
        for i, n in enumerate(NEWS):
            if nx[i].button(f"{n['id'].replace('_', ' ')} · {n['language']}", key=f"news_ex_{i}"):
                st.session_state["news_text"] = n["text"]
        ntext = st.text_area("News text", key="news_text", height=90, placeholder="e.g. Workers in Ashulia stopped work…")
        if st.button("Read the news") and ntext.strip():
            st.session_state["news_read"] = (ntext, args)
        if st.session_state.get("news_read", (None, None))[1] == args:
            nres = read_news(st.session_state["news_read"][0])
            if nres.meta:
                st.caption(SOURCE_BADGE[nres.meta.source])
            for note in nres.notes:
                st.warning(note)
            icon = {"ok": "✅ found in text", "missing": "— not stated", "rejected": "⚠️ check failed"}
            st.dataframe(pd.DataFrame([
                {"Item": "Area", "Value": nres.area or "(choose by hand)", "Quote": nres.area_span or ""},
                {"Item": "What happened", "Value": nres.disruption_type or "", "Quote": nres.type_span or ""},
                {"Item": "Duration (days)", "Value": "" if nres.duration.value is None else str(nres.duration.value),
                 "Quote": (nres.duration.source_span or "") + ("" if nres.duration.status == "ok" else f"  [{icon[nres.duration.status]}]")},
                {"Item": "Severity", "Value": nres.severity or "", "Quote": nres.severity_span or ""},
                {"Item": "LLM confidence", "Value": nres.confidence or "", "Quote": ""},
            ]), hide_index=True, width="stretch")
            districts = ["national", "ashulia_savar", "gazipur", "narayanganj", "chattogram", "dhaka_city", "mymensingh"]
            a1, a2 = st.columns(2)
            area = a1.selectbox("Area (check or correct)", districts,
                                index=districts.index(nres.area) if nres.area in districts else 0, key="news_area")
            sev = a2.selectbox("Severity (check or correct)", ["low", "medium", "high"],
                               index=["low", "medium", "high"].index(nres.severity) if nres.severity else 1, key="news_sev")
            dur = nres.duration.value if nres.duration.status == "ok" else None
            ev = op.event_from_severity(area, sev, dur)
            row = C.SEVERITY_TABLE[sev]
            st.caption(f"Fixed table, severity **{sev}**: affected factories deliver {row['fill_mult']:.0%} of planned "
                       f"output, and {row['lost_day_share']:.0%} of the event's "
                       f"{dur if dur is not None else row['default_days']} days"
                       f"{'' if dur is not None else ' (default: no number in the text)'} become delay → "
                       f"**{ev.extra_delay_days} days** late. Placeholder values pending research.")
            if st.button("Assess the impact", type="primary"):
                st.session_state["news_assess"] = (area, sev, dur, args)
            if st.session_state.get("news_assess") == (area, sev, dur, args):
                r = _run_safely(run_news, args, area, sev, dur)
                m1, m2, m3 = st.columns(3)
                m1.metric("Current plan, if this happens", f"{r['current_with_event'].p_meet_qty:.1%}",
                          delta=f"{(r['current_with_event'].p_meet_qty - rec.risk.p_meet_qty) * 100:+.1f} pts")
                new = r["new"]
                m2.metric("Plan made knowing about it", f"{new.risk.p_meet_qty:.1%}" if new.risk else "—")
                if new.risk is not None:
                    m3.metric("Cost of re-planning", bdt(new.plan.cost_total - rec.plan.cost_total))
                st.write("Factories in the current plan that are hit: "
                         + (", ".join(f"**{f}**" for f in r["affected_in_plan"]) or "none"))
                if new.risk is None:
                    no_feasible_replan(f"a {sev} disruption in {area}")
                else:
                    if r["keep_current_is_better"]:
                        st.warning("Keeping the current plan is at least as likely to succeed under this event as any "
                                   "new plan Bunon found. Do not re-plan for this event alone.")
                    if not r["new_target_met"]:
                        st.error(f"Even a plan made knowing about this cannot reach the {b.settings.target:.0%} "
                                 "target. Escalate to the buyer early.")
                    ncands = r["cands"]
                    st.dataframe(pd.DataFrame([plan_row("Current plan (event applied)",
                                                         rec.model_copy(update={"risk": r["current_with_event"]}), cands),
                                                plan_row("Plan made knowing about it", new, ncands)]),
                                 hide_index=True, width="stretch")
                    label = f"Plan for {sev} {area} disruption"
                    book().propose(oid, new, label)
                    approval_buttons("news_replan", new, label, f"news: {sev} {area}; P {new.risk.p_meet_qty:.3f}, "
                                     f"{bdt(new.plan.cost_total)}", order, ncands, "news_replan")


def section_ask(args) -> None:
    with st.container(border=True):
        st.subheader("Ask Bunon", anchor="whatif")
        st.caption("A what-if question about this order. The LLM decides which tools to run (simulate a disruption, "
                   f"solve a new plan with exclusions or caps, compare results), at most {analyst.MAX_TOOL_CALLS} "
                   "calls. The tools do all the numbers; every call is logged below.")
        qx = st.columns(len(WHATIF_EXAMPLES))
        for i, q in enumerate(WHATIF_EXAMPLES):
            if qx[i].button(q, key=f"whatif_ex_{i}"):
                st.session_state["whatif_text"] = q
        question = st.text_input("Question", key="whatif_text", placeholder="e.g. What if Gazipur floods for a week?")
        if st.button("Ask", type="primary") and question.strip():
            st.session_state["whatif"] = (question.strip(), args)
        if st.session_state.get("whatif", (None, None))[1] == args:
            run = _run_safely(run_question, args, st.session_state["whatif"][0])
            badge = {**SOURCE_BADGE, "unavailable": "⚠️ LLM not available for this question"}
            st.caption(badge[run.source] + (f" · {len(run.calls)} tool call(s)" if run.calls else ""))
            for c in run.calls:
                head = (f"Step {c.step} · `{c.call_id}` · **{c.name}**("
                        + ", ".join(f"{k}={json.dumps(v, ensure_ascii=False)}" for k, v in c.args.items()) + ")")
                with st.expander(head + ("" if c.ok else " · ⚠️ rejected"), expanded=False):
                    if c.ok:
                        st.dataframe(pd.DataFrame([{"Fact key": k, "Value": v, "Meaning": run.facts[k].label}
                                                   for k, v in c.facts.items()]), hide_index=True, width="stretch")
                    else:
                        st.error(c.error)
            if run.answer_md:
                st.markdown(run.answer_md)
            if run.errors:
                with st.expander("Checker messages"):
                    st.write(run.errors)
            if run.source == "unavailable":
                st.info(("The live-call limit is used up. " if current_mode() == "live" else
                         "The app is offline and this question is not in the cache. ")
                        + "The three example questions (with default settings) always work.")


def section_timeline() -> None:
    st.header("Timeline", anchor="timeline")
    ev = book().timeline(st.session_state["order_id"])
    st.dataframe(pd.DataFrame([{"Day": e["story_day"], "Date": e["story_date"], "What": e["summary"],
                                "Who (role)": e["actor_role"] or "Bunon", "Kind": e["kind"]} for e in ev]),
                 hide_index=True, width="stretch")
    st.caption("Every step of this order, on the story clock. Recorded by role, never by name; kept for this "
               "browser session only.")
    with st.expander("Decision log (this server)"):
        st.dataframe(dl.read_log(), hide_index=True, width="stretch")
        st.caption("Every confirmation, approval and rejection, with the acting role. On the hosted demo this log "
                   "resets when the server restarts.")


@st.cache_data(show_spinner=False)
def persona_file():
    return personas.load()


def _parse_offer(text: str, qty: int, planned_price: float | None = None):
    return sv.read_reply(text, qty, LLMClient(), planned_price=planned_price)


def _parse_update(text: str, qty: int):
    return sv.read_update(text, qty, LLMClient())


@st.cache_data(show_spinner="Splitting the order over the offers…")
def _split(args: tuple, offers: tuple):
    return sv.split(world(), run_plans(*args), list(offers))


@st.cache_data(show_spinner="Re-forecasting the order from the update…")
def _forecast(args: tuple, offers: tuple, ups: tuple):
    """Forecast from the latest update of every factory that sent one (all taken as certain together). Returns the
    forecasts (furthest behind first), the last rescue day for the order-wide shortfall, and the rescue options
    for the factory furthest behind, scored with every update."""
    v = sv.forecast_view(world(), run_plans(*args), list(offers), list(ups))
    return v.forecasts, (v.last_day, v.last_by), v.options


def _was_approved(oid: str, plan_id: str) -> bool:
    """Approved at some point (a later approval supersedes it, which still counts as approved here)."""
    return any(a["plan_id"] == plan_id and a["status"] in ("approved", "superseded")
               for a in book().store.allocations(oid))


def _role_or_none() -> str | None:
    r = st.session_state["role"]
    return r if r in EXPORTER_ROLES else None


def _simulated_tag(msg: dict) -> str:
    # D33: the developer's stand-in persona text is shown as such (the team chose not to replace it)
    return "simulated · written by the developer" if msg.get("draft_of") == "placeholder" else "simulated"


def section_sourcing(args, oid: str) -> bool:
    """Day 0: request drafts for the plan's factories plus a standby; a human approves before anything goes."""
    b = run_plans(*args)
    st.header("Day 0 · Sourcing round", anchor="sourcing")
    if not book().store.rows("sourcing_rounds", oid):
        with st.spinner("Drafting the requests…"):
            book().draft_round(oid, b, persona_file(), LLMClient())
    drafts = book().draft_round(oid, b, persona_file())
    reqs = book().requests(oid)
    st.caption("Each factory decides whether exporters it has not worked with may see its record; your own "
               "orders' events with it are always yours to see.")
    st.caption("Bunon asks the factories in the plan for their planned pieces, plus the best proven factory "
               "outside the plan as a standby, each in its own language. The LLM writes the words only: every "
               "number is a placeholder filled in from the plan, and a draft that breaks the rule falls back to a "
               "fixed template. Nothing is sent until you approve.")
    st.dataframe(pd.DataFrame([{"Factory": m["factory_id"], "Asked for (pcs)": reqs[m["factory_id"]]["qty"],
                                "Finish by": reqs[m["factory_id"]]["finish_by"], "Language": m["language"],
                                "Draft": m["text"], "Written by": "AI (checked)" if m["draft_of"] == "llm"
                                else "template", "Status": "sent" if m["sent_day"] is not None else "draft",
                                "Record from other exporters": "shared" if book().record_shared(m["factory_id"])
                                is True else "record not shared"}
                               for m in drafts]), hide_index=True, width="stretch")
    if book().round_sent(oid):
        st.success("Requests approved and sent in the app (each factory sees it in its inbox).")
        return True
    if _role_or_none() is None:
        st.info("Switch to an exporter role to approve the requests.")
    elif st.button("Approve and send the requests", type="primary", key="send_requests") or _pressed("send_requests"):
        book().approve_round(oid, st.session_state["role"])
        st.rerun()
    return False


def section_offers(args, oid: str) -> tuple | None:
    """Day 2: simulated factories reply; the LLM reads each reply; the code checks every quote."""
    st.header(f"Day {lp.REPLY_DAY} · Replies and offers", anchor="offers")
    if book().day(oid) < lp.REPLY_DAY:
        if st.button(f"Next: day {lp.REPLY_DAY}, the factories reply", type="primary", key="go_day_replies") \
                or _pressed("go_day_replies"):
            book().advance_to(oid, lp.REPLY_DAY, "factories reply to the sourcing round", _role_or_none())
            st.rerun()
        return None
    reqs = book().requests(oid)
    book().receive(oid, persona_file(), "offer_reply", list(reqs))
    have = {o["factory_id"] for o in book().store.rows("offers", oid)}
    rows = []
    typed = {o.factory_id: o for o in book().offer_terms(oid)}
    for m in [m for m in book().store.messages(oid) if m["direction"] == "in" and m["kind"] == "offer_reply"]:
        if m["draft_of"] == sv.FACTORY_FORM:  # typed by the factory in its app: its own numbers, no AI reading
            o = typed[m["factory_id"]]
            rows.append({"Factory": m["factory_id"], "Reply": m["text"], "Decision": o.decision,
                         "Pieces": "" if o.qty is None else f"{o.qty:,}",
                         "Days late": "" if not o.delay_days else str(o.delay_days), "Conditions (quoted)": "",
                         "Read by": "typed by the factory", "Source": "factory app"})
            continue
        price = next((c.unit_price_bdt for c in run_plans(*args).cands if c.factory_id == m["factory_id"]), None)
        res = llm_once("Reading the replies…", _parse_offer, m["text"], reqs[m["factory_id"]]["qty"], price)
        if m["factory_id"] not in have:
            book().record_offer(oid, m, res)
        qty, delay = sv.reply_terms(res)
        rows.append({"Factory": m["factory_id"], "Reply": m["text"], "Decision": res.decision or "read by hand",
                     "Pieces": "" if qty is None else f"{qty:,}", "Days late": "" if delay is None else str(delay),
                     "Rate (BDT/pc)": f"{res.price.value:g}" if res.price.status == "ok" else "",
                     "Our planned rate": "" if price is None else f"{price:.1f}",
                     "Ship date": f"{res.ship_date.value:%d %b}" if res.ship_date.status == "ok" else "",
                     "Conditions (quoted)": "; ".join(f"“{c.source_span}”" for c in res.conditions if c.status == "ok"),
                     "Read by": SOURCE_BADGE.get(res.meta.source, res.meta.source) if res.meta else "unavailable",
                     "Source": _simulated_tag(m)})
    st.caption("The LLM classifies each reply and pulls out pieces, delay, rate and ship date, each with a quote "
               "the code checks; the code settles the decision (a rate more than "
               f"{C.PRICE_MATCH_TOLERANCE:.0%} above our planned rate makes a yes a counter-offer). A quoted rate "
               "replaces our synthetic rate in the split; a ship date after the asked date counts as a delay.")
    st.dataframe(pd.DataFrame(rows), hide_index=True, width="stretch")
    missing = [f for f in reqs if f not in {r["Factory"] for r in rows}]
    if missing:
        st.caption("No reply yet from: " + ", ".join(missing))
    return tuple(book().offer_terms(oid))


def section_split(args, oid: str, offers: tuple) -> object | None:
    """Day 2: the best split over the factories that said yes; the owner approves it."""
    st.header(f"Day {lp.REPLY_DAY} · The split", anchor="split")
    res, cands = _split(args, offers)
    pt = res.recommended
    if pt.risk is None:
        st.error("**No feasible split.** The factories that said yes cannot cover the order under the current "
                 "limits. Ask more factories or loosen a limit; nothing was sent.")
        return None
    s = run_plans(*args).settings
    m = st.columns(3)
    m[0].metric("Chance of success", f"{pt.risk.p_meet_qty:.1%}")
    m[1].metric("Pieces allocated", f"{pt.plan.total_allocated:,}", f"+{pt.plan.buffer_qty:,} buffer")
    m[2].metric("Total cost", bdt_m(pt.plan.cost_total), help=bdt(pt.plan.cost_total))
    if not res.target_met:
        st.error(f"The factories that said yes cannot reach the {s.target:.0%} target; this is the most likely split.")
    off = {o.factory_id: o for o in offers}
    st.dataframe(pd.DataFrame([{"Factory": ln.factory_id, **_styles_cell(ln), "Pieces": ln.qty,
                                "Offered / asked": off[ln.factory_id].qty or off[ln.factory_id].requested,
                                "Share": f"{ln.share:.0%}"}
                               for ln in pt.plan.lines]), hide_index=True, width="stretch")
    book().propose(oid, pt, "Split from offers")
    approval_buttons("split", pt, "Split from offers", f"{len(pt.plan.lines)} factories, P {pt.risk.p_meet_qty:.3f}, "
                     f"{bdt(pt.plan.cost_total)}", run_plans(*args).order, cands, "split")
    return pt if _was_approved(oid, pt.plan.plan_id) else None


# Story-clock jumps for the pitch (D25): each presses the buttons a presenter would press to reach a checkpoint,
# with the demo's default choices; the approvals are recorded under the current (exporter) role, as with a click.
_TO_DAY2 = ("approve_plan", "send_requests", "go_day_replies")
_TO_DAY12 = _TO_DAY2 + ("approve_split", "go_day_update")
_TO_DAY14 = _TO_DAY12 + ("go_day_update2",)
JUMPS = ((f"Day {lp.REPLY_DAY} · replies", lp.REPLY_DAY, _TO_DAY2),
         (f"Day {lp.UPDATE_DAY} · update", lp.UPDATE_DAY, _TO_DAY12),
         (f"Day {lp.UPDATE_DAY2} · second update", lp.UPDATE_DAY2, _TO_DAY14),
         (f"Day {lp.QC_DAY} · QC", lp.QC_DAY, _TO_DAY12 + ("rescue_move", "approve_rescue", "send_rescue", "go_day_qc")))


def _pressed(key: str) -> bool:
    """True when a story-clock jump presses this button for the presenter."""
    q = st.session_state.get("jump_keys")
    if q and key in q:
        q.remove(key)
        st.session_state["jump_fired"] = True
        return True
    return False


def jump_bar(oid: str) -> None:
    st.session_state["jump_fired"] = False
    if _role_or_none() is None:
        return
    d = book().day(oid)
    ahead = [j for j in JUMPS if j[1] > d]
    if not ahead:
        return
    c = st.columns([2] + [1] * len(ahead))
    c[0].caption("**Jump ahead** (a pitch shortcut): presses the next buttons for you with the demo's default "
                 "choices; every approval is still recorded, under your role.")
    for i, (label, day, keys) in enumerate(ahead):
        if c[i + 1].button(label, key=f"jump_{day}"):
            st.session_state["jump_keys"] = list(keys)
            st.rerun()


def jump_continue() -> None:
    """End of a run: keep going while a jump pressed something; stop when it is done or nothing it waits for is
    on the page."""
    if st.session_state.get("jump_keys") is None:
        return
    if st.session_state.get("jump_fired") and st.session_state["jump_keys"]:
        st.rerun()
    st.session_state.pop("jump_keys", None)


def section_update(args, oid: str, offers: tuple, split_pt) -> tuple | None:
    """Days 12 and 14: daily updates arrive; the code projects each factory from its latest update and re-simulates
    the order with all of them. Updates after a rescue was chosen do not change that forecast."""
    upto = book().rescue_day(oid) or book().day(oid)
    st.header(f"Day {lp.UPDATE_DAY2 if upto >= lp.UPDATE_DAY2 else lp.UPDATE_DAY} · Daily updates and warning",
              anchor="update")
    if book().day(oid) < lp.UPDATE_DAY:
        if st.button(f"Next: day {lp.UPDATE_DAY}, a daily update arrives", type="primary", key="go_day_update") \
                or _pressed("go_day_update"):
            book().advance_to(oid, lp.UPDATE_DAY, "daily updates from the factories", _role_or_none())
            st.rerun()
        return None
    qty = {ln.factory_id: ln.qty for ln in split_pt.plan.lines}
    book().receive(oid, persona_file(), "progress_update", list(qty))
    msgs = [m for m in book().store.messages(oid) if m["direction"] == "in" and m["kind"] == "progress_update"
            and m["factory_id"] in qty and m["story_day"] <= upto]  # factories in the agreed split, up to the rescue
    if not msgs:
        st.info("No updates today.")
        return None
    latest = {}
    for m in msgs:  # the latest message per factory; an earlier update is replaced by a later one
        if m["factory_id"] not in latest or m["story_day"] >= latest[m["factory_id"]]["story_day"]:
            latest[m["factory_id"]] = m
    for m in latest.values():
        _show_update(oid, m, qty)
    _floor_reports(oid, qty, upto)
    # Numbers from the recorded updates only (typed by the factory, or read under the quote rule); an update
    # without a verified piece count is not used.
    ups = tuple(lp.latest_updates([u for u in book().updates(oid) if u.factory_id in qty and u.day <= upto]))
    if not ups:
        return None
    # Forecast as of the day the latest update was sent, so later days do not change an approved rescue.
    fcs, (last, last_by), opts = _forecast(args, offers, ups)
    fc = fcs[0]
    prev = book().previous_p(oid, fc.day)
    for f in fcs:
        book().record_forecast(oid, f, last)
    if len(fcs) > 1:
        st.markdown(f"**{len(fcs)} factories sent updates.** Each is projected from its latest update; the order's "
                    "chance is simulated once with all of them.")
        st.dataframe(pd.DataFrame([{"Factory": f.factory_id, "Planned": f"{f.planned:,}",
                                    "Finished so far": f"{f.pieces_done:,}",
                                    "Output vs daily target": f"{f.output_ratio:.0%}",
                                    "Pieces by its ship-by day": f"{f.projected:,}", "Short": f"{f.shortfall:,}"}
                                   for f in fcs]), hide_index=True, width="stretch")
    k = st.columns(4)
    k[0].metric(f"{fc.factory_id}: pieces by its ship-by day", f"{fc.projected:,}", f"{-fc.shortfall:,} vs plan",
                delta_color="normal")
    k[1].metric("Chance of success", f"{fc.p_after:.1%}", f"{(fc.p_after - fc.p_before) * 100:+.1f} pts")
    if fc.whole_styles:  # D31: the signal is output against the daily target; attendance alongside
        att = (f"{fc.workers_present} of {fc.workers_planned} workers present" if fc.workers_present is not None
               and fc.workers_planned else "attendance not reported")
        k[2].metric(f"{fc.factory_id}: output vs daily target", f"{fc.output_ratio:.0%}", att,
                    delta_color="off", help=f"{fc.rate_seen:,.0f} pieces a day against {fc.rate_plan:,.0f} planned; "
                    f"a warning below {C.OUTPUT_WARN_RATIO:.0%} (placeholder).")
    else:
        k[2].metric("Expected good pieces", f"{fc.expected_good_after:,.0f}", help=f"Needed: {fc.min_good:,}")
    k[3].metric("Last day to rescue", f"day {last}" if last is not None else "—",
                help=f"{book().date_of(last):%d %b %Y}" if last is not None else "No factory outside the plan can "
                     "still make the shortfall in time.")
    level = lp.warning_level(fc, run_plans(*args).settings.target, prev)
    if level == "on track":
        st.success(f"**{fc.factory_id} is on track** for its {fc.planned:,} pieces. No rescue needed." if len(fcs) == 1
                   else f"**All {len(fcs)} factories that sent updates are on track.** No rescue needed.")
        _more_updates(oid)
        return fc, last, opts
    if prev is not None and lp.chance_dropped(fc, prev):
        st.caption(f"The order's chance fell from {prev:.1%} at the previous update to {fc.p_after:.1%} "
                   f"(a warning from a drop of {C.WARN_DROP_PP * 100:.0f} points, a placeholder).")
    mm = [x for x in book().report_mismatches(oid) if x["factory_id"] == fc.factory_id and x["day"] == fc.day]
    if fc.whole_styles:  # D35: the brief box (one decision, at most two bullets, no numbers repeated)
        w = llm_once("Explaining the forecast…", _brief_text, args, offers, ups, any(x["flagged"] for x in mm))
        st.warning(f"**{w.decision}**" + "".join(f"\n- {t}" for t in w.bullets))
        st.caption(f"Level set by code: **{level}**. {SOURCE_BADGE[w.source]}. Written without numbers: they are "
                   "above, from the engine. The manager chooses what to do.")
    else:
        w = llm_once("Explaining the forecast…", _warning_text, args, offers, ups, prev,
                     mm[0]["factory_count"] if mm and fc.reporter == "floor_rep" else None)
        st.warning(w.headline + "\n\n" + w.explanation)
        st.caption(f"Level set by code: **{level}**. "
                   f"{SOURCE_BADGE[w.source]}. Every number comes from the update's figures and the simulation; the "
                   "LLM writes only the words around placeholders, and the manager chooses what to do.")
    _more_updates(oid)
    return fc, last, opts


def _floor_reports(oid: str, qty: dict, upto: int) -> None:
    """D31: the exporter's floor representative posts the day's count from inside the factory. Both reports are
    shown; a difference above the placeholder threshold is flagged; the forecast uses the representative's count."""
    reps = [u for u in book().store.rows("progress_updates", oid)
            if u["reporter"] == "floor_rep" and u["story_day"] <= upto]
    for u in reps:
        st.markdown(f"**{u['factory_id']}** (exporter's floor representative, day {u['story_day']}): “{u['text']}”")
    for mm in [x for x in book().report_mismatches(oid) if x["flagged"] and x["day"] <= upto]:
        st.warning(f"**Reports differ at {mm['factory_id']}** (day {mm['day']}): the factory reports "
                   f"{mm['factory_count']:,} pieces, the floor representative counted {mm['floor_count']:,} "
                   f"({mm['diff_pct']:.0%} apart; flagged above {C.REPORT_MISMATCH_PCT:.0%}, a placeholder). The "
                   "forecast uses the floor representative's count.")
    if st.session_state["role"] != FLOOR_REP_ROLE:
        if not reps:
            st.caption(f"Switch to **Exporter · {FLOOR_REP_ROLE}** to post the day's count from inside a factory.")
        return
    script = _floor_script()
    d = book().day(oid)
    done = {(u["factory_id"], u["story_day"]) for u in reps}
    opts = [f for f in qty if (f, d) not in done]
    if not opts:
        return
    with st.form("floor_report", border=True):
        st.markdown(f"**Floor report for day {d}** (typed by you; no AI reads it)")
        fid = st.selectbox("Factory", opts, key="floor_fid",
                           index=next((i for i, f in enumerate(opts) if (f, d) in script), 0))
        dflt = script.get((fid, d), {})
        c = st.columns(3)
        done_n = c[0].number_input("Pieces counted", 0, 200_000, int(dflt.get("pieces_done", 0)), step=100)
        present = c[1].number_input("Workers present", 0, 10_000, int(dflt.get("workers_present", 0)))
        planned = c[2].number_input("Workers planned", 0, 10_000, int(dflt.get("workers_planned", 0)))
        note = st.text_input("What you saw (optional)", dflt.get("note", ""))
        if st.form_submit_button("Post floor report", type="primary") or _pressed("post_floor_report"):
            book().floor_report(oid, fid, int(done_n), int(present) if planned else None,
                                int(planned) if planned else None, note, FLOOR_REP_ROLE)
            st.rerun()


def _floor_script() -> dict:
    """The demo's scripted floor-representative counts (developer placeholders), as form defaults."""
    p = C.ROOT / "data" / "demo" / "floor_reports.json"
    if not p.exists():
        return {}
    return {(r["factory_id"], r["story_day"]): r for r in json.loads(p.read_text(encoding="utf-8"))["reports"]}


def _more_updates(oid: str) -> None:
    """Before a rescue is chosen, the manager may wait for the next day's updates (day 14 in the demo)."""
    if book().day(oid) >= lp.UPDATE_DAY2 or book().chosen_rescue(oid) is not None:
        return
    if st.button(f"Wait: day {lp.UPDATE_DAY2}, more updates arrive", key="go_day_update2") \
            or _pressed("go_day_update2"):
        book().advance_to(oid, lp.UPDATE_DAY2, "more daily updates from the factories", _role_or_none())
        st.rerun()


def _show_update(oid: str, m: dict, qty: dict) -> None:
    """Show one factory's latest update; a scripted one is read by the AI under the quote rule and recorded."""
    if m["draft_of"] in sv.TYPED_SOURCES:  # typed by the factory, or a confirmed register page: no AI reading
        st.markdown(f"**{m['factory_id']}** (typed in the factory app): “{m['text']}”")
        st.caption("The factory typed these numbers itself, so no AI reading is needed.")
        return
    res = llm_once("Reading the update…", _parse_update, m["text"], qty[m["factory_id"]])
    if not any(u["update_id"] == m["msg_id"] for u in book().store.rows("progress_updates", oid)):
        book().record_update(oid, m, res)
    st.markdown(f"**{m['factory_id']}** ({_simulated_tag(m)}): “{m['text']}”")
    if res.meta:
        st.caption(SOURCE_BADGE[res.meta.source])
    for note in res.notes:
        st.warning(note)
    icon = {"ok": "✅ found in update", "missing": "— not stated", "rejected": "⚠️ check failed"}
    st.dataframe(pd.DataFrame([
        {"Item": "Pieces finished so far", "Value": "" if res.pieces_done.value is None else f"{res.pieces_done.value:,}",
         "Quote": res.pieces_done.source_span or "", "Check": icon[res.pieces_done.status]},
        {"Item": "Days late", "Value": "" if res.delay_days.value is None else str(res.delay_days.value),
         "Quote": res.delay_days.source_span or "", "Check": icon[res.delay_days.status]},
        {"Item": "Reason given", "Value": res.cause.value or "", "Quote": res.cause.source_span or "",
         "Check": icon[res.cause.status]}]), hide_index=True, width="stretch")
    if res.pieces_done.status != "ok":
        st.info(f"{m['factory_id']}'s update states no verified number of finished pieces: ask the factory before "
                "relying on it. It is left out of the forecast.")


def _view(args: tuple, offers: tuple, ups: tuple):
    return sv.forecast_view(world(), run_plans(*args), list(offers), list(ups))


def _warning_text(args: tuple, offers: tuple, ups: tuple, prev, factory_count=None):
    return sv.warning(run_plans(*args), _view(args, offers, ups), list(ups), prev, factory_count, LLMClient())


def _brief_text(args: tuple, offers: tuple, ups: tuple, mismatch: bool):
    return sv.brief(_view(args, offers, ups), mismatch, LLMClient())


def _write_msg(args: tuple, kind: str, extra: int, total: int, lang: str, template: str, styles: tuple = ()):
    return sv.order_message(run_plans(*args).order, kind, extra, total, lang, template, styles, LLMClient())


def _suggest_cause(delay, events: tuple):
    return sv.suggest_cause(delay, list(events), LLMClient())


def section_attribution(oid: str) -> None:
    """Day 12: why is a factory late, for its record (D23). The AI suggests a cause with the factory's own words;
    code rules cut what has no evidence; an exporter role decides; the factory can dispute in its app. Does not
    hold up the rescue."""
    f = world().factories
    delays = book().delays(oid, dict(zip(f["factory_id"], f["district"])))
    if not delays:
        return
    st.subheader("Why is it late? (for the factory's record)", anchor="attribution")
    st.caption("The AI suggests a cause and quotes the factory's own words. It may say **outside event** only "
               "when a news item recorded on this order covers the factory's district (or the whole country) "
               "during production; otherwise at most **unclear**. A person decides, and the factory can dispute.")
    events = book().news_events(oid)
    with st.expander(f"News recorded on this order ({len(events)})"):
        if events:
            st.dataframe(pd.DataFrame([{"Area": e.area, "What": e.kind.replace("_", " "), "Days": f"{e.start_day}–"
                                        f"{e.end_day}", "Words in the news": e.quote} for e in events]),
                         hide_index=True, width="stretch")
        if _role_or_none() is not None:
            pick = st.selectbox("Record a news item (fictional demo items)", [n["id"] for n in NEWS],
                                key="attr_news_pick")
            if st.button("Read and record it", key="attr_news_record"):
                nres = read_news(next(n["text"] for n in NEWS if n["id"] == pick))
                if nres.area and nres.severity:
                    book().record_news(oid, nres.type_span or pick, nres.area, nres.disruption_type or "other",
                                       nres.severity, nres.duration.value if nres.duration.status == "ok" else None,
                                       st.session_state["role"])
                    st.rerun()
                st.warning("The area or severity could not be read with a quote, so it was not recorded.")
    for d in delays:
        match = tuple(book().matching_events(oid, d))
        res = llm_once("Suggesting a cause…", _suggest_cause, d, match)
        fab = book().fabric_evidence(oid, d)   # D45: a stated fabric cause against the challans (code)
        if fab is not None:
            import dataclasses
            cat, notes = at.apply_fabric_rule(res.category, res.notes, fab)
            res = dataclasses.replace(res, category=cat, notes=notes)
        book().record_suggestion(oid, d, res)
        row = book().attribution(oid, d.delay_id)
        st.markdown(f"**{d.factory_id}** reports {d.delay_days} days late" +
                    (f", in its words: “{d.cause_quote}”" if d.cause_quote else ", with no reason given"))
        if res.category:
            ev = f" Evidence: {', '.join(i.split(':')[-1] for i in res.evidence_event_ids)}." if res.evidence_event_ids else ""
            st.info(f"AI suggests: **{at.LABELS[res.category]}**." + ev + (f" {res.explanation}" if res.explanation
                                                                            else ""))
        if fab is not None:
            st.caption(f"Fabric: the factory says “{fab.stated_quote}”. Planned handover: day {fab.needed_day}. "
                       + "; ".join(f"challan {r['challan_no'] or 'no number'} received day {r['story_day']}"
                                   + (f" (as written “{r['date_as_written']}”)" if r.get("date_as_written") else "")
                                   for r in fab.challans) + (". " if fab.challans else "") + fab.summary)
        for n in res.notes:
            st.caption(n)
        if res.meta:
            st.caption(SOURCE_BADGE[res.meta.source] + " Matching recorded events: " + (
                ", ".join(e.event_id.split(":")[-1] for e in match) if match else "none") + ".")
        if row and row["human_decision"]:
            st.success(f"Recorded: **{at.LABELS[row['category']]}** (decided by the {row['human_decision'].lower()})"
                       + (". **The factory disputes this.**" if row["disputed_by_factory"] else "."))
        if _role_or_none() is None:
            st.caption("Switch to an exporter role to decide the cause.")
            continue
        c = st.columns([3, 1])
        cats = list(at.CATEGORIES)
        default = cats.index(row["category"] if row and row["category"] else res.category or "unclear")
        cat = c[0].radio(f"Cause for {d.factory_id}", cats, index=default, horizontal=True,
                         format_func=lambda k: at.LABELS[k], key=f"attr_cat_{d.factory_id}")
        if c[1].button("Record the cause", key=f"attr_decide_{d.factory_id}"):
            try:
                book().decide_attribution(oid, d, cat, st.session_state["role"], [e.event_id for e in match])
                st.rerun()
            except ValueError as e:
                st.error(str(e).capitalize() + ".")


def section_rescue(args, oid: str, fc, opts) -> bool:
    """Day 12: rescue options with their chance and cost; a production manager decides."""
    st.header(f"Day {fc.day} · Rescue", anchor="rescue")
    if fc.order_shortfall <= 0:
        st.caption("No shortfall projected, so nothing to rescue.")
        return True
    b = run_plans(*args)
    st.dataframe(pd.DataFrame([{"Option": o.title, "Chance of success": "" if o.p_after is None else f"{o.p_after:.1%}",
                                "Extra cost": "" if o.cost_delta_bdt is None else bdt(o.cost_delta_bdt),
                                **({"Expected cost of short pieces": "" if o.quality_cost_bdt is None
                                    else bdt(o.quality_cost_bdt),
                                    "Expected total cost": "" if o.quality_cost_bdt is None
                                    else bdt((o.cost_delta_bdt or 0.0) + o.quality_cost_bdt)}
                                   if any(x.quality_cost_bdt is not None for x in opts) else {}),
                                "Details": o.note, "Possible": "yes" if o.allowed else "no"} for o in opts]),
                 hide_index=True, width="stretch")
    chosen = book().chosen_rescue(oid)
    move = next((o for o in opts if o.kind == "move"), None)
    if chosen == "move" and move is not None and move.replan is not None and any(
            a["plan_id"] == move.replan.new.plan.plan_id and a["status"] == "rejected"
            for a in book().store.allocations(oid)):
        st.warning("The move plan was rejected. Choose again.")
        chosen = None
    if chosen is None:
        if _role_or_none() is None:
            st.info("Switch to an exporter role (production manager) to choose.")
            return False
        c = st.columns(len(opts))
        for i, o in enumerate(opts):
            if c[i].button(f"Choose: {o.title}", key=f"rescue_{o.kind}", disabled=not o.allowed) \
                    or (o.allowed and _pressed(f"rescue_{o.kind}")):
                book().choose_rescue(oid, o, st.session_state["role"])
                st.rerun()
        return False
    opt = next(o for o in opts if o.kind == chosen)
    st.success(f"Chosen: **{opt.title}**.")
    if chosen == "surge":
        return _surge_request(oid, fc)
    if chosen != "move":
        return True
    rp = opt.replan
    approval_buttons("rescue", rp.new, "Rescue: move the shortfall", f"{opt.note}; P {rp.new.risk.p_meet_qty:.3f}",
                     b.order, _split(args, tuple(book().offer_terms(oid)))[1] + b.cands, "rescue", po_download=False)
    if not _was_approved(oid, rp.new.plan.plan_id):
        return False
    extra = [(d["factory_id"], d["new_qty"] - d["old_qty"]) for d in rp.diff
             if d["new_qty"] > d["old_qty"] and d["factory_id"] not in fc.projections]
    moved = {d["factory_id"]: tuple(d.get("styles_in", ())) for d in rp.diff}
    lang = {p.factory_id: p.language for p in persona_file().personas}
    sent = {m["factory_id"] for m in book().store.messages(oid) if m["kind"] == "rescue_request"}
    written = {f: llm_once("Drafting the rescue requests…", _write_msg, args, "rescue", n, 0, lang.get(f, "English"),
                           lp.draft_rescue_request(f, n, b.order, lang.get(f, "English"), moved.get(f, ())),
                           moved.get(f, ())) for f, n in extra}
    drafts = [(f, n, written[f].text) for f, n in extra]
    st.dataframe(pd.DataFrame([{"To": f, "Styles": ", ".join(moved.get(f, ())), "Extra pieces": n, "Draft": t,
                                "Written by": "template" if written[f].source == "template" else "AI (checked)",
                                "Status": "sent" if f in sent else "draft"} for f, n, t in drafts]),
                 hide_index=True, width="stretch")
    if all(f in sent for f, _, _ in drafts):
        book().receive(oid, persona_file(), "rescue_reply", [f for f, _, _ in drafts])
        extra_by = dict(extra)
        for m in [m for m in book().store.messages(oid) if m["direction"] == "in" and m["kind"] == "rescue_reply"]:
            res = llm_once("Reading the reply…", _parse_offer, m["text"], extra_by.get(m["factory_id"], 0))
            verdict = {"accept": "✅ accepts", "reject": "✖ declines", "counter": "↔ counters"}.get(res.decision,
                                                                                               "read by hand")
            st.markdown(f"**{m['factory_id']}** {verdict} ({_simulated_tag(m)}): “{m['text']}”")
            if res.decision != "accept":
                st.warning(f"{m['factory_id']} did not simply accept the extra pieces: re-plan before relying on it.")
        return True
    if st.button("Approve and send the rescue requests", type="primary", key="send_rescue") or _pressed("send_rescue"):
        for f, _, t in drafts:
            book().send_message(oid, f, t, st.session_state["role"], f"rescue-{f}-day{book().day(oid)}",
                                draft_of="template" if written[f].source == "template" else "llm")
        book().advance_to(oid, lp.UPDATE_DAY + 1, "rescue requests answered", _role_or_none())
        st.rerun()
    return False


def _surge_request(oid: str, fc) -> bool:
    """Overtime chosen: a template request to the late factory, sent only when a human approves it."""
    extra = lp.surge_pieces(fc)
    lang = {p.factory_id: p.language for p in persona_file().personas}.get(fc.factory_id, "English")
    args = current_args()
    d = llm_once("Drafting the overtime request…", _write_msg, args, "surge", extra, fc.projected + extra, lang,
                 lp.draft_surge_request(fc.factory_id, extra, fc.projected + extra, run_plans(*args).order, lang))
    text = d.text
    sent = any(m["kind"] == "surge_request" for m in book().store.messages(oid))
    st.dataframe(pd.DataFrame([{"To": fc.factory_id, "Extra pieces": extra, "Draft": text,
                                "Written by": "template" if d.source == "template" else "AI (checked)",
                                "Status": "sent" if sent else "draft"}]), hide_index=True, width="stretch")
    if sent:
        st.caption("Sent in the app. The overtime is a placeholder model (research ask 18); the QC pre-fill "
                   "includes the overtime pieces, and the inspector enters what actually arrives.")
        return True
    if _role_or_none() is None:
        st.info("Switch to an exporter role to approve the request.")
    elif st.button("Approve and send the overtime request", type="primary", key="send_surge"):
        book().send_message(oid, fc.factory_id, text, st.session_state["role"],
                            f"surge-{fc.factory_id}-day{book().day(oid)}", kind="surge_request",
                            draft_of="template" if d.source == "template" else "llm")
        st.rerun()
    return False


def section_qc(args, oid: str, fc=None) -> bool:
    """Day 26: goods arrive; the quality inspector records good and rejected pieces."""
    st.header(f"Day {lp.QC_DAY} · Receive and QC", anchor="qc")
    if book().day(oid) < lp.QC_DAY:
        if st.button(f"Next: day {lp.QC_DAY}, goods arrive for inspection", type="primary", key="go_day_qc") \
                or _pressed("go_day_qc"):
            book().advance_to(oid, lp.QC_DAY, "goods arrived (days 24-26) and are inspected", _role_or_none())
            st.rerun()
        return False
    alloc = book().approved_allocation(oid)
    done = {q["factory_id"]: q for q in book().store.rows("qc_records", oid)}
    script = {q.factory_id: q for q in persona_file().qc_script}
    expected = book().expected_pieces(oid, fc)  # approved pieces, capped at the updates' projections, + overtime
    surge = book().chosen_rescue(oid) == "surge" and fc is not None and expected.get(fc.factory_id, 0) > fc.projected
    rows = []
    for ln in alloc["lines"]:
        sc = script.get(ln["factory_id"])
        can_make = expected[ln["factory_id"]]
        received = round(can_make * (sc.delivered_share if sc else 1.0))
        rejected = round(received * (sc.reject_share if sc else 0.0))
        rows.append({"factory_id": ln["factory_id"], "received": received, "rejected": rejected,
                     "lot_rejected": bool(sc.lot_rejected) if sc else False,
                     "day": sc.story_day if sc else lp.QC_DAY, "placeholder": bool(sc and sc.placeholder)})
    st.caption("Pre-filled from the scripted delivery and QC outcome (simulated, placeholder shares); the "
               "inspector checks and records. Only good pieces count."
               + (f" {fc.factory_id}'s row includes the {expected[fc.factory_id] - fc.projected:,} overtime pieces "
                  "it was asked for (a placeholder model, research ask 18)." if surge else ""))
    edited = st.data_editor(pd.DataFrame(rows), hide_index=True, width="stretch", key="qc_editor",
                            disabled=["factory_id", "day", "placeholder"])
    if done:
        st.success(f"QC recorded for {len(done)} factories: {sum(q['good'] for q in done.values()):,} good pieces.")
        return True
    if st.session_state["role"] != "Quality inspector":
        st.info("Switch the role to **Exporter · Quality inspector** to record QC.")
        return False
    if st.button("Record QC", type="primary", key="record_qc"):
        recs = edited.to_dict("records")
        bad = [x["factory_id"] for x in recs if pd.isna(x["received"]) or pd.isna(x["rejected"])
               or not 0 <= int(x["rejected"]) <= int(x["received"])]
        if bad:
            st.error("Check the rows for " + ", ".join(bad) + ": received and rejected are required, and rejected "
                     "must be between 0 and received. Nothing was recorded.")
            return False
        for x in recs:
            book().record_qc(oid, x["factory_id"], int(x["received"]), int(x["rejected"]), bool(x["lot_rejected"]),
                             st.session_state["role"], int(x["day"]))
        st.rerun()
    return False


def section_record(oid: str) -> None:
    st.header("Track record from this order", anchor="record")
    tr = book().track_record(oid)
    st.dataframe(pd.DataFrame([{"Factory": r["factory_id"], "Answered": "yes" if r["answered"] else "no",
                                "Decision": r["decision"], "Delay reported (days)": r["delay_reported_days"],
                                "Delays": r["delays_reported"],
                                "No specific cause given": r["delays_without_cause"],
                                "Same cause again": r["cause_repeats"],
                                "Cause decided": ", ".join(at.LABELS[k] for k in r["delay_causes"])
                                + (" (disputed)" if r["causes_disputed"] else ""),
                                "Delivered on time": "" if r["delivered_on_time"] is None
                                else ("yes" if r["delivered_on_time"] else "no"),
                                "QC pass": "" if r["qc_pass_rate"] is None else f"{r['qc_pass_rate']:.1%}"}
                               for r in tr]), hide_index=True, width="stretch")
    st.caption("Counted only from what happened on the platform in this order (requests, replies, updates, QC), "
               "never from rumours. Delays and their stated causes are counted by code; the AI only reads the "
               "cause with a quote and suggests a category, which a person decides and the factory can dispute. In this demo the factories are simulated.")


def section_payments(oid: str) -> None:
    """The exporter's side of the record: what it owes each factory and whether it paid on time."""
    st.header("Payments: the exporter's record", anchor="payments")
    due = book().amounts_due(oid)
    if not due:
        st.caption("Nothing is due yet: payments follow the recorded QC.")
        return
    st.dataframe(pd.DataFrame([{"Factory": d["factory_id"], "Good pieces": d["good"],
                                "CM (BDT/pc)": round(d["unit_price_bdt"], 1), "Amount (BDT)": round(d["amount_bdt"]),
                                "Due (day)": d["due_day"],
                                "Paid (day)": "" if d["paid_day"] is None else d["paid_day"]} for d in due]),
                 hide_index=True, width="stretch")
    st.caption(f"Amount = good pieces × the agreed CM rate, due {C.PAYMENT_TERM_DAYS} days after delivery "
               "(placeholder term). Factories see whether an exporter pays on time, from these records only.")
    unpaid = [d for d in due if d["paid_day"] is None]
    if unpaid:
        if st.session_state["role"] not in EXPORTER_ROLES:
            st.info("Switch to an exporter role to record a payment.")
        elif st.button(f"Record payment today (day {book().day(oid)}) to {len(unpaid)} factor"
                       f"{'y' if len(unpaid) == 1 else 'ies'}", key="record_payments"):
            for d in unpaid:
                book().record_payment(oid, d["factory_id"], st.session_state["role"])
            st.rerun()
    rec = book().exporter_record(oid)
    if rec["payments"]:
        st.metric("Paid on time", f"{rec['on_time']} of {rec['payments']}")


def view_timeline() -> None:
    st.title("Order timeline")
    prototype_notice()
    section_intake()
    args = current_args()
    if args is None:
        st.info("Read the email and confirm the order to continue.")
        return
    b = run_plans(*args)
    order, cands, rec, s = b.order, b.cands, b.rec, b.settings
    oid = st.session_state["order_id"]
    st.success(f"Order confirmed: **{order.total_qty:,}** pieces, own capacity {order.own_capacity_qty:,} → "
               f"**subcontract {order.subcontract_qty:,}** by {order.deadline:%d %b %Y} (fixed).")
    jump_bar(oid)

    st.header("Day 0 · Plan", anchor="plans")
    if not b.feasible:  # the optimiser found no allocation at all under these limits
        st.error(f"**No feasible plan.** No combination of at most {s.max_f} factor{'y' if s.max_f == 1 else 'ies'} "
                 f"can cover {order.subcontract_qty:,} pieces by the deadline under the current limits (unproven "
                 f"share {s.unproven:.0%}, district share {(s.dcap or 1.0):.0%}, {s.slack} days of slack). Nothing "
                 "was planned or sent.")
        st.info("Loosen a limit in the planning settings (most often: allow more factories or a higher district "
                "share), or escalate to the buyer: the deadline and quantity are fixed.")
        section_timeline()
        return
    book().propose(oid, rec, "Initial plan")
    bl = b.comp["baseline"]
    m = st.columns(3)
    m[0].metric("Chance of success", f"{rec.risk.p_meet_qty:.1%}",
                help=f"P(good pieces by the deadline ≥ {1 - s.tol:.0%} of {order.subcontract_qty:,}). "
                     f"±{rec.risk.p_meet_se:.1%} simulation error.")
    m[1].metric("Pieces allocated", f"{rec.plan.total_allocated:,}", f"+{rec.plan.buffer_qty:,} buffer")
    m[2].metric("Total cost", bdt_m(rec.plan.cost_total), help=bdt(rec.plan.cost_total))
    st.caption(f"For comparison, the naive plan (declared capacity + lowest price, no buffer) has a "
               f"{bl.risk.p_meet_qty:.0%} chance." if bl.risk else "The naive plan found no allocation.")
    if not b.comp["ours"].target_met:
        st.error(f"No plan with a buffer ≤ 25% reaches the {s.target:.0%} target. Showing the most likely plan. "
                 "The deadline is fixed: the options are quantity, target or more slack.")
    by_id = {c.factory_id: c for c in cands}
    st.dataframe(pd.DataFrame([{
        "Factory": ln.factory_id, "District": by_id[ln.factory_id].district, **_styles_cell(ln), "Pieces": ln.qty,
        "Share": f"{ln.share:.0%}", "CM (BDT/pc)": round(ln.unit_price_bdt, 1),
        "Transit (days)": by_id[ln.factory_id].transit_days, "Production days": by_id[ln.factory_id].window_days,
        "Short/late in failed simulations": f"{rec.risk.fail_contribution.get(ln.factory_id, 0):.0%}",
    } for ln in rec.plan.lines]), hide_index=True, width="stretch")
    st.caption("This plan decides whom to ask. The full comparison, reliability forecasts and the buffer curve "
               "are under **Show the maths**.")
    if b.params.styles:
        st.caption(f"Success means every factory ships its styles by its date (lateness cancels the programme). "
                   f"Short pieces and QC rejects are a cost: about {rec.risk.expected_short_pcs:,.0f} pieces short "
                   f"and {rec.risk.expected_reject_pcs:,.0f} rejects expected, "
                   f"{bdt(op.quality_cost_bdt(rec.risk, b.params))} (lost FOB less salvage; placeholders).")
        section_new_entrant(args)
    st.subheader("Decision memo")
    memo = memo_for(*args)
    if memo is None:
        st.error("No feasible plan to explain.")
        return
    show_memo(memo)
    approval_buttons("plan", rec, "Initial plan", f"{len(rec.plan.lines)} factories, {rec.plan.total_allocated:,} "
                     f"pcs, P {rec.risk.p_meet_qty:.3f}, {bdt(rec.plan.cost_total)}", order, cands, "plan")

    if not _was_approved(oid, rec.plan.plan_id) and not book().store.rows("sourcing_rounds", oid):
        st.info("Approve the plan to start the sourcing round.")
    else:
        if section_sourcing(args, oid):
            offers = section_offers(args, oid)
            if offers is not None:
                split_pt = section_split(args, oid, offers)
                if split_pt is not None:
                    upd = section_update(args, oid, offers, split_pt)
                    if upd is not None:
                        section_attribution(oid)
                        fc, _, opts = upd
                        if section_rescue(args, oid, fc, opts) and section_qc(args, oid, fc):
                            section_record(oid)
                            section_payments(oid)
    section_ask(args)
    section_timeline()


# =============================================================================
# Dispatch
# =============================================================================

if view == "Factory app":
    view_factory()
elif view == "Show the maths":
    view_maths()
else:
    view_timeline()
    jump_continue()
st.caption("Data: Open Supply Hub (pseudonymised) + synthetic history, seed 42. LLM: Gemini, answers cached; "
           "every number in a memo is filled in from the optimiser and simulation results.")
