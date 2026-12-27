"""Snapshot public issue metadata for a bounded, non-random demand audit."""

import datetime as dt
import json
from pathlib import Path
import subprocess
import time

SECTORS = {
    "coding": [
        "anthropics/claude-code",
        "openai/codex",
        "anomalyco/opencode",
        "cline/cline",
        "google-gemini/gemini-cli",
    ],
    "assistants": [
        "open-webui/open-webui",
        "lobehub/lobehub",
        "CherryHQ/cherry-studio",
        "Mintplex-Labs/anything-llm",
        "openclaw/openclaw",
    ],
    "knowledge": [
        "lfnovo/open-notebook",
        "khoj-ai/khoj",
        "toeverything/AFFiNE",
        "usememos/memos",
        "karakeep-app/karakeep",
    ],
    "workflows": [
        "n8n-io/n8n",
        "langgenius/dify",
        "FlowiseAI/Flowise",
        "infiniflow/ragflow",
        "Comfy-Org/ComfyUI",
    ],
}


def batches():
    for week in range(4):
        day = dt.date(2026, 11, 29) + dt.timedelta(days=week * 7)
        for sector, repos in SECTORS.items():
            for repo in repos:
                q = f"is:issue repo:{repo} created:{day}..{day + dt.timedelta(days=6)}"
                yield (
                    sector,
                    repo,
                    q,
                    Path("raw") / (repo.replace("/", "_") + "-" + str(week) + ".json"),
                )


if __name__ == "__main__":
    Path("raw").mkdir(exist_ok=True)
    for sector, repo, q, f in batches():
        if f.exists():
            continue
        cmd = [
            "gh",
            "api",
            "-X",
            "GET",
            "search/issues",
            "-f",
            "q=" + q,
            "-f",
            "sort=created",
            "-f",
            "order=desc",
            "-f",
            "per_page=50",
        ]
        p = subprocess.run(cmd, capture_output=True)
        if p.returncode:
            print("ERROR", q, p.stderr.decode()[:180], flush=True)
        else:
            data = json.loads(p.stdout)
            rows = [
                dict(
                    id=o["html_url"],
                    title=o["title"],
                    reactions=o["reactions"]["total_count"],
                    comments=o["comments"],
                    state=o["state"],
                    date=o["created_at"],
                )
                for o in data["items"]
                if o.get("user")
                and o["user"]["type"] == "User"
                and not o["user"]["login"].endswith("[bot]")
            ][:25]
            f.write_text(
                json.dumps(
                    dict(
                        sector=sector,
                        repo=repo,
                        q=q,
                        total=data["total_count"],
                        incomplete=data["incomplete_results"],
                        rows=rows,
                    ),
                    ensure_ascii=False,
                )
            )
            print(f, len(rows), data["total_count"], flush=True)
        time.sleep(2.15)
