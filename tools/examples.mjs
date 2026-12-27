// Produce a small projection for offline replay. No raw text or model messages.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseTrace, analyze } from "../src/index.js";
const result = [];
for (const [offset, index] of [
  [76200, 7],
  [15400, 20],
  [4000, 6],
]) {
  const { row, row_idx } = JSON.parse(
    readFileSync(join(process.argv[2], offset + ".json")),
  ).rows[index];
  const trace = parseTrace(JSON.stringify({ trajectory: row.trajectory }));
  const a = analyze(trace);
  if (
    trace.diagnostics.unmatched !== 1 ||
    trace.events.at(-1).result !== null ||
    trace.diagnostics.skipped
  )
    throw Error("Incomplete example");
  result.push({
    id: row_idx,
    target: row.target,
    records: a.steps.map((s) => [s.source, s.kind, s.arg, s.token, s.chars]),
  });
}
console.log(JSON.stringify(result));
