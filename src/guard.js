import { analyze } from "./analyze.js";
import { canonical, parseTrace } from "./normalize.js";

/** Only consider the next native Read. Never approve anything, or deny mutations.
 * Require complete, ordered Claude tool pairs with no concurrent outstanding calls.
 */
export function preflight(request, transcript, settings = {}) {
  if (
    request?.hook_event_name !== "PreToolUse" ||
    request.tool_name !== "Read" ||
    typeof request.tool_input?.file_path !== "string" ||
    !request.tool_input.file_path ||
    !request.session_id ||
    !request.tool_use_id
  )
    return {};
  try {
    const lines = transcript
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line));
    if (
      lines.some(
        (r) =>
          (r.sessionId || ["user", "assistant"].includes(r.type)) &&
          r.sessionId !== request.session_id,
      )
    )
      return {};
    // Asynchronous transcript writes can lag the agent. Never act on a stale prefix.
    const last = lines.at(-1);
    const calls = (row) =>
      row?.type === "assistant" && Array.isArray(row.message?.content)
        ? row.message.content.filter((b) => b.type === "tool_use")
        : [];
    const pending = calls(last);
    if (
      last?.sessionId !== request.session_id ||
      pending.length !== 1 ||
      pending[0].id !== request.tool_use_id ||
      pending[0].name !== "Read" ||
      canonical(pending[0].input) !== canonical(request.tool_input) ||
      lines
        .slice(0, -1)
        .some((r) => calls(r).some((b) => b.id === request.tool_use_id))
    )
      return {};
    if (lines.some((r) => r.isSidechain || r.agentId)) return {};
    const trace = parseTrace(transcript, { pendingId: request.tool_use_id });
    if (
      trace.format !== "Claude Code" ||
      Object.values(trace.diagnostics).some(Boolean)
    )
      return {};
    const report = analyze(trace, settings);
    const hit = report.alerts.find(
      (a) => a.type === "cycle" && a.last === trace.commands,
    );
    if (!hit) return {};
    const tail = trace.events.slice(-(hit.period * report.settings.repeats));
    if (
      tail.some(
        (e) => !e.result?.trim() || ["[]", "{}", "null"].includes(e.result),
      ) ||
      tail.length !== hit.period * report.settings.repeats ||
      tail.some(
        (e, i) =>
          e.tool !== "Read" ||
          e.failed ||
          !e.end ||
          (i > 0 && e.source <= tail[i - 1].end),
      )
    )
      return {};
    const next = tail[tail.length - hit.period];
    if (canonical(next.args) !== canonical(request.tool_input)) return {};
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
