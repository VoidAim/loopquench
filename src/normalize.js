/** Decode only observable events. Transcripts are data, never programs. */
export const LIMIT = 32 * 1024 * 1024;
export const MAX_EVENTS = 60000;
const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);
const text = (value) =>
  typeof value === "string" ? value : (JSON.stringify(value) ?? "");
export function canonical(value, depth = 0) {
  if (depth > 50) throw new Error("Tool arguments are nested too deeply");
  if (Array.isArray(value))
    return "[" + value.map((v) => canonical(v, depth + 1)).join(",") + "]";
  if (value && typeof value === "object")
    return (
      "{" +
      Object.keys(value)
        .sort()
        .map((k) => JSON.stringify(k) + ":" + canonical(value[k], depth + 1))
        .join(",") +
      "}"
    );
  return JSON.stringify(value) ?? "";
}
function decodeArgs(args) {
  if (typeof args !== "string") return args;
  try {
    return JSON.parse(args);
  } catch {
    return args;
  }
}
export function classify(tool, args) {
  if (
    /^(Read|Glob|Grep|LS|read_file|list_dir|list_files|search|open|read)$/i.test(
      tool,
    )
  )
    return "read";
  if (
    /^(Write|Edit|MultiEdit|NotebookEdit|apply_patch|write_file|create_file|replace)$/i.test(
      tool,
    )
  )
    return "write";
  const cmd = typeof args === "string" ? args : (args?.command ?? args?.cmd);
  if (typeof cmd !== "string") return "run";
  if (/^(edit|create|apply_patch|write_file)\b/.test(cmd)) return "write";
  if (
    /^(cat|head|tail|ls|pwd|grep|rg|find_file|search_file|search_dir|open|goto|scroll_up|scroll_down|git (diff|status|log|show))\b/.test(
      cmd,
    ) &&
    !/[;|>&\n]/.test(cmd)
  )
    return "read";
  return "run";
}
// Only strip metadata on a complete, recognized Codex exec envelope.
function codexBody(raw) {
  if (typeof raw !== "string") return { body: raw };
  const match = raw.match(
    /^(?:Chunk ID: [a-zA-Z0-9_-]+\r?\n)?Wall time: [0-9.]+ seconds\r?\nProcess exited with code (-?\d+)\r?\n(?:Original token count: \d+\r?\n)?Output:\r?\n([\s\S]*)$/,
  );
  if (!match) return { body: raw };
  return {
    body: /truncated|omitted due to/i.test(match[2])
      ? raw
      : "exit " + match[1] + "\n" + match[2],
    failed: Number(match[1]) !== 0,
  };
}
function signal(data, role, source) {
  return { kind: role, source, at: data.timestamp || null };
}

export function parseTrace(input, { pendingId = null } = {}) {
  if (
    typeof input !== "string" ||
    input.length > LIMIT ||
    new TextEncoder().encode(input).length > LIMIT
  )
    throw new Error("Expected text up to 32 MiB");
  let records,
    format = "",
    skipped = 0,
    unmatched = 0,
    partial = 0;
  const events = [],
    pending = new Map(),
    ids = new Set(),
    seenUsage = new Set(),
    formats = new Set();
  const usage = { input: 0, cached: 0, output: 0, samples: 0 };
  let cumulative = null,
    cap = false,
    commands = 0;
  function add(e) {
    if (events.length >= MAX_EVENTS) throw new Error("Event limit exceeded");
    events.push(e);
    return e;
  }
  function barrier(kind, source, data = {}) {
    return add(signal(data, kind, source));
  }
  function tool(name, args, source, at = null) {
    const obj = decodeArgs(args);
    canonical(obj, 1); // validate depth at import time, before persisting any trace
    const tool = typeof name === "string" && name ? name : "unknown";
    const kind = classify(tool, obj);
    commands++;
    return add({
      tool,
      args: obj,
      kind,
      source,
      at,
      result: null,
      failed: false,
    });
  }
  function begin(id, name, args, n, at) {
    if (id === pendingId && id !== null) return;
    if (!id || ids.has(id)) {
      unmatched++;
      barrier("gap", n);
      return;
    }
    ids.add(id);
    pending.set(id, tool(name, args, n, at));
  }
  function end(id, output, failed, n) {
    if (!pending.has(id)) {
      unmatched++;
      barrier("gap", n);
      return;
    }
    const e = pending.get(id);
    pending.delete(id);
    if (output == null) {
      unmatched++;
      return;
    }
    e.result = text(output);
    e.failed = Boolean(failed);
    e.end = n;
  }
  function tokens(u, id, mode) {
    if (!u || typeof u !== "object" || (id && seenUsage.has(id))) return;
    if (id) seenUsage.add(id);
    let cached = count(u.cache_read_input_tokens ?? u.cached_input_tokens);
    let received = count(u.input_tokens);
    let sent = count(u.output_tokens);
    if (mode === "claude")
      received += cached + count(u.cache_creation_input_tokens);
    if (mode === "cumulative") {
      const latest = [received, cached, sent];
      if (cumulative) {
        if (latest.some((v, i) => v < cumulative[i])) {
          cap = true;
          return;
        }
        [received, cached, sent] = latest.map((v, i) => v - cumulative[i]);
      }
      cumulative = latest;
    }
    if (!received && !sent && !cached) return;
    if (cached > received) cap = true;
    usage.input += received;
    usage.cached += cached;
    usage.output += sent;
    usage.samples++;
  }
  let parsed;
  try {
    parsed = JSON.parse(input);
  } catch {
    records = [];
    input.split(/\r?\n/).forEach((line, i) => {
      if (!line.trim()) return;
      try {
        records.push([i + 1, JSON.parse(line)]);
      } catch {
        records.push([i + 1, null]);
      }
    });
  }
  if (Array.isArray(parsed?.trajectory)) {
    format = "SWE-agent";
    const turns = parsed.trajectory;
    for (let i = 0; i < turns.length; i++) {
      const t = turns[i];
      if (!["ai", "assistant"].includes(t?.role)) continue;
      const matches = [
        ...String(t.text ?? t.content ?? "").matchAll(
          /```(?:bash|sh)?\r?\n([\s\S]*?)\r?\n```/g,
        ),
      ];
      const command = t.action || matches.at(-1)?.[1];
      const result =
        t.observation ??
        (["user", "tool"].includes(turns[i + 1]?.role)
          ? (turns[i + 1].text ?? turns[i + 1].content)
          : null);
      if (!command) {
        skipped++;
        barrier("gap", i + 1);
        continue;
      }
      const e = tool("shell", command, i + 1);
      if (result == null) {
        unmatched++;
        continue;
      }
      e.result = text(result);
    }
  } else if (
    parsed &&
    Array.isArray(parsed.messages) &&
    parsed.messages.some((m) => m?.parts)
  ) {
    format = "OpenCode";
    for (const [i, m] of parsed.messages.entries()) {
      if (m?.info?.role === "user") barrier("user", i + 1);
      for (const p of m?.parts || []) {
        if (p.type === "compaction") barrier("compact", i + 1);
        if (p.type !== "tool") continue;
        const e = tool(p.tool, p.state?.input, i + 1);
        e.failed = p.state?.status === "error";
        if (["completed", "error"].includes(p.state?.status))
          e.result = text(p.state?.output ?? p.state?.error);
        else unmatched++;
      }
    }
  } else {
    if (!records) {
      const rows = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.events)
          ? parsed.events
          : [parsed];
      records = rows.map((v, i) => [i + 1, v]);
    }
    const detailed = records.some(
      ([, r]) =>
        r?.type === "token_usage_record" &&
        r.payload?.response_id &&
        r.payload?.usage,
    );
    let currentSession;
    for (const [n, r] of records) {
      if (!r || typeof r !== "object") {
        partial++;
        barrier("gap", n);
        continue;
      }
      const session =
        r.sessionId || (r.type === "session_meta" ? r.payload?.id : null);
      if (session && currentSession && currentSession !== session) {
        cap = true;
        unmatched += pending.size;
        pending.clear();
        ids.clear();
        barrier("user", n, r);
      }
      if (session) currentSession = session;
      const p = r.payload || {};
      if (r.type === "token_usage_record") {
        formats.add("Codex");
        if (p.response_id) tokens(p.usage, "codex:" + p.response_id, "record");
        else cap = true;
        continue;
      }
      if (r.type === "response_item") {
        formats.add("Codex");
        if (["function_call", "custom_tool_call"].includes(p.type))
          begin(p.call_id, p.name, p.arguments ?? p.input, n, r.timestamp);
        else if (
          ["function_call_output", "custom_tool_call_output"].includes(p.type)
        ) {
          const { body, failed } = codexBody(p.output);
          end(p.call_id, body, p.is_error || failed, n);
        } else if (p.type === "message" && p.role === "user")
          barrier("user", n, r);
        else if (!["reasoning", "message"].includes(p.type)) {
          skipped++;
          barrier("gap", n);
        }
      } else if (r.type === "event_msg") {
        formats.add("Codex");
        if (p.type === "token_count" && !detailed) {
          const u = p.info?.total_token_usage;
          if (u) tokens(u, null, "cumulative");
          else if (p.info?.last_token_usage) cap = true;
        }
        if (p.type === "user_message") barrier("user", n, r);
        if (p.type === "context_compacted") barrier("compact", n, r);
      } else if (r.type === "compacted") {
        formats.add("Codex");
        barrier("compact", n, r);
      } else if (r.type === "turn_context" || r.type === "session_meta") {
        formats.add("Codex");
        if (r.type === "session_meta" && commands) {
          cap = true;
          barrier("user", n, r);
        }
      } else if (r.message && ["assistant", "user"].includes(r.type)) {
        formats.add("Claude Code");
        const m = r.message;
        if (r.type === "assistant") tokens(m.usage, m.id, "claude");
        const parts = Array.isArray(m.content) ? m.content : [];
        if (
          r.type === "user" &&
          (!parts.some((p) => p.type === "tool_result") ||
            parts.some((p) => p.type === "text"))
        )
          barrier("user", n, r);
        for (const block of parts) {
          if (block.type === "tool_use")
            begin(block.id, block.name, block.input, n, r.timestamp);
          if (block.type === "tool_result")
            end(block.tool_use_id, block.content, block.is_error, n);
        }
      } else if (r.type === "system" && r.subtype === "compact_boundary") {
        formats.add("Claude Code");
        barrier("compact", n, r);
      } else if (r.type === "tool" && typeof r.tool === "string") {
        formats.add("LoopQuench");
        const e = tool(r.tool, r.input, n, r.timestamp);
        if (r.output == null) unmatched++;
        else e.result = text(r.output);
        e.failed = r.error === true;
        tokens(r.usage, r.id, "standard");
      } else if (["compact", "user"].includes(r.type)) {
        formats.add("LoopQuench");
        barrier(r.type, n, r);
      } else if (
        ![
          "system",
          "progress",
          "file-history-snapshot",
          "queue-operation",
          "last-prompt",
          "session-id",
          "summary",
          "pr-link",
          "attachment",
        ].includes(r.type)
      ) {
        skipped++;
        barrier("gap", n);
      }
    }
    format = [...formats].join(" + ");
  }
  if (!commands && !usage.samples)
    throw new Error("No supported tool calls found");
  return {
    events,
    format,
    commands,
    usage,
    diagnostics: {
      skipped,
      partial,
      unmatched: unmatched + pending.size,
      usageUncertain: cap,
      mixed: formats.size > 1,
    },
  };
}
