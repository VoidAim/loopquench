# What changes when we check the result?

A retrospective test of the default detector against the same detector ignoring the returned text. Snapshot collected 2026-12-27 from [Nebius SWE-agent trajectories](https://huggingface.co/datasets/nebius/SWE-agent-trajectories), train split, dataset revision observed [68195a1](https://huggingface.co/datasets/nebius/SWE-agent-trajectories/tree/68195a1450865274106246d0d0296a1d6807b88e). The rows endpoint serves the current dataset. Block digests are recorded to detect drift.

## Sampling

An initial 400 traces, 50 each at offsets 0, 500, …, 3,500, covered just 31 tasks. Before evaluating the next batch we fixed 40 disjoint blocks of 25 rows starting at 4,000 + 1,900 × k for k from 0 to 39. The 1,000 evaluation rows are disjoint by index, not guaranteed disjoint by issue or repository. No model fitting was performed. Data contains 86 distinct issue IDs and multiple attempts per issue. This is a systematic sample of one older dataset, not a random sample of current agents.

We used 3 consecutive repetitions and periods 1–8 for both detectors. Both require observed results and share identical eligibility and reset rules. Command-only ignores output equality. The second requires identical normalized results and error state as well. Recorded target labels are used only after detection.

## Counts

All 1,000 rows parsed. We found 25,783 calls, including one unmatched terminal action per row. Those actions cannot form a match. 189 traces have a positive target and 811 a negative one.

| Variant | All flagged | Positive target | Negative target | First alert before last paired call |
|---|---:|---:|---:|---:|
| Command only | 103 / 1,000 (10.3%) | 9 / 189 (4.76%) | 94 / 811 (11.59%) | 102 |
| Command + result | 55 / 1,000 (5.5%) | 1 / 189 (0.53%) | 54 / 811 (6.66%) | 53 |

All signals occurred before the final unpaired action. Only the last column excludes signals exactly at the last observed result. Public [row indices, step counts and raw response digests](research/benchmark.json) give the first alert as `[row index, first call flagged, total calls, target]`. No third-party code or transcript is executed.

## Inspect counterexamples

- **15420**. Consecutive scroll commands show different text. Checking output suppresses this command-only signal.
- **76207**. Identical responses recur at calls 15–144. The dataset still marks the task as resolved. An automatic stop would have prevented the recorded ending.
- **4006**. A three-action pattern first triggers at call 54. Compound shell commands include edits. Heuristic tool categories cannot establish what actually changed. The optional native read hook would not act on a shell command.

The [online viewer](https://voidaim.github.io/loopquench/) includes masked projections of those rows. The projections preserve event order, tool class, equality IDs, normalized output length and target. They exclude source text, conversations and patches. Attribution goes to [Nebius](https://huggingface.co/datasets/nebius/SWE-agent-trajectories) under the [dataset license](https://creativecommons.org/licenses/by/4.0/). The MIT license covers LoopQuench code.

## Reproduce

Requires Python 3.9+, curl, Node 22+ and approximately 70 MB of downloads. The service may rate limit a batch. Re-run after the limit expires to continue missing blocks. Keep downloaded data outside the source tree.

```sh
python3 tools/download.py /tmp/lq-rows
node tools/benchmark.mjs /tmp/lq-rows > /tmp/lq-result.json
node tools/examples.mjs /tmp/lq-rows > /tmp/lq-replays.json
node tools/rehearse.mjs
node tools/interop.mjs
```

Compare the result with the included JSON. An API serialization change can affect digest fields. Check offsets and row contents before comparing results. The last two commands perform a scripted intervention and a separate format check against pinned public [Claude Replay](https://github.com/es617/claude-replay) and [Entire](https://github.com/entireio/cli) fixtures.

**Limits.** There are no labels for waste. Flagged successes cannot be interpreted as false positives, and unflagged failures cannot be interpreted as missed loops. Holding a lower number of unsuccessful runs for review may be a drawback. This experiment does not show that stopping would improve quality, runtime or expense. The hook has a narrower action policy than either retrospective detector.
