import { test } from "node:test";
import assert from "node:assert/strict";
import {
  inspect,
  analyze,
  parseTrace,
  brief,
  publicView,
  limits,
  ReadGuard,
  preflight,
} from "../src/index.js";
import { scenario } from "../examples/demo.js";
import { watcher } from "../src/watch.js";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
const read = (file = "a", output = "ok") => ({
  type: "tool",
  tool: "Read",
  input: { file_path: file },
  output,
});
const wrap = (...x) => JSON.stringify(x);
const group = (p, n) =>
  Array.from({ length: p * n }, (_, i) => read(String(i % p)));
const cycles = (items) =>
  inspect(JSON.stringify(items)).alerts.filter((a) => a.type === "cycle");
const sample = read();
test("detect the first complete cycle and coalesce continuations for periods 1–8", () => {
  for (let i = 1; i <= 8; i++) {
    assert.deepEqual(cycles(group(i, 5)), [
      { type: "cycle", first: 1, at: i * 3, last: i * 5, period: i },
    ]);
    assert.equal(cycles(group(i, 3).slice(1)).length, 0);
  }
  assert.equal(cycles(group(9, 4)).length, 0);
});
test("bounded options reject invalid numbers", () => {
  for (const bad of [-1, Infinity, 1.5, "3", 0, NaN])
    assert.throws(() => limits({ repeats: bad }));
  assert.throws(() => limits({ budget: -1 }));
  assert.throws(() => limits({ period: 13 }));
});
test("unknown, edit, human, compaction, missing output all break consecutive matches", () => {
  for (const b of [
    { type: "tool", tool: "Edit", input: {}, output: "ok" },
    { type: "user" },
    { type: "compact" },
    { type: "nope" },
    read("a", null),
  ]) {
    assert.equal(cycles([sample, sample, b, sample]).length, 0);
  }
});
test("same input but different results is a negative control", () => {
  const trace = parseTrace(
    wrap(read("a", "1"), read("a", "2"), read("a", "3")),
  );
  assert.equal(analyze(trace).alerts.length, 0);
  assert.equal(analyze(trace, { commandOnly: true }).alerts[0].period, 1);
});
test("same path with a changed range is a new query", () => {
  const first = read();
  first.input.offset = 3;
  assert.equal(cycles([sample, sample, first]).length, 0);
});
test("only changed argument key order is immaterial", () => {
  const r = read();
  r.input.offset = 2;
  assert.equal(
    cycles([r, { ...r, input: { offset: 2, file_path: "a" } }, r]).length,
    1,
  );
});
test("same error repeats but a success resets it", () => {
  assert.equal(cycles([sample, { ...sample, error: true }, sample]).length, 0);
  assert.equal(
    cycles(group(1, 3).map((e) => ({ ...e, error: true }))).length,
    1,
  );
});
test("recover a second repeated input after compaction", () => {
  const rows = [
    read("a"),
    read("b"),
    { type: "compact" },
    read("a"),
    read("b"),
  ];
  assert.deepEqual(inspect(JSON.stringify(rows)).alerts, [
    { type: "reread", first: 1, at: 4, last: 4, period: 0 },
  ]);
  rows[4] = read("b", "updated");
  assert.equal(inspect(JSON.stringify(rows)).alerts.length, 0);
});
test("synthetic controls distinguish repeated reads and a focused repair", () => {
  const a = inspect(scenario()),
    b = inspect(scenario("fixed"));
  assert.equal(a.totals.compact, 2);
  assert.equal(a.alerts.length, 4);
  assert.equal(b.totals.write, 1);
  assert.equal(b.alerts.length, 0);
  assert.equal(inspect(scenario("fixed"), { budget: 1 }).alerts[0].at, 1);
});
test("receipt and checklist omit raw content, including arbitrary tool names", () => {
  const r = inspect(
    wrap({
      ...sample,
      tool: "private123",
      input: "private123",
      output: "private123",
    }),
  );
  assert.doesNotMatch(JSON.stringify(publicView(r)) + brief(r), /private123/);
});
test("unrecognized and empty inputs reject", () => {
  for (const s of ["[]", "null", "wrong", '{"events":[]}'])
    assert.throws(() => parseTrace(s));
});
const lines = (rows) => rows.map((e) => JSON.stringify(e)).join("\n") + "\n";
test("watch partial line, no change, append and truncate", () => {
  const poll = watcher(),
    s = lines([sample]);
  assert.equal(poll(s + '{"typ').calls, 1);
  assert.equal(poll(s + "{"), null);
});
test("watch complete revisions", () => {
  const poll = watcher(),
    s = lines([sample]);
  assert.equal(poll(s).calls, 1);
  assert.equal(poll(s), null);
  assert.equal(poll(s.repeat(3)).alerts[0].at, 3);
  assert.equal(poll(s).alerts.length, 0);
  assert.equal(poll("").state, "waiting");
});
test("JSONL keeps valid data but reports malformed record and blocks matching across it", () => {
  const line = lines([sample]);
  const t = parseTrace(line.repeat(2) + "broken\n" + line);
  assert.equal(t.diagnostics.partial, 1);
  assert.equal(analyze(t).alerts.length, 0);
});
const cx = (id, output) => [
  {
    type: "response_item",
    payload: {
      type: "function_call",
      call_id: id,
      name: "exec_command",
      arguments: '{"cmd":"cat src/a"}',
    },
  },
  {
    type: "response_item",
    payload: { type: "function_call_output", call_id: id, output },
  },
];
test("Codex variable metadata does not hide identical results. Different exit does", () => {
  const f = (i, exit = 0) =>
    cx(
      String(i),
      "Chunk ID: c" +
        i +
        "\nWall time: 0." +
        i +
        " seconds\nProcess exited with code " +
        exit +
        "\nOriginal token count: 4\nOutput:\nabc",
    );
  assert.equal(inspect(lines([...f(1), ...f(2), ...f(3)])).alerts.length, 1);
  assert.equal(inspect(lines([...f(1), ...f(2), ...f(3, 2)])).alerts.length, 0);
});
test("Codex token totals avoid double counting cache, response updates and snapshots", () => {
  const u = (n) => ({
    type: "event_msg",
    payload: {
      type: "token_count",
      info: {
        total_token_usage: {
          input_tokens: n,
          cached_input_tokens: 7,
          output_tokens: 2,
        },
      },
    },
  });
  const r = {
    type: "token_usage_record",
    payload: {
      response_id: "r",
      usage: { input_tokens: 20, cached_input_tokens: 7, output_tokens: 2 },
    },
  };
  const rows = [...cx("1", "ok"), u(10), u(10), u(20)];
  assert.deepEqual(inspect(lines(rows)).usage, {
    input: 20,
    cached: 7,
    output: 2,
    samples: 2,
  });
  assert.deepEqual(inspect(lines([...rows, r, r])).usage, {
    input: 20,
    cached: 7,
    output: 2,
    samples: 1,
  });
  assert.equal(
    inspect(lines([...rows, u(2)])).diagnostics.usageUncertain,
    true,
  );
});
test("unknown and duplicate call IDs cannot attach to future calls", () => {
  const r = inspect(
    lines([...cx("one", "x"), ...cx("one", "x"), ...cx("one", "x")]),
  );
  assert.ok(r.diagnostics.unmatched);
  assert.equal(r.alerts.length, 0);
});
test("OpenCode export and SWE-agent records", () => {
  const part = {
    type: "tool",
    tool: "read",
    state: { status: "completed", input: { path: "x" }, output: "a" },
  };
  assert.equal(
    inspect(JSON.stringify({ messages: [{ parts: [part, part, part] }] }))
      .alerts.length,
    1,
  );
  const s = {
    trajectory: Array.from({ length: 3 }, () => ({
      role: "assistant",
      action: "goto 123",
      observation: "same",
    })),
  };
  assert.equal(inspect(JSON.stringify(s)).alerts.length, 1);
});
test("CLI smoke test", () => {
  const p = spawnSync(process.execPath, [
    "bin/loopquench.mjs",
    "demo",
    "--strict",
    "--json",
  ]);
  assert.equal(p.status, 1);
  assert.equal(JSON.parse(p.stdout).calls, 22);
});
const request = {
  hook_event_name: "PreToolUse",
  session_id: "s",
  tool_name: "Read",
  tool_input: sample.input,
  tool_use_id: "pending",
};
const begin = (id, input = sample.input) => ({
  type: "assistant",
  sessionId: "s",
  message: { content: [{ type: "tool_use", id, name: "Read", input }] },
});
const end = (id, content = "same") => ({
  type: "user",
  sessionId: "s",
  message: { content: [{ type: "tool_result", tool_use_id: id, content }] },
});
const pairs = ["1", "2", "3"].flatMap((id) => [begin(id), end(id)]);
const next = begin("pending");
test("Claude usage deduplicates split assistant messages", () => {
  const e = begin("2");
  e.message.usage = {
    input_tokens: 20,
    cache_read_input_tokens: 80,
    cache_creation_input_tokens: 10,
    output_tokens: 5,
  };
  e.message.id = "r";
  const f = structuredClone(e);
  f.message.content = [];
  assert.deepEqual(inspect(lines([e, f, end("2")])).usage, {
    input: 110,
    cached: 80,
    output: 5,
    samples: 1,
  });
});
test("deny only the matching native read immediately after three completed identical reads", () => {
  const r = preflight(request, lines([...pairs, next]));
  assert.equal(r.hookSpecificOutput.permissionDecision, "deny");
  for (const rows of [
    pairs,
    [next, ...pairs],
    [...pairs, next, next],
    [...pairs, begin("pending", { file_path: "b" })],
    [...pairs, { type: "user", message: { content: "please retry" } }, next],
    [...pairs.slice(0, 5), next],
    [...pairs.slice(0, 5), end("3", "different"), next],
    [...pairs, { type: "system", subtype: "compact_boundary" }, next],
    [...pairs, { type: "strange" }, next],
    [...pairs, { ...next, sessionId: "other" }],
  ]) {
    assert.deepEqual(preflight(request, lines(rows)), {});
  }
  for (const tool_name of ["Bash", "Edit", "mcp__read", "Write"])
    assert.deepEqual(
      preflight({ ...request, tool_name }, lines([...pairs, next])),
      {},
    );
});
test("the hook declines to act on stale, incomplete, parallel or corrupt evidence", () => {
  assert.deepEqual(preflight(request, "{bad"), {});
  const c = structuredClone(next);
  c.message.content.push(begin("other").message.content[0]);
  assert.deepEqual(preflight(request, lines([...pairs, c])), {});
  const parallel = [
    begin("1"),
    begin("2"),
    begin("3"),
    end("1"),
    end("2"),
    end("3"),
    next,
  ];
  assert.deepEqual(preflight(request, lines(parallel)), {});
});
test("direct read guard actually suppresses the callback and supports reset", async () => {
  const g = new ReadGuard();
  let n = 0;
  const readOne = async () => {
    n++;
    return "abc";
  };
  for (let i = 0; i < 4; i++)
    assert.equal((await g.read(sample.input, readOne)).blocked, i === 3);
  assert.equal(n, 3);
  g.reset();
  await g.read(sample.input, readOne);
  assert.equal(n, 4);
});
test("changed output, errors and input changes preserve progress", async () => {
  const g = new ReadGuard();
  for (let i = 1; i <= 8; i++)
    assert.equal((await g.read(sample.input, () => String(i))).blocked, false);
  await assert.rejects(
    g.read(sample.input, () => {
      throw Error("error");
    }),
  );
  for (let i = 0; i < 3; i++)
    assert.equal((await g.read(sample.input, () => "same")).blocked, false);
  assert.equal((await g.read(read("new").input, () => "same")).blocked, false);
});
test("public demo projections preserve the reference first alert and outcomes", () => {
  const replays = JSON.parse(readFileSync("examples/replays.json"));
  const b = JSON.parse(readFileSync("docs/research/benchmark.json"));
  for (const r of replays) {
    const trace = parseTrace(scenario());
    trace.events = r.records.map(([source, kind, arg, token, chars], i) => ({
      source,
      kind,
      args: arg,
      tool: "shell",
      result: i === r.records.length - 1 ? null : String(token),
      maskedLength: chars,
    }));
    const expected = b.exact.indices.find((a) => a[0] === r.id);
    assert.equal(analyze(trace).alerts[0]?.at, expected?.[1]);
  }
});
test("hotspots rank identical results and exclude changed and absent results", async () => {
  const { hotspots } = await import("../src/index.js");
  const rows = [
    read("x", "123"),
    read("y", "123456"),
    read("x", "123"),
    read("y", "123456"),
    read("x", "999"),
    read("y", null),
  ];
  const found = hotspots(inspect(JSON.stringify(rows)));
  assert.deepEqual(
    found.map((g) => g.extraChars),
    [6, 3],
  );
  assert.deepEqual(found[0].indices, [2, 4]);
});
test("missing session ID cannot authorize a hook decision", () => {
  const copy = structuredClone(pairs);
  delete copy[1].sessionId;
  assert.deepEqual(preflight(request, lines([...copy, next])), {});
});
test("never pair tool calls across sessions", () => {
  const data = lines([begin("1"), { ...end("1"), sessionId: "other" }]);
  const r = parseTrace(data);
  assert.equal(r.diagnostics.unmatched, 2);
  assert.equal(r.events[0].result, null);
});
test("hook checks serialized pairs including earlier overlapping writes", () => {
  const w = begin("w");
  w.message.content[0].name = "Write";
  const extra = (row, block) => ({
    ...row,
    message: { content: [...row.message.content, block] },
  });
  const beforeLast = pairs.slice(0, -1);
  for (const rows of [
    [w, ...pairs, end("w"), next],
    [w, ...pairs.slice(0, 4), end("w"), ...pairs.slice(4), next],
    [...beforeLast, extra(end("3"), { type: "image" }), next],
    [...beforeLast, { ...end("3"), type: "assistant" }, next],
    [...pairs, { type: "attachment" }, next],
    [...pairs, extra(next, { type: "server_tool_use" })],
    [...pairs, extra(begin("4"), { type: "server_tool_use" }), end("4"), next],
    [begin("1", JSON.stringify(sample.input)), ...pairs.slice(1), next],
  ])
    assert.deepEqual(preflight(request, lines(rows)), {});
  assert.equal(
    preflight(request, lines([w, end("w"), ...pairs, next])).hookSpecificOutput
      .permissionDecision,
    "deny",
  );
});
test("hook ignores empty and ambiguous results and cannot use the research baseline", () => {
  const run = (makeOutput, settings) =>
    preflight(
      request,
      lines([
        ...["1", "2", "3"].flatMap((id) => [
          begin(id),
          end(id, makeOutput(id)),
        ]),
        next,
      ]),
      settings,
    );
  for (const value of [
    false,
    [],
    {},
    [{ type: "unknown" }],
    [{ type: "text", text: "  " }],
  ])
    assert.deepEqual(
      run(() => value),
      {},
    );
  assert.deepEqual(
    run((id) => id, { commandOnly: true }),
    {},
  );
  const content = [{ type: "text", text: "value" }];
  assert.deepEqual(
    run((id) => (id === "3" ? JSON.stringify(content) : content)),
    {},
  );
  assert.equal(
    run(() => content).hookSpecificOutput.permissionDecision,
    "deny",
  );
});
test("Codex uses the envelope exit status, never log content", () => {
  const output = (code) =>
    "Wall time: 0.2 seconds\nProcess exited with code " +
    code +
    "\nOutput:\nProcess exited with code 1";
  assert.equal(inspect(lines(cx("1", output(0)))).totals.failed, 0);
  assert.equal(inspect(lines(cx("1", output(-1)))).totals.failed, 1);
  assert.equal(
    inspect(lines(cx("1", "Process exited with code 1"))).totals.failed,
    0,
  );
});
test("import rejects arguments that exceed the analysis depth limit", () => {
  const deep = (n) =>
    wrap({
      ...sample,
      input: Array.from({ length: n }).reduce((x) => [x], "ok"),
    });
  assert.throws(() => parseTrace(deep(50)), /nested too deeply/);
  assert.equal(analyze(parseTrace(deep(49))).steps.length, 1);
});
