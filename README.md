# LoopQuench

**Is your agent making progress, or reading the same files again?**

Find the first repeated sequence in a local trace. Compare the actual results, revisit a context reset, and test a stopping rule before it touches a live task.

[Open the trace lab](https://voidaim.github.io/loopquench/) · [Download offline HTML](https://github.com/VoidAim/loopquench/releases/latest/download/loopquench.html) · [中文](https://github.com/VoidAim/loopquench/blob/main/README.zh-CN.md) · [1,000-trace study](https://github.com/VoidAim/loopquench/blob/main/docs/benchmark.md) · [Why we built it](https://github.com/VoidAim/loopquench/blob/main/docs/research/README.md)

[![The replay links a repeated two-call cycle to its individual observations.](https://raw.githubusercontent.com/VoidAim/loopquench/main/docs/replay.png)](https://voidaim.github.io/loopquench/)

## Try to fool the detector

Open [Timed test failures](https://voidaim.github.io/loopquench/#test-timing). The same assertion fails five times. The timer changes from 0.015s to 0.013s on call 3, so the default rule finds no cycle. Turn on **Ignore test timing**. The first finding now appears at call 3. Click the numbered calls and reveal the original output to check the difference.

Try these other cases without an account or API key.

1. Choose **Checkout loop**. Click the repeated sequence at call 12, then inspect calls 7, 9 and 11. Same request, same result. **Hotspots** ranks the repeated output.
2. Choose **#15420**. The agent keeps scrolling. The command stays the same and the text changes. An argument-only rule fires. The default rule stays quiet.
3. Choose **#76207**. One observation repeats through call 144, yet the agent resolves its task. This is why the default is observation.
4. Drop your own JSONL. Compare two attempts, test thresholds in **Rule lab** and edit a **Restart brief**. Review raw evidence locally before sharing anything.

The four shop and timing samples are synthetic. The three numbered replays use public data. The downloaded HTML works offline. Browser storage is opt-in.

## Terminal

Node.js 22+ runs the CLI with zero runtime dependencies.

```sh
git clone https://github.com/VoidAim/loopquench.git
cd loopquench
node bin/loopquench.mjs demo
node bin/loopquench.mjs check examples/timed-tests.jsonl
node bin/loopquench.mjs check examples/timed-tests.jsonl --ignore-test-timing
node bin/loopquench.mjs compare examples/reads.jsonl examples/progress.jsonl
node tools/rehearse.mjs
```

The second check reports one cycle spanning calls 1–5. It ignores only elapsed seconds in [recognized failed unittest or pytest summaries](https://github.com/VoidAim/loopquench/blob/main/docs/formats.md#test-timing). Change an assertion, a failure count or a command on call 3 and the sample no longer matches. The option also works in `compare` and `watch`. It never changes `hook` or `ReadGuard` decisions.

To install the CLI, download the [release archive](https://github.com/VoidAim/loopquench/releases/latest) and run `npm install -g ./loopquench-0.2.0.tgz`. Review [supported formats](https://github.com/VoidAim/loopquench/blob/main/docs/formats.md) and [privacy](https://github.com/VoidAim/loopquench/blob/main/SECURITY.md) before choosing a transcript.

```sh
loopquench check run.jsonl --repeats 3 --period 8 --budget 100
loopquench check run.jsonl --brief > restart.md
loopquench check run.jsonl --json --strict > receipt.json
loopquench watch run.jsonl
```

- **check** and **compare** summarize by default. Add `--strict` for exit 1 on a finding or 2 on incomplete input. Invalid arguments and unreadable inputs exit 2.
- **watch** emits JSON snapshots for changes to complete lines. It follows a single file and never stops a process.
- **hook** can decline an upcoming Claude Code `Read` only when a matching pending call and an uninterrupted series of completed native reads are visible. Missing or delayed evidence produces no decision. [Installation and caveats](https://github.com/VoidAim/loopquench/blob/main/docs/guard.md).

## Intervene inside an agent

In the source checkout, save this as `example.mjs` next to `README.md` and run `node example.mjs`. In a separate project with a `README.md`, install the downloaded archive locally first with `npm install ./loopquench-0.2.0.tgz`.

For a serial task you control, wrap the actual read. The fourth identical request never invokes the callback. Reset the guard on each user instruction, write, external invalidation or intentional refresh.

```js
import { ReadGuard } from 'loopquench'
import { readFile } from 'node:fs/promises'

const guard = new ReadGuard({ repeats: 3 })
for (let i = 0; i < 12; i++) {
  const result = await guard.read({ file_path: 'README.md' },
    () => readFile('README.md', 'utf8'))
  if (result.blocked) {
    console.log('Change the query or reuse the previous result.')
    break
  }
}
```

The [scripted CLI rehearsal](https://github.com/VoidAim/loopquench/blob/main/tools/rehearse.mjs) writes a real temporary file and transcript. It performs 12 reads without a guard, 3 before the first denial with a guard, and 12 when the file changes after every read. This measures a controlled script. It does not measure API savings or how often a particular Claude Code version supplies a fresh transcript.

## Evidence and tradeoffs

Across **1,000 archived trajectories** for 86 distinct issues, the same default threshold gave these counts.

| Rule | Traces flagged | Eventually resolved | Eventually unresolved |
|---|---:|---:|---:|
| Same command and arguments | 103 | 9 | 94 |
| Also require the same observed result | 55 | 1 | 54 |

The narrower rule drops 48 signals, including 40 on unsuccessful traces. Outcome labels tell us whether an issue was resolved. They cannot establish whether a loop was wasteful. None of the archived calls had an explicit error flag in this importer. Use the [controlled probe](https://github.com/VoidAim/loopquench/blob/main/docs/benchmark.md#timing-sensitivity) to test the timing option on fresh unittest and pytest output. We have no production false-positive rate or billing estimate. [Study protocol, row IDs and instructions](https://github.com/VoidAim/loopquench/blob/main/docs/benchmark.md)

## How it works

The same parser and rule engine power the browser, CLI and optional hook. Input remains on the machine. Calls are matched to their results by ID where available. The detector scans recent suffixes for exact repeated sequences, checks re-reads across compaction and tracks a call budget. Explicit edits, missing observations and user boundaries interrupt cycle matching. Intentional polling can still match. Arbitrary shell commands can hide mutations.

## Attribution

The three public replays in `examples/replays.json` are adapted from [Nebius SWE-agent trajectories, revision 68195a1](https://huggingface.co/datasets/nebius/SWE-agent-trajectories/tree/68195a1450865274106246d0d0296a1d6807b88e) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We replaced arguments and results with anonymous equality IDs, kept event order, tool categories, normalized result lengths and task outcomes, and removed conversations, source text and patches. The [MIT license](https://github.com/VoidAim/loopquench/blob/main/LICENSE) covers LoopQuench code.

[Formats and internals](https://github.com/VoidAim/loopquench/blob/main/docs/formats.md) · [Security](https://github.com/VoidAim/loopquench/blob/main/SECURITY.md) · [Contribute](https://github.com/VoidAim/loopquench/blob/main/CONTRIBUTING.md)
