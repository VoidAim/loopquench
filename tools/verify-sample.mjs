import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const lines = readFileSync("docs/research/issue-tags.csv", "utf8")
  .trim()
  .split(/\r?\n/)
  .slice(1);
assert.equal(lines.length, 1525);
const ids = new Set();
const tagged = new Map();
for (const line of lines) {
  const [sector, url, tags] = line.split(",");
  assert.ok(
    ["coding", "assistants", "workflows", "knowledge"].includes(sector),
  );
  assert.match(url, /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/\d+$/);
  assert(!ids.has(url));
  ids.add(url);
  for (const key of tags.split(" ").filter(Boolean))
    tagged.set(key, (tagged.get(key) || 0) + 1);
}
for (const [topic, n] of [
  ["continuity_and_history", 160],
  ["tool_integrations", 156],
  ["cost_and_usage", 50],
  ["file_and_media", 114],
])
  assert.equal(tagged.get(topic), n);
const b = JSON.parse(readFileSync("docs/research/benchmark.json"));
for (const mode of [b.exact, b.commandOnly]) {
  assert.equal(mode.indices.length, mode.flagged);
  assert.equal(mode.indices.filter((x) => x[3]).length, mode.flaggedSuccesses);
  assert.equal(mode.indices.filter((x) => !x[3]).length, mode.flaggedFailures);
  assert.equal(mode.indices.filter((x) => x[1] < x[2]).length, mode.beforeEnd);
}
console.log(
  "PASS",
  ids.size,
  "issue IDs,",
  b.rows,
  "benchmark rows in aggregate",
);
