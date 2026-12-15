"""The read-only MCP server (bunon_mcp.py): each tool called directly, against the pinned demo numbers, and the four tools
listed and one called over stdio."""
from __future__ import annotations

import asyncio
import json
import os
import sys
from pathlib import Path

import pytest

pytest.importorskip("mcp")
ROOT = Path(__file__).resolve().parents[1]
TOOLS = ["get_factory_status", "get_plan_summary", "get_rescue_options", "list_styles"]


@pytest.fixture(scope="module")
def srv():
    """The server module. Importing it forces local storage in os.environ, so the environment is put back for the other
    tests. Any use of the LLM client or of an order store fails."""
    old = dict(os.environ)
    mp = pytest.MonkeyPatch()
    try:
        import bunon_mcp
    finally:
        os.environ.clear()
        os.environ.update(old)

    def refuse(*a, **k):
        raise AssertionError("the MCP server must not use the LLM or open an order store")
    from bunon.llm import LLMClient
    from bunon.store import Store
    mp.setattr(LLMClient, "__init__", refuse)
    mp.setattr(Store, "__init__", refuse)
    yield bunon_mcp
    mp.undo()


def test_list_styles(srv):
    r = srv.list_styles()
    assert r["total_pieces"] == 16_800 == sum(s["quantity_pieces"] for s in r["styles"])
    assert {s["style"]: s["factory_id"] for s in r["styles"]} == {
        **dict.fromkeys(["S01", "S02", "S04", "S05", "S08", "S10"], "F0288"),
        **dict.fromkeys(["S03", "S06", "S07", "S09"], "F1558")}


def test_plan_summary(srv):
    r = srv.get_plan_summary()
    ours, naive = r["bunon_plan"], r["naive_plan"]
    assert (ours["on_time_chance_pct"], naive["on_time_chance_pct"]) == (92.1, 90.0)
    assert (ours["cash_cost_bdt"], ours["short_piece_cost_bdt"]) == (1_765_173, 233_571)
    assert (naive["cash_cost_bdt"], naive["short_piece_cost_bdt"]) == (1_618_480, 459_502)
    assert ours["total_expected_cost_bdt"] == 1_998_744


def test_factory_status_on_day_12(srv):
    r = srv.get_factory_status("F1558", 12)
    assert r["status"] == "behind target" and round(r["output_vs_daily_target_pct"]) == 64
    assert (r["pieces_done"], r["projected_pieces"], r["short_pieces"]) == (1_800, 5_400, 1_320)
    assert r["order_on_time_chance_pct"] == 95.6
    f = r["floor_representative"]
    assert (f["factory_count"], f["floor_count"], f["flagged"]) == (1_800, 1_600, True)
    assert round(f["difference_pct"]) == 11
    assert f["projection_from_floor_count"]["pieces_done"] == 1_600


def test_factory_status_before_and_after_an_update(srv):
    assert srv.get_factory_status("F1558", 11)["status"] == "no update yet"
    assert srv.get_factory_status("F0288", 12)["status"] == "no update yet"
    r = srv.get_factory_status("F0288", 14)
    assert (r["projected_pieces"], r["short_pieces"], r["floor_representative"]) == (6_240, 3_840, None)


def test_rescue_options_on_day_12(srv):
    r = srv.get_rescue_options(12)
    assert (r["late_factory_id"], r["last_rescue_day"], r["last_rescue_day_passed"]) == ("F1558", 12, False)
    assert r["factory_that_can_help"] == "F2829"
    o = {x["option"]: x for x in r["options"]}
    move = o["move"]
    assert move["available"] and move["details"] == "S07, S09 to F2829 (+3,300 pcs)"
    assert (move["on_time_chance_pct"], move["extra_cost_bdt"], move["short_piece_cost_bdt"]) == (91.8, 31_376, 196_816)
    assert o["accept_shortfall"]["short_piece_cost_bdt"] == 541_303
    assert o["split_running"]["available"] is False


def test_rescue_options_before_the_update_and_after_the_last_rescue_day(srv):
    assert srv.get_rescue_options(5)["options"] == []
    for day in (13, 14):
        r = srv.get_rescue_options(day)
        assert r["last_rescue_day_passed"] is True
        assert next(x for x in r["options"] if x["option"] == "move")["available"] is False


def test_wrong_inputs_are_refused_with_a_reason(srv):
    with pytest.raises(ValueError, match="F0288, F1558"):
        srv.get_factory_status("F9999", 12)
    for day in (-1, 29):
        with pytest.raises(ValueError, match="between 0"):
            srv.get_rescue_options(day)


def test_every_tool_returns_plain_json(srv):
    for r in (srv.list_styles(), srv.get_plan_summary(), srv.get_factory_status("F1558", 12), srv.get_rescue_options(12)):
        assert json.loads(json.dumps(r, allow_nan=False)) == r


def test_stdio_lists_the_four_tools_and_answers_a_call():
    from mcp import ClientSession, StdioServerParameters
    from mcp.client.stdio import stdio_client

    async def run():
        params = StdioServerParameters(command=sys.executable, args=[str(ROOT / "bunon_mcp.py")])
        async with stdio_client(params) as (r, w), ClientSession(r, w) as s:
            await s.initialize()
            tools = (await s.list_tools()).tools
            return tools, await s.call_tool("get_plan_summary", {})

    tools, res = asyncio.run(asyncio.wait_for(run(), 180))
    assert sorted(t.name for t in tools) == TOOLS and all(t.description for t in tools)
    assert not res.isError
    assert json.loads(res.content[0].text)["bunon_plan"]["on_time_chance_pct"] == 92.1
