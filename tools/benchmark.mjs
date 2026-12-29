// Treat all dataset content as inert input. The outcome label is used only for grouping.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { testTiming } from "../src/test-timing.js";
import { parseTrace, analyze } from "../src/index.js";
const path = process.argv[2];
if (!path) throw new Error("Pass the directory created by tools/download.py");
const stats = () => ({
  flagged: 0,
  beforeEnd: 0,
  flaggedSuccesses: 0,
  flaggedFailures: 0,
  indices: [],
});
const checkTiming = process.argv[3] === "--timing";
const timing = { failedCalls: 0, eligibleCalls: 0, differentRows: 0 };
const instances = new Set();
const result = {
  dataset: "nebius/SWE-agent-trajectories",
  rows: 0,
  instances: 0,
  successes: 0,
  failures: 0,
  unsupported: 0,
  calls: 0,
  commandOnly: stats(),
  exact: stats(),
  blocks: [],
};
for (let i = 0; i < 40; i++) {
  const offset = 4000 + i * 1900;
  const raw = readFileSync(join(path, offset + ".json"));
  const block = JSON.parse(raw);
  if (
    block.rows.length !== 25 ||
    block.rows.some(
      (r, j) => r.row_idx !== offset + j || r.truncated_cells.length,
    )
  )
    throw new Error("Bad block " + offset);
  result.blocks.push({
    offset,
    sha256: createHash("sha256").update(raw).digest("hex"),
  });
  for (const { row, row_idx } of block.rows) {
    let trace;
    try {
      trace = parseTrace(JSON.stringify({ trajectory: row.trajectory }));
    } catch {
      result.unsupported++;
      continue;
    }
    if (typeof row.target !== "boolean") throw new Error("Missing label");
    instances.add(row.instance_id);
    result.rows++;
    result.calls += trace.commands;
    if (row.target) result.successes++;
    else result.failures++;
    for (const mode of ["commandOnly", "exact"]) {
      const r = analyze(trace, { commandOnly: mode === "commandOnly" });
      if (checkTiming && mode === "exact") {
        const extra = analyze(trace, { ignoreTestTiming: true });
        for (const event of trace.events) {
          if (event.failed) timing.failedCalls++;
          if (testTiming(event)) timing.eligibleCalls++;
        }
        if (JSON.stringify(extra.alerts) !== JSON.stringify(r.alerts))
          timing.differentRows++;
      }
      const first = r.alerts.find((a) => a.type === "cycle");
      if (!first) continue;
      const s = result[mode];
      s.flagged++;
      if (first.at < r.steps.length) s.beforeEnd++;
      if (row.target) s.flaggedSuccesses++;
      else s.flaggedFailures++;
      s.indices.push([row_idx, first.at, r.steps.length, row.target]);
    }
  }
}
result.instances = instances.size;
if (checkTiming) console.error(JSON.stringify(timing));
console.log(JSON.stringify(result, null, 2));
