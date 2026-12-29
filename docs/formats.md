# Input and engine contract

Use UTF-8. The CLI and viewer accept up to 32 MiB per input and at most 60,000 normalized events. Keep sessions in separate files. There is no automatic home-directory discovery.

| Source | Recognized shape | Boundaries |
|---|---|---|
| Claude Code | JSONL user/assistant messages, tool_use/tool_result and system compact_boundary | Call IDs, first recorded usage per assistant message ID. Denials, alternate branches, sidechains and streaming fragments can be ambiguous. Export one serial task. |
| Codex | JSONL response_item function_call and custom_tool_call with output counterparts, compacted, token_usage_record, event_msg | Prefer per-response usage over cumulative snapshots. Detailed records must cover the whole session. Older last-token-only data is marked uncertain. |
| OpenCode | JSON export containing messages with info and parts, completed/error tool states | No SQLite access or token estimates. |
| SWE-agent | One object with trajectory. Assistant action and observation, or the last unlabelled/bash/sh fenced command and the next user observation | Narrative is ignored. The public dataset's last call has no paired result. |
| LoopQuench | JSON array, events object or newline-separated records below | Supply each observation once. Input tokens include cached input. |

```json
{"type":"tool","tool":"Read","input":{"file_path":"cart.ts"},"output":"sample","usage":{"input_tokens":42,"cached_input_tokens":8,"output_tokens":7}}
{"type":"compact"}
{"type":"user"}
```

For CLI usage-only files, a recognized token counter may yield zero calls. The browser requires tool calls. Claude totals add reported cache creation and read tokens to fresh input. Codex totals include cached tokens in input. Repeated cumulative snapshots contribute only the increment. Partial exports, forks, retries and multiple providers can distort counters. Treat these values as observations. Reasoning tokens are never added separately to output. There is no monetary conversion.

## Rules

Record numbers are one-based physical JSONL lines or array positions. The event sequence follows call order. Concurrent returns can differ. A signature combines the tool, recursively key-sorted JSON arguments, error flag and result text. Complete recognized Codex execution envelopes exclude volatile chunk/time metadata but preserve exit and body. Files and paths are never resolved to infer equality.

Each new eligible call checks suffix periods 1 through P, shortest first, requiring R consecutive matching blocks. Defaults are P=8 and R=3. Adjacent detections with the same period and match type coalesce. Interned signatures keep the detection loop O(N × R × P²) for N events, plus parsing, canonicalization and rendering. Hard upper bounds are P=12 and R=10. The detector retains event data and signature strings in memory.

- A missing result, known edit, user message or segment break interrupts a cycle. Shell classification is heuristic. Identical truncated outputs, polling, pagination and repeated failed commands may be legitimate.
- After a compaction, two different read signatures seen in both adjacent segments produce a separate signal. Hotspots count identical observations over the whole run, including across resets. They count JavaScript string units, not bytes or tokens.
- A budget is a count of calls, including attempts. The budget alert is advisory. The optional hook only considers the native Read rule.
- The timeline groups long runs into at most 90 bins, prioritizing a finding in each bin. The slider selects individual calls. The lab shows the first 200 findings and top 100 repeated groups. The receipt contains all alerts.
- Unknown records can mark a gap. Empty, skipped, malformed, unpaired and mixed inputs reduce confidence. The CLI's strict mode reports incomplete diagnostics with exit 2. It is not a guarantee of complete instrumentation.

## Test timing

Exact comparison is the default. To check repeated failures with changing durations, add `--ignore-test-timing` to `check`, `compare` or `watch`. In the lab, select **Ignore test timing** on a qualifying replay or apply it in **Rule lab**. It applies to all runs in that tab until you clear it or reload the page. Hook and ReadGuard decisions always use exact comparisons.

From the source checkout or a project with LoopQuench installed, pass `{ ignoreTestTiming: true }` to `inspect(text, options)` or `analyze(trace, options)`. The option must be boolean and cannot be combined with the study's command-only rule.

Only a failed execution with a recognized runner command and a final failure summary qualifies. For the LoopQuench format, include `"error":true` on the tool record. For Codex, a recognized nonzero exit also sets the failure state. These examples show the one value the extra comparison can ignore.

| Invocation | Last lines | Ignored value |
|---|---|---|
| `python3 -m unittest` | `Ran 1 test in 0.015s` followed by `FAILED (failures=1)` | `0.015` |
| `pytest -q` or `python -m pytest` | `1 failed, 2 passed in 0.80s` | `0.80` |

Direct commands, including simple `uv run` and `poetry run` prefixes, are recognized. Scripts, compound commands, colored summaries, custom status labels and localized or long-duration formats can miss. Output containing `truncated` or `omitted due to` skips this extra comparison. Other truncation can still go undetected. Treat an apparent repeat as a prompt to review the original errors.

Every call still checks for an exact cycle first, even if the optional rule could find a shorter cycle. A second pass over the recent window can match sequences containing both failed tests and unchanged calls. All other text, arguments, error state, counts and boundaries keep their original significance. Hotspots, read matching, step IDs and raw evidence stay exact.

When enabled, receipts include `settings.ignoreTestTiming: true`. Only a cycle that needed the extra comparison has `"match":"test-timing"`. No duration or raw error text is added. Expanding an individual call in the viewer shows a local preview. For long outputs it shows the first and last 3,000 string units, marks the omitted middle and scrolls recognized failures to the summary. The original result remains intact in memory. The `--strict` flag controls exit status independently. A timing finding counts as a finding when both flags are supplied.

## Modules

`parseTrace` yields private data. `analyze` returns aggregate counts, steps and findings. `publicView` creates a reduced receipt with per-run equality IDs and no raw names, arguments, or outputs. `brief` emits a bounded Markdown checklist. `watch` polls a regular file every 1.5 seconds and reparses changed newline-terminated content. Atomic replacement is supported. A missing path or a concurrent truncated read can end the watch. Restart it after rotation if needed. The UI uses IndexedDB only for explicitly saved runs.
