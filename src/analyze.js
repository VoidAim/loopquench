import { canonical, parseTrace } from "./normalize.js";
import { testTiming } from "./test-timing.js";
export function limits({ repeats = 3, period = 8, budget = 0 } = {}) {
  if (!Number.isInteger(repeats) || repeats < 2 || repeats > 10)
    throw new Error("repeats must be an integer from 2 to 10");
  if (!Number.isInteger(period) || period < 1 || period > 12)
    throw new Error("period must be an integer from 1 to 12");
  if (!Number.isSafeInteger(budget) || budget < 0)
    throw new Error("budget must be a nonnegative integer");
  return { repeats, period, budget };
}

function pattern(keys, repeats, max) {
  const n = keys.length;
  for (let p = 1; p <= max && p * repeats <= n; p++) {
    let ok = true;
    for (let i = n - p * (repeats - 1); i < n; i++) {
      if (keys[i] !== keys[i - p]) {
        ok = false;
        break;
      }
    }
    if (ok) return p;
  }
  return 0;
}

// Interning keeps the inner loop independent of argument and result sizes.
function pool() {
  const map = new Map();
  return (v) => {
    if (!map.has(v)) map.set(v, map.size + 1);
    return map.get(v);
  };
}

export function analyze(trace, options = {}) {
  const settings = limits(options),
    { repeats, period, budget } = settings;
  // Diagnostic modes live outside limits(), the only options guards receive.
  const { ignoreTestTiming = false } = options;
  if (typeof ignoreTestTiming !== "boolean")
    throw new Error("ignoreTestTiming must be a boolean");
  if (ignoreTestTiming && options.commandOnly)
    throw new Error("ignoreTestTiming cannot be combined with commandOnly");
  if (ignoreTestTiming) settings.ignoreTestTiming = true;
  const symbols = pool(),
    timedSymbols = ignoreTestTiming ? pool() : null,
    readHistory = new Map(),
    reread = new Map();
  const steps = [],
    alerts = [],
    totals = { read: 0, write: 0, run: 0, compact: 0, failed: 0 };
  // Negative keys belong to a separate namespace. Exact token IDs and
  // hotspots stay identical when toggling the timing rule.
  const slice = [],
    timed = [];
  const push = (keys, value) => {
    keys.push(value);
    if (keys.length > period * repeats) keys.shift();
  };
  let epoch = 0,
    prior = -1,
    pos = 0,
    lastCycle = null;
  for (const event of trace.events) {
    if (!event.tool) {
      if (event.kind === "compact") {
        prior = epoch++;
        reread.clear();
        totals.compact++;
      } else {
        epoch++;
        prior = -1;
        reread.clear();
      }
      slice.length = timed.length = 0;
      lastCycle = null;
      continue;
    }
    pos++;
    totals[event.kind]++;
    if (event.failed) totals.failed++;
    const arg = symbols(canonical([event.tool, event.args]));
    const result = event.result;
    const token = symbols(canonical([arg, result, event.failed]));
    const step = {
      index: pos,
      source: event.source,
      tool: event.tool,
      kind: event.kind,
      failed: event.failed,
      epoch,
      arg,
      token,
      chars: event.maskedLength ?? result?.length ?? 0,
    };
    steps.push(step);
    if (budget && pos === budget)
      alerts.push({
        type: "budget",
        first: pos,
        at: pos,
        last: pos,
        period: 0,
      });
    // Missing evidence must never compare equal. A successful attempted edit is a boundary.
    if (!result?.trim() || event.args == null || event.kind === "write") {
      slice.length = timed.length = 0;
      lastCycle = null;
      prior = -1;
      reread.clear();
      continue;
    }
    if (event.kind === "read") {
      if (prior >= 0 && readHistory.get(token)?.epoch === prior) {
        const old = readHistory.get(token);
        reread.set(token, old.index);
        step.reread = old.index;
        if (reread.size === 2)
          alerts.push({
            type: "reread",
            at: pos,
            first: Math.min(...reread.values()),
            last: pos,
            period: 0,
          });
      }
      readHistory.set(token, { epoch, index: pos });
    }
    push(slice, options.commandOnly ? arg : token);
    if (timedSymbols) {
      const range = testTiming(event);
      let key = token;
      if (range) {
        const [from, to] = range;
        key = -timedSymbols(
          JSON.stringify([arg, result.slice(0, from), result.slice(to)]),
        );
      }
      push(timed, key);
    }
    // Prefer an exact match at this call, even over a shorter relaxed period.
    const exact = pattern(slice, repeats, period);
    const size = exact || (timedSymbols && pattern(timed, repeats, period));
    if (!size) {
      lastCycle = null;
      continue;
    }
    const match = exact ? undefined : "test-timing";
    if (
      lastCycle &&
      lastCycle.period === size &&
      lastCycle.last === pos - 1 &&
      lastCycle.match === match
    )
      lastCycle.last = pos;
    else {
      lastCycle = {
        type: "cycle",
        first: pos - size * repeats + 1,
        at: pos,
        last: pos,
        period: size,
      };
      if (match) lastCycle.match = match;
      alerts.push(lastCycle);
    }
  }
  return {
    format: trace.format,
    settings,
    steps,
    alerts,
    totals,
    usage: trace.usage,
    diagnostics: trace.diagnostics,
  };
}

export function inspect(input, options) {
  return analyze(parseTrace(input), options);
}
export function publicView(result) {
  // An allowlist keeps arbitrary tool names, paths, input and output out of the receipt.
  const { format, settings, alerts, totals, usage, diagnostics, steps } =
    result;
  return {
    schema: 1,
    format,
    settings,
    alerts,
    totals,
    usage,
    diagnostics,
    calls: steps.length,
    steps: steps.map(({ tool, ...step }) => step),
  };
}
export function brief(result) {
  const r = publicView(result);
  const lines = [
    "# LoopQuench · restart brief",
    "",
    r.format +
      " · " +
      r.calls +
      " calls · " +
      r.totals.write +
      " edit attempts · " +
      r.totals.compact +
      " compactions",
    "Use the original transcript locally for line/record numbers. Confirm the goal and last verified change before resuming.",
    "",
  ];
  for (const a of r.alerts.slice(0, 12)) {
    const where =
      "Calls " +
      a.first +
      "–" +
      a.last +
      " (record " +
      r.steps[a.at - 1].source +
      ")";
    lines.push(
      "- " +
        where +
        " · " +
        {
          cycle:
            a.match === "test-timing"
              ? "Repeated period " +
                a.period +
                " after ignoring test timing. Compare the failures before retrying."
              : "Repeated period " +
                a.period +
                ". Reuse the observation or change the query before retrying.",
          reread:
            "At least two unchanged reads crossed compaction. Preserve only the relevant excerpts.",
          budget: "Review the call budget before continuing.",
        }[a.type],
    );
  }
  if (!r.alerts.length)
    lines.push("No configured rule fired. Check the actual deliverable.");
  if (r.alerts.length > 12)
    lines.push("Additional findings omitted: " + (r.alerts.length - 12));
  if (Object.values(r.diagnostics).some(Boolean))
    lines.push(
      "Incomplete or ambiguous input. Check the source before relying on this summary.",
    );
  lines.push(
    "",
    "## Fill in before sharing",
    "- Goal:",
    "- Verified work and artifacts:",
    "- Next action:",
    "- Stop condition:",
    "",
    "Signals are observations. They do not prove failure, cost or work saved.",
  );
  return lines.join("\n");
}
