"""Exploratory term frequency. Retrieve public posts in memory and print counts only."""

import html, json, re, subprocess, time
from urllib.parse import urlencode

start, end = 1796083200, 1798329600
tools = ["Claude Code", "Codex", "OpenCode"]


def read(url):
    data = subprocess.check_output(
        ["curl", "--max-time", "40", "-fsSL", "--retry", "2", url]
    )
    time.sleep(0.6)
    return json.loads(data)


def matches(s):
    return [
        q for q in tools if re.search(r"(?<![a-z0-9_])" + q + r"(?![a-z0-9_])", s, re.I)
    ]


def hn(q, a, b):
    url = "https://hn.algolia.com/api/v1/search_by_date?" + urlencode(
        dict(
            query='"' + q + '"',
            tags="comment",
            numericFilters=f"created_at_i>={a},created_at_i<{b}",
            typoTolerance="false",
            queryType="prefixNone",
            restrictSearchableAttributes="comment_text",
            hitsPerPage=1000,
        )
    )
    data = read(url)
    if len(data["hits"]) != data["nbHits"]:
        raise ValueError("Truncated HN results")
    for v in data["hits"]:
        s = html.unescape(re.sub("<[^>]*>", " ", v["comment_text"] or ""))
        if matches(s) and str(v.get("story_id")) not in {"50716605", "50716606"}:
            yield v["objectID"], v["author"], s


def v2(q):
    for page in range(100):
        url = "https://www.sov2ex.com/api/search?" + urlencode(
            dict(q=q, sort="created", size=50, **{"from": 50 * page})
        )
        data = read(url)
        if not data["hits"]:
            return
        for h in data["hits"]:
            v = h["_source"]
            if v["created"] < "2026-12-21":
                return
            if v["created"] >= "2026-12-27":
                continue
            s = (v.get("title") or "") + "\n" + (v.get("content") or "")
            if matches(s):
                yield v["id"], v["member"], s


patterns = {
    "cost": "cost|price|pricing|expensive|cheap|quota|usage limit|rate limit|subscription|billing|token|credit|额度|计费|价格|费用|成本|订阅|便宜|太贵|用量|限额|封顶|烧钱",
    "checks": "test|debug|bug|review|verify|verification|regression|quality|hallucinat|incorrect|mistake|correctness|测试|验收|错误|质量|审查|审阅|审计|验证|幻觉|退化|回归|漏掉|出错",
    "context": "context|memory|memories|compact|handoff|hand-off|session history|conversation history|上下文|记忆|压缩|接力|交接|会话历史|恢复会话|断点|历史记录|接手",
    "setup": "mcp|skill|plugin|config|hook|claude.md|agents.md|setting|设置|配置|插件|技能|工作流",
    "handoff": "handoff|hand-off|resume|resuming|接力|交接|恢复会话|断点|接手|迁移会话|切换工具",
}


def prefix(p):
    return re.compile(
        "|".join(
            ("(?<![a-z0-9_])" if t[0].isascii() else "") + re.escape(t)
            for t in p.split("|")
        ),
        re.I,
    )


def report(source, rows):
    items = list({r[0]: r for r in rows}.values())
    counts = {
        k: sum(bool(prefix(p).search(r[2])) for r in items) for k, p in patterns.items()
    }
    print(source, len(items), len({r[1] for r in items}), counts, flush=True)


mid = start + 13 * 86400
report(
    "HN", (r for q in tools for a, b in [(start, mid), (mid, end)] for r in hn(q, a, b))
)
report("V2EX", (r for q in tools for r in v2(q)))
