#!/usr/bin/env node
import { parseArgs } from "node:util";
import {
  hotspots,
  brief,
  inspect,
  limits,
  preflight,
  publicView,
} from "../src/index.js";
import { readFileBounded, watch } from "../src/watch.js";
import { scenario } from "../examples/demo.js";
const print = (value) =>
  process.stdout.write(
    (typeof value === "string" ? value : JSON.stringify(value)) + "\n",
  );
const help = `LoopQuench 0.2 · local agent trace review

  loopquench demo
  loopquench check FILE [--json | --brief] [--strict]
  loopquench compare BEFORE AFTER [--json]
  loopquench watch FILE              Follow complete JSONL records
  loopquench hook                    Claude Code PreToolUse via stdin

Options: --repeats 3  --period 8  --budget 0 (calls, 0 disables)
--ignore-test-timing  Ignore elapsed seconds in failed unittest or pytest
                      summaries for diagnostics only. Never affects hook.
check --strict exits 1 for findings and 2 for partial data.
Reports omit raw arguments, tool names, file paths and outputs.
`;
const [command, ...args] = process.argv.slice(2);
async function hook(options) {
  let raw = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) {
    raw += chunk;
    if (raw.length > 1048576) return {};
  }
  const request = JSON.parse(raw);
  if (
    request.hook_event_name !== "PreToolUse" ||
    request.tool_name !== "Read" ||
    typeof request.transcript_path !== "string"
  )
    return {};
  const transcript = await readFileBounded(request.transcript_path);
  return preflight(request, transcript, options);
}
function line(r) {
  const { calls, alerts, totals, usage, format } = r;
  return (
    format +
    " · " +
    calls +
    " calls · " +
    totals.write +
    " edit attempts · " +
    alerts.length +
    (alerts.length === 1 ? " alert · " : " alerts · ") +
    (r.settings.ignoreTestTiming
      ? alerts.filter((a) => a.match === "test-timing").length +
        " ignoring test timing · "
      : "") +
    (usage.samples
      ? usage.input + usage.output + " reported tokens"
      : "usage unavailable")
  );
}
async function main() {
  if (!command || ["help", "--help", "-h"].includes(command)) {
    print(help);
    return;
  }
  if (command === "--version") {
    print("0.2.0");
    return;
  }
  const { values: v, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      repeats: { type: "string" },
      period: { type: "string" },
      budget: { type: "string" },
      json: { type: "boolean" },
      brief: { type: "boolean" },
      strict: { type: "boolean" },
      "ignore-test-timing": { type: "boolean" },
    },
  });
  const options = limits({
    repeats: Number(v.repeats ?? 3),
    period: Number(v.period ?? 8),
    budget: Number(v.budget ?? 0),
  });
  if (command === "hook") {
    print(await hook(options));
    return;
  }
  if (v["ignore-test-timing"]) options.ignoreTestTiming = true;
  const required = new Map([
    ["demo", 0],
    ["check", 1],
    ["compare", 2],
    ["watch", 1],
  ]);
  if (
    positionals.length !== required.get(command) ||
    (v.brief && (v.json || command === "compare"))
  )
    throw new Error("Invalid arguments. See loopquench --help");
  if (command === "watch") return watch(positionals[0], options, print);
  const runs = [];
  for (const path of positionals)
    runs.push(inspect(await readFileBounded(path), options));
  if (command === "demo") runs.push(inspect(scenario(), options));
  const reports = runs.map(publicView);
  if (command === "compare") {
    const [before, after] = reports;
    const delta = {
      calls: after.calls - before.calls,
      alerts: after.alerts.length - before.alerts.length,
      editAttempts: after.totals.write - before.totals.write,
    };
    if (v.json) print({ before, after, delta });
    else
      print(
        "Before  " +
          line(before) +
          "\nAfter   " +
          line(after) +
          "\nChange  " +
          JSON.stringify(delta),
      );
  } else if (v.json) print(reports[0]);
  else if (v.brief) print(brief(runs[0]));
  else {
    const r = reports[0];
    print((command === "demo" ? "Synthetic demo · " : "") + line(r));
    const top = hotspots(runs[0])[0];
    if (top)
      print(
        "  Largest repeated result: " +
          top.extraChars +
          " additional characters across " +
          top.indices.length +
          " calls (first #" +
          top.indices[0] +
          ")",
      );
    for (const a of r.alerts.slice(0, 30))
      print(
        "  " +
          a.type.padEnd(8) +
          " at call " +
          a.at +
          " · evidence " +
          a.first +
          "–" +
          a.last +
          (a.period ? " · period " + a.period : "") +
          (a.match === "test-timing" ? " · test timing ignored" : ""),
      );
    if (Object.values(r.diagnostics).some(Boolean))
      print("Partial data: " + JSON.stringify(r.diagnostics));
    if (r.alerts.length)
      print(
        "Review the matching observations. Use --brief for a restart checklist.",
      );
  }
  if (v.strict)
    process.exitCode = reports.some((r) =>
      Object.values(r.diagnostics).some(Boolean),
    )
      ? 2
      : reports.some((r) => r.alerts.length)
        ? 1
        : 0;
}
main().catch((error) => {
  if (command === "hook") {
    print({});
    return;
  }
  // Transcript parsing failures can contain pieces of sensitive input.
  print(
    "LoopQuench: " +
      (error.code?.startsWith("E")
        ? "could not read input or options"
        : error instanceof SyntaxError || error instanceof TypeError
          ? "invalid record"
          : error.message),
  );
  process.exitCode = 2;
});
