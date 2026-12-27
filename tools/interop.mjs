// Fetch only the published, pinned upstream test fixtures and parse them as text.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { inspect } from "../src/index.js";
const r = "es617/claude-replay/0ec6f0e13e09d48d9fa88fff1b22e0a45377b140/test/";
const fixtures = [
  [r + "fixture.jsonl", 1, 0, 0, 0],
  [r + "fixture-codex.jsonl", 3, 2, 0, 0],
  [
    "entireio/cli/360fff117acab8e1a1935e67522cd2207fb4d46f/cmd/entire/cli/testdata/usage/codex/rollout.jsonl",
    0,
    0,
    157,
    16,
  ],
];
for (const [path, calls, writes, input, output] of fixtures) {
  const content = execFileSync(
    "curl",
    [
      "--max-time",
      "20",
      "--retry",
      "2",
      "-fsSL",
      "https://raw.githubusercontent.com/" + path,
    ],
    { encoding: "utf8" },
  );
  const result = inspect(content);
  assert.equal(result.steps.length, calls);
  assert.equal(result.totals.write, writes);
  assert.equal(result.alerts.length, 0);
  assert.equal(result.usage.input, input);
  assert.equal(result.usage.output, output);
  assert.equal(result.diagnostics.unmatched, 0);
  if (input) assert.equal(result.usage.cached, 20);
  console.log("PASS", path);
}
