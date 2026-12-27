# Choosing the problem

Research log, 2026-12-27. The product question was whether there is an observable, actionable point between **“this run is expensive”** and **“I need to start again.”** We compared session recovery, usage monitoring, verification, and repeated tool work. Evidence of demand is indirect. We have no usage, retention or willingness-to-pay data for this project.

## Public issue screen

Across 20 public projects and four weekly UTC windows from Nov 29 to Dec 26, GitHub returned 26,521 total issue matches before sampling. For each project-week we inspected the 50 newest results, kept at most 25 from accounts typed User and excluded pull requests. Those accounts may still be automated. This yielded 1,540 titles and 1,525 after deduplication by URL or normalized title within repository. Empty and low-volume windows contribute fewer rows. We counted overlapping English and Chinese title matches. 712 titles matched none of the categories.

| Topic | Coding (482) | Assistants (448) | Knowledge (203) | Workflows (392) | Total |
|---|---:|---:|---:|---:|---:|
| Continuity or history | 88 | 50 | 9 | 13 | 160 |
| Tool integrations | 61 | 53 | 9 | 33 | 156 |
| Files or media | 14 | 28 | 22 | 50 | 114 |
| Search or evidence | 9 | 30 | 16 | 40 | 95 |
| Cost or usage | 29 | 12 | 2 | 7 | 50 |

These counts are **term matches**. For example, “restore usage limits” also triggers a continuity term. Searches for session can include authentication and server sessions. Most projects receive unequal traffic, the sample skews toward the latest part of each week and repositories have different issue policies. Do not extrapolate to market share or rank unmet needs from these counts alone.

[Sample URLs and tags](issue-tags.csv) · [Exact rules](topics.json) · [Projects and selection](collect.py) · [Analysis](audit.py). Run `node tools/verify-sample.mjs` from the checkout for a snapshot check. To obtain a fresh snapshot, copy the three research scripts and topics.json to an empty directory, run `python3 collect.py` with GitHub CLI configured, then `python3 audit.py`. Retry any missing windows. Remote indexes change. The repository omits raw titles, author identities and issue bodies.

## Independent community screen

[Query code](community.py) searches three specific tool names, Claude Code, Codex and OpenCode. HN covers Dec 1–26 UTC in two 13-day windows, excluding the two hiring threads in the script. V2EX uses Dec 21–26 date strings from the Sov2ex index, first posts only. After deduplication by object ID:

| Sample | Accounts | Cost or tokens | Testing or quality | Context | Setup | Narrow handoff terms |
|---|---:|---:|---:|---:|---:|---:|
| 2,354 Hacker News comments | 1,748 | 610 | 433 | 200 | 345 | 24 |
| 166 V2EX topics | 155 | 94 | 68 | 32 | 82 | 9 |

Comments overlap across categories. Term prefixes have false matches. Promotional posts and positive opinions are included. The two communities have different sampling windows. Examples include [needing raw results for handoffs](https://news.ycombinator.com/item?id=50994542), [manual context transfer](https://news.ycombinator.com/item?id=50741332), [an existing solution](https://news.ycombinator.com/item?id=51006500) and [extra work during agent tests](https://www.v2ex.com/t/1267664).

## Direct observations and alternatives

| Input | Consequence for product scope |
|---|---|
| [OpenCode #68563](https://github.com/anomalyco/opencode/issues/68563) reports 23 compactions and zero edits | Show repeated observations across a segment boundary |
| [Codex #69466](https://github.com/openai/codex/issues/69466) distinguishes cumulative snapshots from distinct updates | Count usage separately and avoid equating cached input with a bill |
| [Claude Code #118879](https://github.com/anthropics/claude-code/issues/118879) is explicitly a model-authored report of a long run | Treat it as a lead, not a verified bill |
| [ccusage](https://github.com/ccusage/ccusage) and [Usage Monitor](https://github.com/Maciek-roboblog/Claude-Code-Usage-Monitor) already report consumption | Focus on what happened at each call |
| [Omnilogue](https://github.com/jhlee0409/omnilogue) and [Entire](https://github.com/entireio/cli) organize sessions or checkpoints | Use explicit imports and a short handoff instead of building another archive |
| [Loopbuster](https://github.com/liuchunwei732-cmyk/loopbuster) provides runtime guards | Expose a replayable control experiment and separate detection from intervention |

## Research and limits

[Self-Induced Livelock in LLM Agent Harnesses](https://arxiv.org/abs/2612.29384) reproduces compaction loops with scripted controls in six harnesses. Its experiment and monitor differ from ours. [SWE-Shift](https://arxiv.org/abs/2610.32196) motivates respecting changed evidence. [Red-Teaming the Grader](https://arxiv.org/abs/2612.25276) motivates publishing baseline and counterexamples. We make no claim of reproducing their results or inventing loop detection.

General consumers have different jobs. In the September 2026 personal message data from [OpenAI Signals](https://openai.com/signals/data-download/), practical guidance, writing and information seeking together account for about 69.7% of messages. [Pew](https://www.pewresearch.org/internet/2026/06/17/americans-and-ai-2026-chatbots-smart-devices-and-views-on-impact/) surveyed 5,119 US adults. [Anthropic](https://www.anthropic.com/features/81k-interviews) reports unreliability as a concern in 27% of 80,508 voluntary interviews. Those sources do not establish demand for an agent trace viewer. The narrower use case won because it offers observable events, a reversible intervention, public evaluation data and a negative control. See [the experiment](../benchmark.md).
