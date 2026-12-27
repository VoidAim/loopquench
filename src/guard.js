import { analyze, limits } from "./analyze.js";
import { canonical, parseTrace } from "./normalize.js";

const nonempty = (value) => typeof value === "string" && Boolean(value.trim());
const readInput = (value) =>
  value &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  nonempty(value.file_path);

// An audit can join asynchronous calls. A denial needs a much stronger
// guarantee: consecutive, unambiguous native calls and matching text results.
function singleRead(row) {
  const blocks = row?.message?.content;
  if (
    row?.type !== "assistant" ||
    (row.message?.role != null && row.message.role !== "assistant") ||
    !Array.isArray(blocks)
  )
    return null;
  const actions = blocks.filter((b) => !["text", "thinking"].includes(b.type));
  const call = actions[0];
  return actions.length === 1 &&
    call.type === "tool_use" &&
    call.name === "Read" &&
    nonempty(call.id) &&
    readInput(call.input)
    ? call
    : null;
}
function textResult(row, id) {
  const blocks = row?.message?.content;
  if (
    row?.type !== "user" ||
    (row.message?.role != null && row.message.role !== "user") ||
    !Array.isArray(blocks) ||
    blocks.length !== 1
  )
    return null;
  const result = blocks[0];
  if (
    result.type !== "tool_result" ||
    result.tool_use_id !== id ||
    ("is_error" in result && result.is_error !== false)
  )
    return null;
  const value = result.content;
  if (nonempty(value) && !["[]", "{}", "null"].includes(value.trim()))
    return canonical(value);
  if (
    Array.isArray(value) &&
    value.length &&
    value.every((b) => b.type === "text" && nonempty(b.text))
  )
    return canonical(value);
  return null;
}

export function preflight(request, transcript, settings = {}) {
  if (
    request?.hook_event_name !== "PreToolUse" ||
    request.tool_name !== "Read" ||
    !readInput(request.tool_input) ||
    !nonempty(request.session_id) ||
    !nonempty(request.tool_use_id)
  )
    return {};
  try {
    const trace = parseTrace(transcript, { pendingId: request.tool_use_id });
    if (
      trace.format !== "Claude Code" ||
      Object.values(trace.diagnostics).some(Boolean)
    )
      return {};
    // Keep physical line numbers aligned with parseTrace. Blank records are ambiguous.
    const lines = transcript
      .trimEnd()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line));
    if (
      lines.some(
        (r) =>
          r.isSidechain ||
          r.agentId ||
          ((r.sessionId != null || ["user", "assistant"].includes(r.type)) &&
            r.sessionId !== request.session_id),
      )
    )
      return {};
    const pending = singleRead(lines.at(-1));
    if (
      !pending ||
      pending.id !== request.tool_use_id ||
      canonical(pending.input) !== canonical(request.tool_input) ||
      lines
        .slice(0, -1)
        .some(
          (r) =>
            Array.isArray(r.message?.content) &&
            r.message.content.some(
              (b) => b.id === pending.id || b.tool_use_id === pending.id,
            ),
        )
    )
      return {};

    // Benchmark-only settings must never change intervention behavior.
    const report = analyze(trace, limits(settings));
    const hit = report.alerts.find(
      (a) => a.type === "cycle" && a.last === trace.commands,
    );
    if (!hit) return {};
    const count = hit.period * report.settings.repeats;
    const tail = trace.events.slice(-count);
    const start = lines.length - 2 * count;
    if (
      start < 1 ||
      tail.length !== count ||
      trace.events
        .slice(0, -count)
        .some((e) => e.tool && (!e.end || e.end >= start))
    )
      return {};
    const results = [];
    for (const [i, event] of tail.entries()) {
      const n = start + i * 2;
      if (
        event.source !== n ||
        event.end !== n + 1 ||
        event.tool !== "Read" ||
        event.failed
      )
        return {};
      const call = singleRead(lines[n - 1]);
      if (!call) return {};
      const value = textResult(lines[n], call.id);
      if (!value || (i >= hit.period && value !== results[i - hit.period]))
        return {};
      results.push(value);
    }
    if (canonical(tail.at(-hit.period).args) !== canonical(request.tool_input))
      return {};
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason:
          "LoopQuench observed " +
          report.settings.repeats +
          " identical read cycles (period " +
          hit.period +
          "). Use the previous result, narrow the range or request a fresh user instruction.",
      },
    };
  } catch {
    return {};
  }
}
