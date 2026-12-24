"""The start-up helper asks the real first example (SPEC.md D53); the browser sweep and run_local use it end to end."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_the_warmed_question_is_the_first_example_everywhere():
    from api.main import WHATIF_EXAMPLES
    from tools.warm_ask import EXAMPLE
    assert EXAMPLE == WHATIF_EXAMPLES[0]
    assert EXAMPLE in (ROOT / "frontend/src/app/screens/Chat.tsx").read_text(encoding="utf-8")


def test_both_start_scripts_warm_it():
    for name in ("run_local.sh", "run_local.bat"):
        assert re.search(r"warm_ask\.py", (ROOT / name).read_text(encoding="utf-8")), name
