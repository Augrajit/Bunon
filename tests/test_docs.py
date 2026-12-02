"""Delivery orders read at intake (SPEC.md D44, DOCS_PROPOSAL §b, §c): the quote rule on document text, the paid-key
gate for uploads, text-layer PDFs only, the code's cross-checks (S01's 0.1 kg/dzn), and the styles into the order."""
from __future__ import annotations

import base64
import json
import os

import pytest

from bunon import config as C
from bunon import decisions as dl
from bunon import doccheck as dc
from bunon import docread as dr
from bunon import textnum as tn
from bunon.llm import LLMClient


def test_textnum_reads_leading_points_and_never_reads_size_labels_as_dates():
    assert tn.states_number(".1 KG", 0.1) and tn.states_number("1.40 KG", 1.4) and tn.states_number("2%", 2)
    assert not tn.states_number("v.1", 0.1)
    assert tn.dates_in("4/6X 5/6 10/12 14/16 4-02 5/6-02 6X-02") == []


def _offline():
    return LLMClient(mode="offline")


def test_every_demo_order_replays_offline_and_s01s_rate_is_flagged():
    docs = []
    for n in dr.demo_docs():
        r = dr.read_text(n, dr.demo_text(n), demo=True, client=_offline())
        assert r.source == "cache", f"{n}: re-warm the document cache (see HANDOFF D44)"
        assert r.field("style").value == n[:3] and r.field("qty").status == "ok"
        docs.append(dc.from_reading(r))
    assert len(docs) == 10
    rate = [f for f in dc.check_all(docs) if f.kind == "fabric_rate"]
    assert [(f.style, f.left.value, f.left.quote, f.right.value) for f in rate] == [("S01", "0.1 kg/dzn", ".1 KG", "1 kg/dzn")]
    assert "median of 1 kg/dzn" in rate[0].note and "10× too small" in rate[0].note
    # the header quantities and size lines agree in every demo order; ship dates are missing in all ten
    found = dc.check_all(docs)
    assert not [f for f in found if f.kind in ("size_total", "pack_total")]
    missing = [f for f in found if f.kind == "missing"]
    assert len(missing) == 10 and all("Ship date" in f.left.label for f in missing)
    assert found[0].kind == "fabric_rate"   # numbers first


def test_a_value_its_quote_does_not_state_is_left_empty():
    text = dr.demo_text("S01.txt")
    out = dr.DocLLM(style=dr.TQ(value="S01", quote="S01"), item=dr.TQ(), qty=dr.NQ(value=1902, quote="1,920"),
                    po_numbers=dr.TQ(value="7000000001", quote="not in the document"), factory=dr.TQ(value="FACTORY A", quote="FACTORY A"),
                    factory_address=dr.TQ(), order_date=dr.TQ(), ship_date=dr.TQ(value="2027-01-31", quote="FACTORY A"),
                    cancel_date=dr.TQ(), packs=[], trims=[],
                    rows=[dr.RowLLM(po="7000000001", range="4/6X", colour="PINK", size="5/6", qty=210,
                                    quote="7000000001                 PACK 4                            4/6X   PINK                 5/6")],
                    fabric=[dr.FabricLLM(colour="PINK", range="4/6X", rate_kg_per_dozen=1.0, rate_quote=".1 KG", waste_pct=2)])
    fields, tables, issues = dr.validate(text, out)
    got = {f.name: (f.value, f.status) for f in fields}
    assert got["style"] == ("S01", "ok") and got["qty"] == (None, "rejected") and got["po_numbers"] == (None, "rejected")
    assert got["ship_date"] == (None, "rejected") and got["item"] == (None, "missing")
    row = tables["rows"][0]
    assert row.values["size"] == "5/6" and row.values["qty"] is None and row.rejected == ["qty"]
    assert tables["fabric"][0].values["rate_kg_per_dozen"] is None   # ".1 KG" does not state 1.0
    assert issues


def test_within_document_checks_show_both_values():
    d = dc.Doc("x", {"style": ("S99", "S99"), "qty": (1000, "1,000"), "ship_date": ("2027-01-31", "31/01/2027"),
                     "factory": ("FACTORY A", "FACTORY A"), "factory_address": (None, None)},
               {"rows": [{"values": {"range": "7/16", "colour": "PINK", "qty": 600}, "quote": "r1"},
                         {"values": {"range": "7/16", "colour": "PINK", "qty": 300}, "quote": "r2"}],
                "packs": [{"values": {"units": 900}, "quote": "PACK 1 · PINK · 900 units"}],
                "fabric": [{"values": {"colour": "PINK", "range": "7/16", "rate_kg_per_dozen": 1.4, "waste_pct": 2,
                                       "net_kg": 100, "booking_kg": 110}, "quote": "TOP FABRIC PINK 7/16 1.40 KG 2% 100 KG 110 KG"}]})
    f = {x.kind: x for x in dc.check_document(d)}
    assert (f["size_total"].left.value, f["size_total"].left.quote, f["size_total"].right.value) == ("1,000", "1,000", "900")
    assert f["pack_total"].right.value == "900"
    assert f["fabric_net"].left.value == "100 kg" and f["fabric_net"].right.value == "105 kg"   # 900 / 12 x 1.40
    assert f["fabric_booking"].right.value == "102 kg"                                          # 100 x 1.02
    assert f["missing"].left.label == "Factory address / contact"
    assert f["missing"].title == "Not stated on the delivery order: factory address / contact"
    # a value the person corrected keeps no quote from the document
    d.tables["fabric"][0].update(typed=["net_kg"])
    f = {x.kind: x for x in dc.check_document(d)}
    assert f["fabric_net"].left.quote is None and f["fabric_net"].right.quote == "TOP FABRIC PINK 7/16 1.40 KG 2% 100 KG 110 KG"


class Recorder:
    name, model, calls = "rec", "rec-1", 0

    def generate_json(self, prompt, schema):
        Recorder.calls += 1
        raise AssertionError("an uploaded document must not reach the AI without a paid key")


def test_uploads_need_a_paid_key_but_demo_orders_do_not(tmp_path, monkeypatch):
    monkeypatch.delenv(C.GEMINI_PAID_ENV, raising=False)
    client = LLMClient(mode="live", cache_dir=tmp_path, provider=Recorder(), budget_path=tmp_path / "budget.json")
    r = dr.read_text("upload", dr.demo_text("S02.txt") + "\nedited", demo=False, client=client)
    assert r.source == "disabled" and Recorder.calls == 0 and "paid" in r.issues[0]
    # the same text as a demo order would go to the AI (the stand-in refuses, so the call is counted, then fails)
    with pytest.raises(AssertionError):
        dr.read_text("S02.txt", dr.demo_text("S02.txt") + "\nedited", demo=True, client=client)
    assert Recorder.calls == 1


def _pdf(text: str | None) -> bytes:
    """A one-page PDF; with text=None it has no text layer (like a scan)."""
    stream = (f"BT /F1 10 Tf 20 800 Td ({text}) Tj ET" if text else "").encode()
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R "
            b"/Resources << /Font << /F1 5 0 R >> >> >>",
            b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream",
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    out, offs = b"%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        offs.append(len(out))
        out += b"%d 0 obj\n" % i + o + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1) + b"".join(b"%010d 00000 n \n" % o for o in offs)
    return out + b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, xref)


def test_only_pdfs_with_a_text_layer_are_read():
    line = "DELIVERY ORDER Style S77 Qty 1,200 " * 8
    assert "S77" in dr.pdf_text(_pdf(line))
    with pytest.raises(dr.NoTextLayer):
        dr.pdf_text(_pdf(None))
    with pytest.raises(ValueError):
        dr.pdf_text(b"GIF89a not a pdf")


# --- through the API --------------------------------------------------------------------------------------------------

pytestmark_api = pytest.mark.skipif(not C.PUBLIC_DB.exists(), reason="run `python -m bunon.data_gen` first")


@pytest.fixture(scope="module")
def api(tmp_path_factory):
    d = tmp_path_factory.mktemp("docs")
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


@pytestmark_api
def test_read_check_and_confirm_styles_through_the_api(api):
    from tests.test_api import EXPORTER, Visitor
    v = Visitor(api)
    assert [d["name"] for d in api.get("/demo/docs").json()] == [f"S{i:02d}.txt" for i in range(1, 11)]
    v("post", "/intake/documents", json={"demo": "S01.txt"}, ok=400)          # a role is needed
    v("post", "/intake/documents", EXPORTER, json={"demo": "../secret.txt"}, ok=404)
    jobs = [v("post", "/intake/documents", EXPORTER, json={"demo": f"S{i:02d}.txt"}) for i in range(1, 11)]
    assert all(j["status"] == "done" and j["source"] == "cache" for j in jobs)
    assert v("get", f"/intake/documents/{jobs[0]['job_id']}")["name"] == "S01.txt"
    found = v("post", "/intake/documents/check",
              json={"docs": [{"name": j["name"], "fields": j["fields"], "tables": j["tables"]} for j in jobs]})
    rate = [f for f in found if f["kind"] == "fabric_rate"]
    assert len(rate) == 1 and rate[0]["left"]["quote"] == ".1 KG" and rate[0]["right"]["quote"] == "1 KG"
    # a PDF without a text layer is refused before any AI; uploads are not read without a paid key
    v("post", "/intake/documents", EXPORTER, json={"pdf_base64": base64.b64encode(_pdf(None)).decode()}, ok=422)
    # the confirmed styles go into the order (here two of them)
    fv = lambda j, k: next(f["value"] for f in j["fields"] if f["name"] == k)  # noqa: E731
    styles = [{"style_id": fv(j, "style"), "item": fv(j, "item"), "qty": fv(j, "qty"),
               "rows": [{"range": r["values"]["range"], "colour": r["values"]["colour"], "qty": r["values"]["qty"]}
                        for r in j["tables"]["rows"]]} for j in jobs[:2]]
    email = api.get("/demo/email").json()["text"]
    p = v("post", "/intake/parse", json={"text": email})["prefill"]
    o = v("post", "/orders", EXPORTER, json={"email": email, "total_qty": p["total_qty"], "own_capacity_qty": 0,
                                             "deadline": p["deadline"], "styles": styles})
    assert o["styles"] == 2 and o["subcontract_qty"] == sum(s["qty"] for s in styles)
    v("post", "/orders", EXPORTER, json={"email": email, "total_qty": p["total_qty"], "own_capacity_qty": 0,
                                         "deadline": p["deadline"], "styles": styles + styles[:1]}, ok=422)


def test_accuracy_harness_scores_against_a_typed_key(tmp_path):
    from bunon import doc_eval as de
    key = {"S01.txt": {"type": "delivery_order",
                       "fields": {"style": "S01", "qty": 1920, "ship_date": None, "factory": "FACTORY B"},  # 1 wrong
                       "rows": [{"po": "7000000001", "colour": "PINK", "size": "5/6", "range": "4/6X", "qty": 120},
                                {"po": "7000000009", "colour": "PINK", "size": "4", "qty": 120}],          # not on the doc
                       "fabric": [{"colour": "PINK", "range": "4/6X", "rate_kg_per_dozen": 0.1, "net_kg": 3}]}}
    res = de.evaluate(key)
    assert res["per_doc"]["S01.txt"] == (17 - 1 - 4, 17)   # the factory, and all four values of the line not on the doc
    assert res["per_field"]["header.factory"] == [0, 1] and res["per_field"]["fabric.rate_kg_per_dozen"] == [1, 1]
    assert res["per_type"]["rate"] == [1, 1] and res["per_kind"]["delivery_order"][1] == 17
    assert 0 < res["recall"] < res["precision"] <= 1
    q = de.quote_report()
    assert sum(q["emptied"].values()) == 0 and sum(q["kept"].values()) > 1400   # D45: the coordinate-based text
    path = tmp_path / "key.json"
    path.write_text(json.dumps(key), encoding="utf-8")
    assert de.main(["--key", str(path)]) == 0


def test_layout_text_keeps_each_row_on_its_own_line():
    from bunon import pdftext
    # a name drawn a fraction of a point off its values stays with them; the next row stays apart
    lines = pdftext.page_lines([(421.7, 31, "SEWING THREAD"), (421.9, 251, "— M / PC"), (421.7, 525, "— CONE"),
                                (407.5, 31, "CARE LABEL"), (407.5, 251, "1 PCS/unit"), (436.0, 31, "ITEM")])
    assert lines[0].split() == ["ITEM"]
    assert lines[1].split()[:2] == ["SEWING", "THREAD"] and "— CONE" in lines[1] and "PCS/unit" not in lines[1]
    assert lines[2].split() == ["CARE", "LABEL", "1", "PCS/unit"]
    assert "ﬁ" not in pdftext.layout_text(_pdf("DELIVERY ORDER " * 20 + "proﬁle"))
