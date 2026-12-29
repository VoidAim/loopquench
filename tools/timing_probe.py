"""Run fresh failing Python tests, then ask the local LoopQuench CLI what repeated."""

import argparse
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

CLI = Path(__file__).resolve().parents[1] / "bin" / "loopquench.mjs"
SCENARIO = """import os
import time
import unittest

class Cart(unittest.TestCase):
    def test_total(self):
        time.sleep(float(os.environ["DELAY"]))
        self.assertEqual(50, int(os.environ["ACTUAL"]))
"""


def failure(folder, args, index, actual=51):
    # Vary actual elapsed time without editing the runner output. The test
    # data enter through the environment so the visible command stays fixed.
    result = subprocess.run(
        [sys.executable, "-m", *args],
        check=False,
        cwd=folder,
        env={
            **os.environ,
            "PYTEST_ADDOPTS": "",
            "PYTEST_DISABLE_PLUGIN_AUTOLOAD": "1",
            "PYTHONDONTWRITEBYTECODE": "1",
            "ACTUAL": str(actual),
            "DELAY": str(0.04 * (index + 1)),
        },
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        timeout=30,
    )
    if result.returncode != 1 or "AssertionError" not in result.stdout:
        raise RuntimeError(
            "Expected one assertion failure. Check the Python installation."
        )
    return {
        "type": "tool",
        "tool": "Bash",
        "input": {"command": "python -m " + " ".join(args)},
        "output": result.stdout,
        "error": True,
    }


def inspect(folder, rows, *, timing, expected):
    path = folder / "session.jsonl"
    path.write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf-8")
    command = ["node", str(CLI), "check", str(path), "--strict", "--json"]
    if timing:
        command.append("--ignore-test-timing")
    p = subprocess.run(command, check=False, capture_output=True, text=True, timeout=10)
    if p.returncode != int(bool(expected)):
        raise RuntimeError(
            f"Unexpected CLI exit {p.returncode}. Check the runner format."
        )
    report = json.loads(p.stdout)
    if report["alerts"] != expected or "AssertionError" in p.stdout:
        raise RuntimeError("Unexpected detection or raw error in shared report.")
    return report


def probe(args):
    with tempfile.TemporaryDirectory() as root:
        folder = Path(root)
        (folder / "test_cart.py").write_text(SCENARIO, encoding="utf-8")
        rows = [failure(folder, args, i) for i in range(5)]
        exact = inspect(folder, rows, timing=False, expected=[])
        hit = {
            "type": "cycle",
            "first": 1,
            "at": 3,
            "last": 5,
            "period": 1,
            "match": "test-timing",
        }
        extra = inspect(folder, rows, timing=True, expected=[hit])
        if exact["steps"] != extra["steps"]:
            raise RuntimeError("The original evidence changed.")
        # Keep all five calls, but make the middle of the run show a
        # different actual value. Neither side has three consecutive matches.
        rows[2] = failure(folder, args, 2, actual=53)
        inspect(folder, rows, timing=True, expected=[])
        print(f"{' '.join(args)} | exact 0 | timing 1 at call 3 | changed value 0")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--pytest", action="store_true", help="also run installed pytest"
    )
    options = parser.parse_args()
    probe(["unittest"])
    if options.pytest:
        for flags in (["-q"], []):
            probe(["pytest", "--color=no", "--tb=short", *flags])
