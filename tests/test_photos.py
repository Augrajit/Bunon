"""D43: photos of a handwritten production register page or a fabric challan, read by the AI into fields a person
confirms. Uses a stand-in AI (no network); the real model is called only with a declared paid key."""
from __future__ import annotations

import base64
import json
import os
from datetime import date
from pathlib import Path

import pytest

from bunon import config as C
from bunon import decisions as dl
from bunon import photos as ph
from bunon.llm import LLMClient

pytestmark = pytest.mark.skipif(not C.PUBLIC_DB.exists(), reason="run `python -m bunon.data_gen` first")
F = lambda v, w=None, c="high": {"value": v, "as_written": w if w is not None else v, "confidence": c}  # noqa: E731

REGISTER = {"date": F("15/01/27"), "factory_name": F("Rupali Knit Ltd"), "line": F("L-3"),
            "workers_present": F("42", "42 jon", "medium"), "workers_planned": F("60"),
            "pieces_done": F("1800", "১৮০০", "low"), "notes": F("2 line e operator kom"),
            "rows": [{"line": F("L-3"), "pieces": F("900")}, {"line": F("L-4"), "pieces": F("850")}]}
CHALLAN = {"date": F("05/01/27"), "challan_no": F("CH-118"),
           "rows": [{"style": F("S03"), "colour": F("White"), "rolls": F("6"), "kg": F("150.5")},
                    {"style": F("S99"), "colour": F("Pink"), "rolls": F("2"), "kg": F("200")}],
           "total_rolls": F("8"), "total_kg": F("350")}


class FakeVision:
    name, model = "fake", "fake-vision-1"

    def __init__(self):
        self.calls = 0

    def generate_json(self, prompt, schema):
        raise AssertionError("text call not expected")

    def generate_json_with_images(self, prompt, schema, images):
        self.calls += 1
        return json.dumps(REGISTER if "REGISTER" in prompt else CHALLAN)


def test_photo_fields_are_checked_by_code(tmp_path):
    c = LLMClient(provider=FakeVision(), mode="live", cache_dir=tmp_path)
    ctx = ph.PhotoContext(date(2027, 1, 3), date(2027, 1, 31), {"F1558": 1500}, {"S03": (1500, ("WHITE",), 160.0)})
    r = ph.read_photo("register", b"\xff\xd8reg", "image/jpeg", ctx, "F1558", c)
    f = {x.name: x for x in r.fields}
    assert f["date"].value == "2027-01-15" and f["pieces_done"].value == 1800  # Bangla digits as written
    assert any("above the 1,500 pieces" in m for m in f["pieces_done"].checks)
    assert any("add up to 1,750" in m for m in f["pieces_done"].checks)
    assert f["pieces_done"].attention and f["pieces_done"].ai_estimate == "low"
    assert not f["workers_planned"].attention
    ch = ph.read_photo("challan", b"\xff\xd8ch", "image/jpeg", ctx, None, c)
    rows = [{x.name: x for x in row} for row in ch.rows]
    assert rows[0]["style"].value == "S03" and not rows[0]["colour"].checks  # White is a colour of S03
    assert any("not a style" in m for m in rows[1]["style"].checks)
    assert any("kg a roll is outside" in m for m in rows[1]["kg"].checks)  # 100 kg a roll
    tk = {x.name: x for x in ch.fields}["total_kg"]
    assert tk.value == 350.0 and any("add up to 350.5, not 350.0" in m for m in tk.checks)  # 150.5 + 200


def test_totals_that_do_not_add_up_are_flagged(tmp_path):
    fs = [ph.FieldOut("total_kg", "Total kg", "float", value=300.0)]
    rows = [[ph.FieldOut("style", "Style", "text", value="S03"), ph.FieldOut("kg", "Kg", "float", value=150.5)]]
    ph.check_challan(fs, rows, None)
    assert any("add up to 150.5, not 300.0" in m for m in fs[0].checks)


def test_a_value_not_in_its_as_written_text_is_flagged():
    f = ph.parse_value(ph.FieldOut("pieces_done", "Pieces", "int", as_written="1,600"), "1800", check_written=True)
    assert f.value == 1800 and any("not what the paper says" in m for m in f.checks)
    bad = ph.parse_value(ph.FieldOut("kg", "Kg", "float"), "about a lot")
    assert bad.blocking and bad.value is None


def test_photos_never_go_to_the_ai_without_a_paid_key(tmp_path, monkeypatch):
    monkeypatch.delenv(C.GEMINI_PAID_ENV, raising=False)
    monkeypatch.setattr("bunon.llm._load_dotenv", lambda *a, **k: None)
    r = ph.read_photo("register", b"\xff\xd8x", "image/jpeg", None, None, LLMClient(mode="live", cache_dir=tmp_path))
    assert r.source == "disabled" and all(f.value is None for f in r.fields)
    assert not list(tmp_path.glob("*.json"))


def test_the_cache_keys_on_the_photo_and_stores_no_image(tmp_path):
    p = FakeVision()
    c = LLMClient(provider=p, mode="live", cache_dir=tmp_path)
    ph.read_photo("register", b"\xff\xd8same", "image/jpeg", None, None, c)
    offline = LLMClient(mode="offline", cache_dir=tmp_path, provider_name=p.name, model=p.model)
    again = ph.read_photo("register", b"\xff\xd8same", "image/jpeg", None, None, offline)
    assert again.source == "cache" and p.calls == 1
    entry = json.loads(next(tmp_path.glob("*.json")).read_text(encoding="utf-8"))
    assert entry["images_sha256"] and "\xff\xd8same" not in json.dumps(entry)


# --- through the API: read, confirm, save --------------------------------------------------------------------------

@pytest.fixture(scope="module")
def api(tmp_path_factory):
    d = tmp_path_factory.mktemp("photos")
    keys = ("BUNON_STORE_DIR", dl.LOG_DB_ENV, "BUNON_API_WARM", C.LLM_MODE_ENV, "BUNON_API_WAIT")
    old = {k: os.environ.get(k) for k in keys}
    os.environ.update({"BUNON_STORE_DIR": str(d / "s"), dl.LOG_DB_ENV: str(d / "d.db"), "BUNON_API_WARM": "0",
                       C.LLM_MODE_ENV: "offline", "BUNON_API_WAIT": "900"})
    from fastapi.testclient import TestClient
    from api.main import ENGINE, app
    ENGINE.wait_s = 900.0
    with TestClient(app) as c:
        yield c
    for k, v in old.items():
        os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v)


@pytest.fixture(scope="module")
def order(api):
    from tests.test_api import EXPORTER, PM, Visitor
    v = Visitor(api)
    oid = v.confirm()
    v.to_day12(oid)
    return v, oid, EXPORTER, PM


def test_a_photo_is_read_for_confirmation_and_never_saved(api, order, monkeypatch, tmp_path):
    v, oid, EXPORTER, PM = order
    fake = FakeVision()
    monkeypatch.setattr("api.main.LLMClient", lambda: LLMClient(provider=fake, mode="live", cache_dir=tmp_path))
    img = base64.b64encode(b"\xff\xd8register-page").decode()
    j = v("post", f"/orders/{oid}/photos", EXPORTER, json={"kind": "register", "factory_id": "F1558",
                                                             "image_base64": img, "mime": "image/jpeg"})
    assert j["status"] == "done" and j["source"] == "live"
    f = {x["name"]: x for x in j["fields"]}
    assert f["pieces_done"]["value"] == 1800 and f["pieces_done"]["ai_estimate"] == "low" and f["pieces_done"]["attention"]
    assert len(j["rows"]) == 2
    monkeypatch.undo()
    u = v("get", f"/orders/{oid}/updates")
    assert not any(x["text"].startswith("Register page") for x in u["updates"])  # reading saved nothing


def test_photo_reading_is_disabled_without_a_paid_key(api, order, monkeypatch):
    v, oid, EXPORTER, PM = order
    monkeypatch.setenv(C.LLM_MODE_ENV, "live")
    monkeypatch.delenv(C.GEMINI_PAID_ENV, raising=False)
    monkeypatch.setattr("bunon.llm._load_dotenv", lambda *a, **k: None)
    j = v("post", f"/orders/{oid}/photos", EXPORTER, json={"kind": "challan", "image_base64": base64.b64encode(b"x").decode(),
                                                             "mime": "image/jpeg"})
    assert j["status"] == "disabled" and "not enabled on this server" in j["message"]
    assert api.get("/meta").json()["photo_reading"] is False


def test_a_confirmed_register_page_becomes_the_factorys_update(api, order):
    v, oid, EXPORTER, PM = order
    body = {"factory_id": "F1558", "date": "2027-01-15", "pieces_done": 1750, "workers_present": 42,
            "workers_planned": 60, "line": "L-3, L-4", "notes": "2 line e operator kom", "photo_sha256": "ab" * 32}
    v("post", f"/orders/{oid}/register-update", "Factory owner", ok=403, json=body)
    v("post", f"/orders/{oid}/register-update", EXPORTER, ok=409, json={**body, "date": "2027-02-20"})  # after today
    v("post", f"/orders/{oid}/register-update", EXPORTER, json=body)
    v("post", f"/orders/{oid}/register-update", EXPORTER, ok=409, json=body)  # once per factory and day
    u = v("get", f"/orders/{oid}/updates")
    assert any(x["text"].startswith("Register page (L-3, L-4): 1,750 pieces") for x in u["updates"])
    kinds = [e["kind"] for e in v("get", f"/orders/{oid}/timeline")]
    assert "register_confirmed" in kinds


def test_fabric_received_against_the_booking(api, order):
    v, oid, EXPORTER, PM = order
    before = {r["style"]: r for r in v("get", f"/orders/{oid}/fabric")["rows"]}
    assert set(before) == {f"S{i:02d}" for i in range(1, 11)} and all(r["status"] == "not received" for r in before.values())
    s03 = before["S03"]
    v("post", f"/orders/{oid}/fabric-receipts", "Factory owner", ok=403,
      json={"factory_id": s03["factory_id"], "date": "2027-01-04", "rows": [{"style": "S03", "kg": 10}]})
    v("post", f"/orders/{oid}/fabric-receipts", EXPORTER, json={
        "factory_id": s03["factory_id"], "date": "2027-01-04", "challan_no": "CH-1",
        "rows": [{"style": "S03", "colour": "White", "rolls": 3, "kg": round(s03["booked_kg"] / 2, 1)}]})
    after = {r["style"]: r for r in v("get", f"/orders/{oid}/fabric")["rows"]}
    assert after["S03"]["status"].startswith("short by") and after["S03"]["rolls"] == 3
    v("post", f"/orders/{oid}/fabric-receipts", EXPORTER, json={
        "factory_id": s03["factory_id"], "date": "2027-01-14", "rows": [{"style": "S03", "kg": s03["booked_kg"]}]})
    late = {r["style"]: r for r in v("get", f"/orders/{oid}/fabric")["rows"]}["S03"]
    assert "above the booking" in late["status"] and "received after day 2" in late["status"]


def test_demo_photos_are_only_files_in_the_demo_folder(api):
    assert api.get("/demo/photos/..%2F..%2F.env").status_code == 404
    assert api.get("/demo/photos/nothing.jpg").status_code == 404
    assert isinstance(api.get("/demo/photos").json(), list)
