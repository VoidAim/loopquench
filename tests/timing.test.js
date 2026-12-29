import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  analyze,
  brief,
  hotspots,
  inspect,
  parseTrace,
  preflight,
  publicView,
  ReadGuard,
} from "../src/index.js";
import { watcher } from "../src/watch.js";

const fixture = "examples/timed-tests.jsonl";
const raw = readFileSync(fixture, "utf8");
const rows = raw
  .trim()
  .split("\n")
  .map((s) => JSON.parse(s));
const triple = rows.slice(0, 3);
const timing = { ignoreTestTiming: true };
const hit = {
  type: "cycle",
  first: 1,
  at: 3,
  last: 5,
  period: 1,
  match: "test-timing",
};
const alerts = (items) => inspect(JSON.stringify(items), timing).alerts;

test("five changing test durations flag only in opt-in mode and keep all evidence exact", () => {
  const trace = parseTrace(raw);
  const original = structuredClone(trace);
  const base = analyze(trace),
    report = analyze(trace, timing);
  assert.deepEqual(base.alerts, []);
  assert.deepEqual(report.alerts, [hit]);
  assert.equal(report.settings.ignoreTestTiming, true);
  assert.equal(report.totals.failed, 5);
  assert.deepEqual(report.steps, base.steps);
  assert.deepEqual(hotspots(report), hotspots(base));
  assert.notEqual(report.steps[0].token, report.steps[2].token);
  assert.deepEqual(trace, original);
  assert.deepEqual(analyze(trace, { ignoreTestTiming: false }), base);
  assert.throws(
    () => analyze(trace, { ignoreTestTiming: "false" }),
    /ignoreTestTiming/,
  );
  assert.throws(
    () => analyze(trace, { ...timing, commandOnly: true }),
    /commandOnly/,
  );
  const receipt = JSON.stringify(publicView(report));
  assert.match(brief(report), /test timing/i);
  assert.doesNotMatch(
    receipt + brief(report),
    /test_boundary|TestCart|AssertionError|0\.015|python3/,
  );
});

test("recognize failed unittest and pytest summaries with or without a final newline", () => {
  for (const [command, template] of [
    [
      "python3.12 -m unittest discover",
      "error\r\nRan 15 tests in TIME\r\n\r\nFAILED (failures=1, errors=2, skipped=4)\r\n",
    ],
    ["pytest -q", "test_x.py:12: AssertionError\n1 failed, 2 passed in TIME\n"],
    [
      "uv run python -m pytest",
      "=== 1 failed, 1 passed, 2 warnings in TIME ===",
    ],
    ["./.venv/bin/pytest", "1 error in TIME"],
  ]) {
    const items = ["0.80s", "0.70s", "0.60s"].map((duration) => ({
      ...rows[0],
      input: { command },
      output: template.replace("TIME", duration),
    }));
    assert.deepEqual(alerts(items), [{ ...hit, last: 3 }], command);
  }
});

test("preserve argument changes, assertion values, result status and failure counts", () => {
  const next = triple[2];
  for (const change of [
    { input: { command: "python3 -m unittest test_other" } },
    { tool: "shell" },
    { error: false },
    { output: next.output.replace("False", "0.137s") },
    { output: next.output.replace("failures=1", "failures=2") },
    { output: next.output.replace("1 test", "2 tests") },
    { output: next.output.replace("test_boundary", "test_next") },
    { output: next.output.replace("0.013s", "<time>s") },
  ])
    assert.deepEqual(
      alerts([...triple.slice(0, 2), { ...next, ...change }]),
      [],
      JSON.stringify(change),
    );

  for (const gap of [
    { type: "compact" },
    { type: "user" },
    { type: "unknown" },
    { ...next, tool: "Edit" },
    { ...next, output: null },
  ])
    assert.deepEqual(alerts([...triple.slice(0, 2), gap, next]), []);
});

test("do not rewrite ordinary timings, reads, successes or incomplete summaries", () => {
  for (const rewrite of [
    (e) => ({ ...e, error: false }),
    (e) => ({ ...e, tool: "Read" }),
    (e) => ({ ...e, input: { command: "cat status.log" } }),
    (e) => ({ ...e, input: { command: "pytest && cat log" } }),
    (e) => ({ ...e, output: e.output.split("\nFAILED")[0] }),
    (e) => ({ ...e, output: "[output truncated]\n" + e.output }),
    (e) => ({ ...e, output: "omitted due to length\n" + e.output }),
    (e) => ({ ...e, output: e.output.replace("FAILED (failures=1)", "OK") }),
    (e) => ({ ...e, output: e.output + "\ncontinued" }),
    (e) => ({
      ...e,
      output: e.output.replace("Ran 1 test", "Request returned"),
    }),
    (e, i) => ({
      ...e,
      input: "pytest -q",
      output: "1 passed in 0.0" + i + "s",
    }),
    (e, i) => ({
      ...e,
      input: "pytest",
      output: "1 failed in 0.0" + i + "s more text",
    }),
    (e, i) => ({
      ...e,
      input: "pytest",
      output: "error: response took 0.0" + i + "s\n1 failed in 0.01s",
    }),
  ])
    assert.deepEqual(alerts(triple.map(rewrite)), [], String(rewrite));
});

test("preserve exact alerts and distinguish genuinely different match types", () => {
  const exact = { type: "cycle", first: 1, at: 3, last: 3, period: 1 };
  assert.deepEqual(alerts([rows[0], rows[0], rows[0], rows[2]]), [
    exact,
    { ...hit, first: 2, at: 4, last: 4 },
  ]);
  const pair = triple.flatMap((row) => [
    row,
    {
      ...row,
      tool: "Read",
      input: { file_path: "x" },
      output: "same",
      error: false,
    },
  ]);
  assert.deepEqual(alerts(pair), [{ ...hit, period: 2, at: 6, last: 6 }]);
  pair[5].output = "progress";
  assert.deepEqual(alerts(pair), []);
});

test("Codex must supply the failure status, and the exit code remains significant", () => {
  const codex = (exit) =>
    triple.flatMap((r, i) => [
      {
        type: "response_item",
        payload: {
          type: "function_call",
          call_id: String(i),
          name: "exec_command",
          arguments: JSON.stringify({ cmd: r.input.command }),
        },
      },
      {
        type: "response_item",
        payload: {
          type: "function_call_output",
          call_id: String(i),
          output:
            "Wall time: 1 seconds\nProcess exited with code " +
            exit[i] +
            "\nOutput:\n" +
            r.output,
        },
      },
    ]);
  assert.deepEqual(alerts(codex([1, 1, 1])), [{ ...hit, last: 3 }]);
  assert.deepEqual(alerts(codex([0, 0, 0])), []);
  assert.deepEqual(alerts(codex([1, 1, 2])), []);
});

test("timing policy cannot turn a changed read into a denial", async () => {
  const input = { file_path: "example.py" };
  const start = (id) => ({
    type: "assistant",
    sessionId: "s",
    message: { content: [{ type: "tool_use", name: "Read", id, input }] },
  });
  const run = (results) => {
    const history = results.flatMap((content, i) => [
      start(String(i)),
      {
        type: "user",
        sessionId: "s",
        message: {
          content: [{ type: "tool_result", tool_use_id: String(i), content }],
        },
      },
    ]);
    return preflight(
      {
        hook_event_name: "PreToolUse",
        tool_name: "Read",
        tool_input: input,
        session_id: "s",
        tool_use_id: "next",
      },
      [...history, start("next")].map((e) => JSON.stringify(e)).join("\n"),
      timing,
    );
  };
  assert.deepEqual(run(triple.map((r) => r.output)), {});
  assert.equal(
    run(Array(3).fill(rows[0].output)).hookSpecificOutput.permissionDecision,
    "deny",
  );
  const guard = new ReadGuard(timing);
  for (const item of rows)
    assert.equal((await guard.read(input, () => item.output)).blocked, false);
});

test("CLI check, compare, watch, strict exits and restart brief surface timing matches safely", () => {
  const run = (...args) =>
    spawnSync(process.execPath, ["bin/loopquench.mjs", ...args], {
      encoding: "utf8",
    });
  const flag = "--ignore-test-timing";
  assert.equal(run("check", fixture, "--strict").status, 0);
  const check = run("check", fixture, "--json", "--strict", flag);
  assert.equal(check.status, 1);
  const expected = publicView(inspect(raw, timing));
  assert.deepEqual(JSON.parse(check.stdout), expected);
  assert.match(run("check", fixture, flag).stdout, /test timing/i);
  assert.match(run("check", fixture, flag, "--brief").stdout, /test timing/i);
  const compare = run(
    "compare",
    fixture,
    "examples/progress.jsonl",
    flag,
    "--json",
  );
  assert.equal(compare.status, 0);
  assert.deepEqual(JSON.parse(compare.stdout).before, expected);
  assert.equal(JSON.parse(compare.stdout).delta.alerts, -1);
  assert.match(
    run("compare", fixture, "examples/progress.jsonl", flag).stdout,
    /test timing/i,
  );
  assert.deepEqual(watcher(timing)(raw).alerts, [hit]);
  assert.deepEqual(watcher()(raw).alerts, []);
  assert.doesNotMatch(
    check.stdout + compare.stdout,
    /test_boundary|TestCart|AssertionError|0\.015|python3/,
  );
});
