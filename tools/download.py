"""Fetch evaluation rows as inert data. Never execute any trajectory content."""

import argparse
import concurrent.futures
import json
from pathlib import Path
import subprocess

parser = argparse.ArgumentParser()
parser.add_argument("out", type=Path)
args = parser.parse_args()
args.out.mkdir(exist_ok=True, parents=True)


def download(i):
    offset = 4000 + i * 1900
    path = args.out / f"{offset}.json"
    if path.exists():
        return
    url = f"https://datasets-server.huggingface.co/rows?dataset=nebius%2FSWE-agent-trajectories&config=default&split=train&offset={offset}&length=25"
    data = subprocess.check_output(
        ["curl", "-fsSL", "--max-time", "45", "--retry", "3", url]
    )
    parsed = json.loads(data)
    if len(parsed["rows"]) != 25 or any(
        x["truncated_cells"] or x["row_idx"] != offset + j
        for j, x in enumerate(parsed["rows"])
    ):
        raise ValueError(f"incomplete rows at {offset}")
    path.write_bytes(data)


with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
    list(pool.map(download, range(40)))
