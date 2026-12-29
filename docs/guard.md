# Optional read guard

Start with `node tools/rehearse.mjs`. It runs the CLI as a subprocess using synthetic hook input and real temporary file reads. Inspect the code and output. The agent in this rehearsal stops at the first denial. A live agent may instead retry.

The [test timing option](formats.md#test-timing) only affects review. The Claude Code hook and `ReadGuard` always require exact matches. Passing `--ignore-test-timing` to `hook` has no effect.

## In-process integration

Use the [ReadGuard example](../README.md#intervene-inside-an-agent) when you own a serial read loop. Supply a JSON-compatible input including all options affecting the read, and a callback returning a string. The guard retains at most R × P observations, each result at most 131,072 UTF-16 units. Missing, empty, oversized and non-string results or callback exceptions reset the sequence. Overlapping reads are rejected. Call `reset()` at a task boundary and whenever a mutation, external change or user request justifies a new read. Keep input keys short.

## Claude Code PreToolUse

This integration is experimental. First obtain a trusted CLI executable on PATH. To opt in, merge this rule into the [documented hook settings](https://code.claude.com/docs/en/hooks#pretooluse) for a test project you control. Keep your existing entries. Remove just this entry to turn it off. No installer edits settings.

```json
{
  "hooks": {
    "PreToolUse": [{
      "matcher": "^Read$",
      "hooks": [{"type":"command","command":"loopquench hook --repeats 3 --period 8","timeout":5}]
    }]
  }
}
```

The command expects hook JSON on stdin and opens only the supplied transcript path. A denial requires all of the following.

1. The final record is an assistant message with a unique pending native Read matching session ID, call ID and exact arguments.
2. The immediately preceding repeated sequence consists of consecutive assistant Read and user tool_result pairs, one call and one nonempty text result per pair, with matching input and results. Intervening metadata or an earlier call returning during the sequence disables the decision. No eligible sequence spans a user turn, write or compaction.
3. The observed history has no detected parse gaps, pending earlier calls, mixed sessions, sidechains or overlapping eligible reads.

A denial returns `hookSpecificOutput.permissionDecision = "deny"`. On missing evidence, stale transcript, other tools, errors or uncertainty it returns `{}`, leaving normal policy in control. It never auto-approves an operation. [Transcript writing can lag](https://code.claude.com/docs/en/hooks#common-input-fields), so this rule may never activate on a given client version. The current release was validated with a subprocess probe, not a live provider.

No pre-call rule can know whether external state changed since the last observation. Keep this disabled for polling workflows or externally changing files. A denial does not stop the whole agent or impose a billing cap.
