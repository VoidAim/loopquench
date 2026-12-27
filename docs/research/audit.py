"""Screen public titles only. Keyword counts overlap and do not measure complaint rates."""

from collect import batches, SECTORS
import re, json, collections, unicodedata
from pathlib import Path


def key(t):
    return re.sub(r"[\W_]+", "", unicodedata.normalize("NFKC", t).casefold())


def dataset():
    topics = json.loads(Path("topics.json").read_text())
    seen = set()
    rows = []
    totals = collections.Counter()
    for sector, repo, q, f in batches():
        if not f.exists():
            print("MISSING", q)
            continue
        d = json.loads(f.read_text())
        if d["incomplete"]:
            print("INCOMPLETE", q)
        totals["windows"] += 1
        totals["API_total"] += d["total"]
        totals["sample"] += len(d["rows"])
        for r in d["rows"]:
            k = (repo, key(r["title"]))
            if k in seen or r["id"] in seen:
                continue
            seen.update((k, r["id"]))
            tags = [
                tag
                for tag, pattern in topics.items()
                if re.search(pattern, r["title"], re.I)
            ]
            rows.append(dict(**r, repo=repo, sector=sector, tags=tags))
    print(totals, len(rows), "untagged", sum(not r["tags"] for r in rows))
    for sector in SECTORS:
        print(sector, len([r for r in rows if r["sector"] == sector]))
    for tag in topics:
        sample = [r for r in rows if tag in r["tags"]]
        print(
            tag,
            len(sample),
            len(set(r["repo"] for r in sample)),
            *[sum(r["sector"] == s for r in sample) for s in SECTORS],
            sum(r["reactions"] for r in sample),
        )
    return rows


if __name__ == "__main__":
    rows = dataset()
    Path("sample.json").write_text(json.dumps(rows, ensure_ascii=False))
