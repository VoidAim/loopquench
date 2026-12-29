import {
  hotspots,
  LIMIT,
  parseTrace,
  analyze,
  publicView,
  brief,
} from "../src/index.js";
import { scenario } from "../examples/demo.js";
import { testTiming } from "../src/test-timing.js";
import timedTests from "../examples/timed-tests.jsonl";
import { load, save, remove, identifier } from "./storage.js";
import replays from "../examples/replays.json";
import benchmark from "../docs/research/benchmark.json";

const $ = (selector) => document.querySelector(selector);
const t = (en, cn) => (chinese ? cn : en);
let chinese = navigator.language.startsWith("zh");
const opts = { repeats: 3, period: 8, budget: 0 };
const examples = [
  ["loop", "Checkout loop", "结算模块循环"],
  ["test-timing", "Timed test failures", "测试计时差异"],
  ["fixed", "Focused repair", "聚焦修复"],
  ["retry", "Build retries", "构建重试"],
];
const runs = examples.map(([id, name, cn]) => ({
  id,
  name,
  cn,
  demo: true,
  trace: parseTrace(id === "test-timing" ? timedTests : scenario(id)),
}));
const timingDemo = runs.find((r) => r.id === "test-timing");
// Show raw durations only for this built-in demo. Imported results stay folded.
const demoTimes = timingDemo.trace.events.map((event) => {
  const range = testTiming(event);
  return range ? event.result.slice(...range) + "s" : "";
});
for (const r of replays) {
  const trace = parseTrace(scenario());
  trace.format = "SWE-agent";
  trace.commands = r.records.length;
  trace.usage = { input: 0, cached: 0, output: 0, samples: 0 };
  trace.diagnostics.unmatched = 1;
  trace.events = r.records.map(
    ([source, kind, arg, token, maskedLength], i) => ({
      source,
      kind,
      tool: "shell",
      args: { alias: arg },
      maskedLength,
      failed: false,
      result: i === r.records.length - 1 ? null : "Alias " + token,
    }),
  );
  runs.push({
    id: "public-" + r.id,
    name: "#" + r.id + (r.target ? " · Resolved" : " · Unresolved"),
    cn: "#" + r.id + (r.target ? " · 已解决" : " · 未解决"),
    masked: true,
    trace,
  });
}
let active = location.hash === "#test-timing" ? timingDemo : runs[0],
  report = analyze(active.trace),
  view = "review",
  selected = 0,
  comparison = "fixed",
  cursor = 0,
  toastTimer;
const dialog = $("#dialog");
function el(tag, cls = "", ...items) {
  const n = document.createElement(tag);
  n.className = cls;
  n.append(...items.filter((v) => v != null));
  return n;
}
const div = (cls, ...items) => el("div", cls, ...items);
const note = (text) => el("p", "note", text);
const nameOf = (r) => (chinese && r.cn ? r.cn : r.name);
const number = (n) => n.toLocaleString("en-US");
const title = (big, small) =>
  div("heading", el("h2", "", big), small ? note(small) : null);
const button = (text, fn, cls = "") => {
  const b = el("button", cls, text);
  b.type = "button";
  b.onclick = fn;
  return b;
};
function say(text) {
  clearTimeout(toastTimer);
  $("#toast").textContent = text;
  $("#toast").hidden = false;
  toastTimer = setTimeout(() => {
    $("#toast").hidden = true;
  }, 4000);
}
function stats(titles, values) {
  return titles.map((s, i) =>
    div("metric", el("span", "", s), el("strong", "", values[i])),
  );
}
function select(values, current, onPick, label) {
  const control = el("select");
  control.setAttribute("aria-label", label);
  values.forEach(([id, text]) => control.add(new Option(text, id)));
  control.value = current;
  control.onchange = () => onPick(control.value);
  return control;
}
function listenDrop() {
  window.addEventListener("dragover", (e) => {
    e.preventDefault();
  });
  window.addEventListener("drop", async (e) => {
    e.preventDefault();
    if (dialog.open) dialog.close();
    await importFiles(e.dataTransfer.files);
  });
}
function popup(heading, ...nodes) {
  dialog.replaceChildren(
    div(
      "spread",
      el("h2", "", heading),
      button(t("Close", "关闭"), () => dialog.close(), "plain"),
    ),
    ...nodes,
  );
  dialog.showModal();
}
async function importRun(name, raw, id, stored = false) {
  const key = id || (await identifier(raw));
  const found = runs.find((r) => r.id === key);
  if (found) return [found, false];
  const trace = parseTrace(raw);
  if (!trace.commands)
    throw new Error("Usage-only files are supported in the CLI");
  const run = { id: key, name, trace, raw, stored };
  runs.unshift(run);
  return [run, true];
}
async function importFiles(files) {
  if (!files.length) return;
  let first,
    count = 0,
    duplicates = 0,
    errors = 0;
  for (const f of files) {
    try {
      if (f.size > LIMIT) throw new Error();
      const [run, added] = await importRun(f.name, await f.text());
      first ??= run;
      added ? count++ : duplicates++;
    } catch {
      errors++;
    }
  }
  if (first) activate(first);
  const msg = t(
    count +
      " imported · " +
      duplicates +
      " duplicates · " +
      errors +
      " unreadable",
    count + " 个已导入 · " + duplicates + " 个重复 · " + errors + " 个无法读取",
  );
  if (errors)
    popup(
      t("Import report", "导入结果"),
      el("p", "", msg),
      note(
        t(
          "Use supported UTF-8 JSON or JSONL with tool calls, up to 32 MiB per file. No files were uploaded.",
          "请使用包含工具调用的 UTF-8 JSON 或 JSONL，每个文件不超过 32 MiB。文件未上传。",
        ),
      ),
    );
  else say(msg);
}
function openImport() {
  const files = el("input");
  files.type = "file";
  files.multiple = true;
  files.accept = ".json,.jsonl,.ndjson,.txt";
  files.onchange = () => {
    dialog.close();
    importFiles(files.files);
  };
  const box = el("textarea");
  box.rows = 5;
  box.placeholder = t(
    "Or paste JSON / JSONL here",
    "也可在这里粘贴 JSON 或 JSONL",
  );
  const paste = button(
    t("Analyze pasted trace", "分析粘贴记录"),
    async () => {
      const raw = box.value;
      dialog.close();
      await importFiles([new File([raw], t("Pasted trace", "粘贴记录"))]);
    },
    "solid",
  );
  popup(
    t("Import traces", "导入运行记录"),
    note(
      t(
        "Drop files anywhere or choose them below. Runs stay in memory until you explicitly save them.",
        "可拖放文件到页面任意位置，或在下方选择。只有主动保存后才写入本机。",
      ),
    ),
    div(
      "file",
      el("strong", "", t("Choose one or more files", "选择一个或多个文件")),
      files,
    ),
    note(
      t(
        "Codex rollouts, Claude Code transcripts, OpenCode exports, SWE-agent trajectories or LoopQuench JSONL. 32 MiB per file.",
        "支持 Codex、Claude Code、OpenCode、SWE-agent 或 LoopQuench 格式，单文件上限 32 MiB。",
      ),
    ),
    box,
    paste,
  );
}
dialog.addEventListener("close", () => {
  if (!dialog.open) dialog.replaceChildren();
});
function activate(r) {
  const nextReport = analyze(r.trace, opts);
  active = r;
  selected = 0;
  cursor = 0;
  view = "review";
  if (comparison === active.id)
    comparison = runs.find((other) => other !== active).id;
  refresh(nextReport);
}
async function persist() {
  const r = active;
  popup(
    t("Save the full transcript?", "在本机保存原始记录？"),
    note(
      t(
        "Includes raw prompts, code, tool output and possible credentials. Stored unencrypted in this browser profile. Only save on a trusted device.",
        "包含原始提示、代码、工具返回和可能存在的凭证。数据未加密，保存在当前浏览器配置中，请限可信设备使用。",
      ),
    ),
    button(
      t("Save locally", "保存到本机"),
      async () => {
        try {
          await save({ id: r.id, name: r.name, raw: r.raw });
          r.stored = true;
          refresh();
          say(t("Saved in this browser", "已保存到此浏览器"));
        } catch {
          say(
            t(
              "Storage unavailable. Run is still in memory.",
              "本机存储不可用，记录仍在内存中。",
            ),
          );
        }
        dialog.close();
      },
      "solid",
    ),
  );
}
async function forget() {
  const r = active;
  popup(
    t("Remove this run?", "移除这次记录？"),
    note(
      t(
        "Deletes the saved browser copy and closes this trace. Your original file is untouched.",
        "删除浏览器中的副本并关闭此记录。原始文件保持不变。",
      ),
    ),
    button(
      t("Remove", "确认移除"),
      async () => {
        try {
          if (r.stored) await remove(r.id);
          runs.splice(runs.indexOf(r), 1);
          comparison = "fixed";
          activate(runs.find((x) => x.demo));
          dialog.close();
        } catch {
          say(t("Could not remove this browser copy", "无法删除本机副本"));
        }
      },
      "danger",
    ),
  );
}
function download(filename, data) {
  const a = el("a");
  a.download = filename;
  a.href = URL.createObjectURL(
    new Blob([data], { type: "application/octet-stream" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const signalLabel = (a) =>
  ({
    cycle: t("Repeated sequence", "重复序列"),
    "test-timing": t("Repeat after ignoring timing", "忽略计时后重复"),
    reread: t("Read after compaction", "压缩后重读"),
    budget: t("Call budget reached", "达到调用预算"),
  })[a.match ?? a.type];
const kinds = () => ({
  read: t("Read", "读取"),
  write: t("Edit attempt", "编辑尝试"),
  run: t("Other tool", "其他工具"),
});
function shelf() {
  $("#language").textContent = chinese ? "English" : "中文";
  $("#import").textContent = t("+  Import traces", "+  导入运行记录");
  const groups = [];
  for (const group of ["user", "demo", "public"]) {
    const list = runs.filter(
      (r) => (r.demo ? "demo" : r.masked ? "public" : "user") === group,
    );
    if (!list.length) continue;
    groups.push(
      el(
        "h3",
        "",
        group === "demo"
          ? t("Sample runs", "示例记录")
          : group === "public"
            ? t("Public replays", "公开轨迹")
            : t("Your runs", "我的记录"),
      ),
    );
    for (const r of list) {
      const b = button(
        div(
          "runName",
          el("strong", "", nameOf(r)),
          el(
            "small",
            "",
            number(r.trace.commands) +
              t(" calls", " 次调用") +
              (r.stored ? t(" · saved", " · 已保存") : ""),
          ),
        ),
        () => activate(r),
        "sideRun",
      );
      if (active === r) b.setAttribute("aria-current", "true");
      groups.push(b);
    }
  }
  $("#library").replaceChildren(...groups);
}
function refresh(nextReport) {
  $("#toast").hidden = true;
  document.documentElement.lang = chinese ? "zh-CN" : "en";
  report = nextReport ?? analyze(active.trace, opts);
  if (!report.alerts[selected]) selected = 0;
  shelf();
  $("#name").textContent = nameOf(active);
  $("#subtitle").textContent =
    (active.demo ? t("Synthetic example", "模拟样例") : active.trace.format) +
    "  /  " +
    t("Processed in this tab", "在本地标签页内处理") +
    (opts.ignoreTestTiming
      ? t("  /  Test timing ignored", "  /  已忽略测试计时")
      : "");
  const controls = [];
  if (!active.demo && !active.masked) {
    if (!active.stored)
      controls.push(button(t("Save locally", "本地保存"), persist));
    controls.push(button(t("Remove", "移除"), forget));
  }
  controls.push(
    button(t("Export receipt", "导出报告"), () =>
      download("loopquench.json", JSON.stringify(publicView(report), null, 2)),
    ),
  );
  $("#actions").replaceChildren(...controls);
  const d = report.diagnostics;
  $("#notices").replaceChildren();
  if (active.masked) {
    const source = el("a", "", "Nebius SWE-agent");
    source.href =
      "https://huggingface.co/datasets/nebius/SWE-agent-trajectories/tree/68195a1450865274106246d0d0296a1d6807b88e";
    const license = el("a", "", "CC BY 4.0");
    license.href = "https://creativecommons.org/licenses/by/4.0/";
    for (const link of [source, license]) {
      link.rel = "noreferrer";
      link.target = "_blank";
    }
    $("#notices").append(
      div(
        "warning",
        source,
        " · ",
        license,
        " · ",
        t(
          "Masked replay. Anonymous IDs replace inputs and results. The final call has no recorded result.",
          "公开记录经脱敏改编，匿名编号代替输入和结果。最后一次调用未记录结果。",
        ),
      ),
    );
  } else if (Object.values(d).some(Boolean))
    $("#notices").append(
      div(
        "warning",
        t(
          "Partial evidence. Skipped / malformed / unpaired",
          "数据不完整。跳过 / 异常 / 未配对",
        ) +
          "  " +
          [d.skipped, d.partial, d.unmatched].join(" / ") +
          (d.usageUncertain ? t(" · uncertain usage", " · 用量不确定") : "") +
          (d.mixed ? t(" · multiple formats", " · 多种格式") : ""),
      ),
    );
  const u = report.usage;
  $("#numbers").replaceChildren(
    ...stats(
      [
        t("Tool calls", "工具调用"),
        t("Findings", "待复核"),
        t("Edit attempts", "编辑尝试"),
        t("Reported tokens", "记录的 Token"),
        t("Cached input", "缓存输入"),
      ],
      [
        number(report.steps.length),
        report.alerts.length,
        report.totals.write,
        u.samples ? number(u.input + u.output) : "—",
        u.samples ? number(u.cached) : "—",
      ],
    ),
  );
  const tabs = {
    review: t("Replay", "回放"),
    hot: t("Hotspots", "重复热点"),
    calls: t("All calls", "全部调用"),
    compare: t("Compare", "对比"),
    resume: t("Restart brief", "接续任务"),
    lab: t("Rule lab", "规则实验"),
  };
  $("#tabs").replaceChildren(
    ...Object.entries(tabs).map(([id, text]) => {
      const b = button(
        text,
        () => {
          view = id;
          refresh();
          $("#tabs [aria-current]").focus({ preventScroll: true });
        },
        "tab",
      );
      if (id === view) b.setAttribute("aria-current", "page");
      return b;
    }),
  );
  $("#workspace").replaceChildren(
    { review, hot, calls, compare, resume, lab }[view](),
  );
  $("#boundaries").textContent = t(
    "Review signals, not a bill. Cached tokens are included in input. A dash means no supported usage counters.",
    "信号需要人工复核。缓存已计入输入。横线表示缺少可用计数，无法据此计算账单。",
  );
}
function graph(r, mark, onPick) {
  const N = r.steps.length;
  const timed = onPick && active === timingDemo;
  const root = div(timed ? "track has-duration" : "track");
  const slots = Math.min(N, 90);
  const annotated = new Set();
  for (const a of r.alerts) annotated.add(a.at);
  const segments = Array.from({ length: slots }, (_, i) => {
    const window = r.steps.slice(
      Math.floor((i * N) / slots),
      Math.floor(((i + 1) * N) / slots),
    );
    const flagged = window.find((s) => annotated.has(s.index));
    const step = flagged || window.find((s) => s.failed) || window[0];

    const cut = window.some(
      (s) => s.index > 1 && r.steps[s.index - 2].epoch !== s.epoch,
    );
    const bar = div(
      "bar " + step.kind + (flagged ? " flagged" : "") + (cut ? " cut" : ""),
    );
    bar.style.setProperty(
      "--h",
      Math.min(92, 25 + 8 * Math.log2(step.chars + 1)) + "%",
    );
    const span = window[0].index + "–" + window.at(-1).index;
    bar.title = "#" + span + " · " + kinds()[step.kind];
    if (timed) bar.append(el("span", "duration", demoTimes[step.index - 1]));
    if (mark >= window[0].index && mark <= window.at(-1).index)
      bar.classList.add("current");
    if (onPick) bar.onclick = () => onPick(step.index);
    return bar;
  });
  root.append(...segments);
  return root;
}
function evidence(step) {
  const e = active.trace.events.filter((x) => x.tool)[step.index - 1];
  const summary = el(
    "details",
    "evidence",
    el(
      "summary",
      "",
      active.masked
        ? t("Show anonymous IDs", "查看匿名编号")
        : t("Reveal raw input & output", "查看原始参数和结果"),
    ),
  );
  summary.ontoggle = () => {
    summary.querySelector("pre")?.remove();
    if (summary.open) {
      const raw =
        JSON.stringify(e?.args, null, 2) +
        "\n\n" +
        (e?.result ?? t("No paired result", "未配对到结果"));
      // The failure summary is at the end of a test run. Keep the preview
      // bounded, and only put the original text into the DOM on demand.
      const long = raw.length > 6000;
      const excerpt = long
        ? raw.slice(0, 3000) +
          t("\n… middle omitted …\n", "\n… 中间部分已省略 …\n") +
          raw.slice(-3000)
        : raw;
      const pre = el("pre", "", excerpt);
      summary.append(pre);
      if (long && testTiming(e)) pre.scrollTop = pre.scrollHeight;
    }
  };
  return summary;
}
function inspectCall(n) {
  const s = report.steps[n - 1];
  if (!s) return div("");
  const twin = report.steps
    .filter((other) => other.token === s.token)
    .map((x) => "#" + x.index);
  return div(
    "inspection",
    div(
      "spread",
      el("strong", "mono", "#" + n + "  " + s.tool),
      el("small", "", t("Record ", "记录 ") + s.source),
    ),
    note(
      kinds()[s.kind] +
        " · " +
        number(s.chars) +
        t(" result characters", " 个结果字符") +
        (s.failed ? t(" · error", " · 错误") : ""),
    ),
    s.chars && twin.length > 1
      ? note(
          t("Same input and result at ", "同参数和结果出现于 ") +
            twin.slice(0, 10).join(", ") +
            (twin.length > 10 ? " …" : ""),
        )
      : null,
    evidence(s),
  );
}
function timingOption(instant) {
  const input = el("input");
  input.type = "checkbox";
  input.name = "ignoreTestTiming";
  input.checked = Boolean(opts.ignoreTestTiming);
  input.setAttribute("aria-describedby", "timing-hint");
  if (instant)
    input.onchange = () => {
      opts.ignoreTestTiming = input.checked;
      cursor = selected = 0;
      refresh();
      ($("input[name=ignoreTestTiming]") ?? $("#tabs [aria-current]")).focus({
        preventScroll: true,
      });
    };
  const hint = note(
    instant && active === timingDemo
      ? t(
          "Five runs failed the same test. Only the elapsed seconds changed.",
          "同一测试失败了五次，只有耗时不同。",
        )
      : t(
          "Compare failed unittest and pytest runs without the elapsed seconds in their summaries. Raw results stay intact.",
          "对比失败的 unittest 和 pytest 结果时，忽略摘要中的运行秒数。原始结果保持不变。",
        ),
  );
  if (instant && opts.ignoreTestTiming) {
    const first = report.alerts.find((a) => a.match === "test-timing");
    hint.textContent = first
      ? t(
          "First timing match at call #" +
            first.at +
            ". Review the original output below.",
          "第 " + first.at + " 次调用首次匹配。可在下方核对原始结果。",
        )
      : t(
          "No additional matches after ignoring test timing.",
          "忽略测试耗时后没有发现新的匹配。",
        );
  }
  hint.id = "timing-hint";
  return div(
    "timing",
    el("label", "", input, t("Ignore test timing", "忽略测试计时")),
    hint,
  );
}
function review() {
  const r = report,
    focus = r.alerts[selected],
    at = cursor || focus?.at || 1;
  const panel = div("panel");
  const setCursor = (n) => {
    cursor = n;
    update(n);
  };
  const slider = el("input", "scrubber");
  slider.type = "range";
  slider.min = "1";
  slider.max = String(r.steps.length);
  slider.value = String(at);
  slider.setAttribute("aria-label", t("Inspect call", "检查调用"));
  slider.oninput = () => setCursor(Number(slider.value));
  const timeline = div(""),
    viewer = div(""),
    position = el("code");
  function update(n) {
    position.textContent = "#" + n + " / " + r.steps.length;
    slider.value = String(n);
    timeline.replaceChildren(graph(r, n, setCursor));
    viewer.replaceChildren(inspectCall(n));
  }
  update(at);
  panel.append(
    div("spread", el("h2", "", t("Tool activity", "工具活动")), position),
    timeline,
    slider,
    div(
      "legend",
      ...Object.entries({ ...kinds(), flagged: t("Finding", "信号") }).map(
        ([k, v]) => el("span", k, v),
      ),
    ),
    note(
      active === timingDemo
        ? t(
            "The labels show test duration. The five results have the same length.",
            "上方数值是测试耗时。五次返回的内容长度相同。",
          )
        : t(
            "Height reflects result length. Vertical lines separate conversation segments.",
            "高度反映结果长度，竖线表示会话片段的边界。",
          ),
    ),
  );
  if (opts.ignoreTestTiming || active.trace.events.some(testTiming))
    panel.append(timingOption(true));
  const cards = div("findings");
  r.alerts.slice(0, 200).forEach((a, i) => {
    const block = button(
      div(
        "signalText",
        el("strong", "", signalLabel(a)),
        el(
          "small",
          "",
          t("Calls ", "调用 ") +
            a.first +
            "–" +
            a.last +
            (a.period ? t(" · period ", " · 周期 ") + a.period : ""),
        ),
      ),
      () => {
        selected = i;
        cursor = 0;
        $("#workspace").replaceChildren(review());
        const b = $(".signal[aria-pressed=true]");
        b.focus({ preventScroll: true });
        b.scrollIntoView({ block: "nearest" });
      },
      "signal " + a.type,
    );
    block.prepend(el("span", "index", "#" + a.at));
    block.setAttribute("aria-pressed", String(i === selected));
    cards.append(block);
  });
  if (r.alerts.length > 200)
    cards.append(
      note(
        t(
          "Showing the first 200. Export for all findings.",
          "显示前 200 项。导出报告可查看全部。",
        ),
      ),
    );
  if (!r.alerts.length)
    cards.append(
      note(
        t(
          "No rules fired. Check the final deliverable separately.",
          "没有规则命中，请另行核对交付物。",
        ),
      ),
    );
  const details = div("panel detail");
  if (focus) {
    const summary = {
      "test-timing": t(
        "By call #" +
          focus.at +
          ", the sequence had repeated " +
          opts.repeats +
          " times with only the reported test durations changing.",
        "到第 " +
          focus.at +
          " 次调用，这组操作已重复 " +
          opts.repeats +
          " 次，只有测试耗时不同。",
      ),
      cycle: t(
        "The same " +
          focus.period +
          "-call sequence returned identical results " +
          opts.repeats +
          " times by call " +
          focus.at +
          ".",
        "到第 " +
          focus.at +
          " 次调用，长度为 " +
          focus.period +
          " 的序列已连续 " +
          opts.repeats +
          " 次返回相同结果。",
      ),
      reread: t(
        "At least two identical reads returned the same content across a context compaction.",
        "上下文压缩前后，至少两次读取的参数和结果完全相同。",
      ),
      budget: t(
        "The configured call budget was reached.",
        "已达到设定的调用次数。",
      ),
    };
    details.append(
      el("h2", "", signalLabel(focus)),
      el("p", "", summary[focus.match ?? focus.type]),
    );
    if (focus.period) {
      const grid = div("seq");
      for (let i = 0; i < opts.repeats; i++) {
        const row = div("seqrow");
        for (let j = 0; j < focus.period; j++) {
          const n = focus.first + i * focus.period + j;
          let label = "#" + n;
          if (active === timingDemo) label += " · " + demoTimes[n - 1];
          const b = button(label, () => setCursor(n), "callchip");
          b.title = r.steps[n - 1].tool;
          row.append(b);
        }
        grid.append(row);
      }
      details.append(grid);
    }
    details.append(
      note(
        focus.match === "test-timing"
          ? t(
              "Check the original error and change the test input or fix before retrying.",
              "先查看原始错误，再修改测试输入或修复代码后重试。",
            )
          : focus.type === "budget"
            ? t(
                "Decide whether the next call is worth running.",
                "检查是否还需要继续。",
              )
            : t(
                "Reuse the last result, narrow the range, or check for an external change before retrying.",
                "先复用已有结果、缩小读取范围，或核对外部状态是否改变。",
              ),
      ),
    );
  } else details.append(el("h2", "", t("Selected call", "所选调用")));
  details.append(viewer);
  return div(
    "stack",
    panel,
    div(
      "split",
      div(
        "panel",
        div(
          "spread",
          el("h2", "", t("Findings", "信号")),
          button(
            t("Tune rules", "调整规则"),
            () => {
              view = "lab";
              refresh();
            },
            "plain",
          ),
        ),
        cards,
      ),
      details,
    ),
  );
}
function calls() {
  const list = div("calllist"),
    search = el("input"),
    summary = el("span", "muted");
  const type = select(
    [
      ["", t("All kinds", "全部类型")],
      ...Object.entries(kinds()),
      ["failed", t("Errors", "返回错误")],
      ["same", t("Repeated results", "结果重复")],
    ],
    "",
    () => paint(0),
    t("Call type", "调用类型"),
  );
  search.type = "search";
  search.placeholder = t("Search tool names and inputs", "搜索工具名和参数");
  const freq = new Map();
  for (const s of report.steps) freq.set(s.token, (freq.get(s.token) || 0) + 1);
  const events = active.trace.events.filter((x) => x.tool);
  search.oninput = () => paint(0);
  function paint(offset) {
    const q = search.value.toLowerCase();
    const matches = report.steps.filter(
      (s, i) =>
        (!type.value ||
          s.kind === type.value ||
          (type.value === "failed" && s.failed) ||
          (type.value === "same" && s.chars && freq.get(s.token) > 1)) &&
        (!q ||
          s.tool.toLowerCase().includes(q) ||
          String(JSON.stringify(events[i].args)).toLowerCase().includes(q)),
    );
    summary.textContent =
      number(matches.length) + " / " + number(report.steps.length);
    const rows = matches.slice(offset, offset + 40).map((s) => {
      const row = el("details", "callrow");
      row.append(
        el(
          "summary",
          "",
          el("code", "index", "#" + s.index),
          el("strong", "mono", s.tool),
          el("span", "muted", s.failed ? t("Error", "失败") : kinds()[s.kind]),
          el("span", "muted", number(s.chars) + t(" chars", " 字符")),
        ),
      );
      row.ontoggle = () => {
        if (row.open && row.children.length === 1)
          row.append(inspectCall(s.index));
      };
      return row;
    });
    list.replaceChildren(...rows);
    if (!matches.length)
      list.append(note(t("No matching calls", "没有匹配项")));
    const prev = button(t("Previous", "上一页"), () => paint(offset - 40)),
      next = button(t("Next", "下一页"), () => paint(offset + 40));
    prev.disabled = offset === 0;
    next.disabled = offset + 40 >= matches.length;
    if (matches.length > 40)
      list.append(
        div(
          "spread",
          prev,
          el(
            "code",
            "",
            1 + offset + "–" + Math.min(matches.length, offset + 40),
          ),
          next,
        ),
      );
  }
  paint(0);
  return div(
    "panel",
    div("spread", el("h2", "", t("Call ledger", "调用清单")), summary),
    div("controls", search, type),
    list,
  );
}
function compare() {
  const choices = runs.filter((r) => r !== active);
  const other = choices.find((r) => r.id === comparison) || choices[0];
  const reference = analyze(other.trace, opts);
  const choose = select(
    choices.map((r) => [r.id, nameOf(r)]),
    other.id,
    (id) => {
      comparison = id;
      refresh();
    },
    t("Compare against", "对比记录"),
  );
  const table = el("table");
  table.append(
    el(
      "thead",
      "",
      el(
        "tr",
        "",
        ...[
          t("Measure", "指标"),
          t("Current", "当前"),
          t("Other", "对照"),
          t("Delta", "差值"),
        ].map((x) => el("th", "", x)),
      ),
    ),
  );
  const body = el("tbody");
  for (const [name, get] of [
    [t("Calls", "调用"), (r) => r.steps.length],
    [t("Signals", "信号"), (r) => r.alerts.length],
    ...(opts.ignoreTestTiming
      ? [
          [
            t("Ignoring timing", "忽略计时后匹配"),
            (r) => r.alerts.filter((a) => a.match === "test-timing").length,
          ],
        ]
      : []),
    [t("Edit attempts", "编辑尝试"), (r) => r.totals.write],
    [t("Tool errors", "工具错误"), (r) => r.totals.failed],
    [t("Compactions", "压缩"), (r) => r.totals.compact],
    [
      t("Reported input", "记录的输入"),
      (r) => (r.usage.samples ? r.usage.input : null),
    ],
    [
      t("Reported output", "记录的输出"),
      (r) => (r.usage.samples ? r.usage.output : null),
    ],
  ]) {
    const a = get(report),
      b = get(reference),
      delta = a == null || b == null ? "—" : (a > b ? "+" : "") + number(a - b);
    body.append(
      el(
        "tr",
        "",
        ...[
          name,
          a == null ? "—" : number(a),
          b == null ? "—" : number(b),
          delta,
        ].map((x) => el("td", "", x)),
      ),
    );
  }
  table.append(body);
  return div(
    "stack",
    div(
      "panel",
      div("spread", el("h2", "", t("Compare with", "选择对照")), choose),
      div(
        "split",
        div("plot", el("strong", "", nameOf(active)), graph(report)),
        div("plot", el("strong", "", nameOf(other)), graph(reference)),
      ),
    ),
    div(
      "panel",
      table,
      note(
        t(
          "Current minus comparison. Each plot fills its own width. Different tasks, models or logging settings can explain a difference.",
          "差值为当前记录减去对照记录。图表分别铺满宽度。任务、模型和记录方式的差异都可能影响结果。",
        ),
      ),
    ),
  );
}
function resume() {
  const raw = el("textarea", "brief");
  raw.value = active.draft ?? brief(report);
  raw.oninput = () => {
    active.draft = raw.value;
  };
  raw.setAttribute("aria-label", t("Restart brief", "交接稿"));
  const reset = button(t("Rebuild draft", "重新生成"), () => {
    popup(
      t("Replace this draft?", "覆盖当前草稿？"),
      note(
        t(
          "This discards your edits and uses the current rule settings.",
          "已有修改将丢失，将按当前规则重新生成。",
        ),
      ),
      button(
        t("Replace", "覆盖"),
        () => {
          delete active.draft;
          dialog.close();
          refresh();
        },
        "solid",
      ),
    );
  });
  const copy = button(
    t("Copy text", "复制内容"),
    async () => {
      try {
        await navigator.clipboard.writeText(raw.value);
        say(t("Copied", "已复制"));
      } catch {
        raw.select();
        say(t("Select Copy to copy the text.", "请手动复制选定内容。"));
      }
    },
    "solid",
  );
  return div(
    "panel",
    title(
      t("Resume with evidence", "带着证据继续"),
      t(
        "This draft excludes prompts, commands, paths and raw results. Fill in the missing context and review before sharing. Draft edits stay in this tab only.",
        "默认排除提示词、命令、路径和原始结果。请补充背景并检查后再分享。草稿修改仅在此标签页内保留。",
      ),
    ),
    raw,
    div(
      "controls",
      copy,
      button(t("Download Markdown", "下载 Markdown"), () =>
        download("restart.md", raw.value),
      ),
      reset,
    ),
  );
}
function lab() {
  const editor = el("form", "controls");
  const fields = [
    ["repeats", t("Consecutive repeats", "连续重复次数"), 2, 10],
    ["period", t("Max cycle length", "最大周期长度"), 1, 12],
    ["budget", t("Call budget (0 = off)", "调用预算（0 关闭）"), 0, 10000000],
  ];
  for (const [id, name, min, max] of fields) {
    const input = el("input");
    Object.assign(input, {
      type: "number",
      name,
      min,
      max,
      value: opts[id],
      required: true,
    });
    input.name = id;
    editor.append(el("label", "", name, input));
  }
  const apply = el("button", "solid", t("Apply", "应用"));
  editor.append(timingOption(false), apply);
  editor.onsubmit = (e) => {
    e.preventDefault();
    for (const [id] of fields)
      opts[id] = Number(editor.elements.namedItem(id).value);
    opts.ignoreTestTiming =
      editor.elements.namedItem("ignoreTestTiming").checked;
    cursor = selected = 0;
    refresh();
    say(t("Recomputed all findings", "已重新分析"));
  };
  const presets = div("tune");
  for (const k of [2, 3, 4, 5, 6]) {
    const hits = analyze(active.trace, { ...opts, repeats: k }).alerts.filter(
      (x) => x.type === "cycle",
    );
    const item = button(
      div(
        "",
        "×" + k,
        el("strong", "", hits.length + " " + t("cycles", "组循环")),
        el(
          "small",
          "",
          hits.length
            ? t("First #", "首次 #") + hits[0].at
            : t("No signal", "无信号"),
        ),
      ),
      () => {
        opts.repeats = k;
        cursor = selected = 0;
        refresh();
      },
    );
    item.setAttribute("aria-pressed", String(opts.repeats === k));
    presets.append(item);
  }
  const b = benchmark;
  return div(
    "stack",
    div(
      "panel",
      title(
        t("Rehearse thresholds", "调整检测阈值"),
        t(
          "These rules apply across runs in this tab. A higher threshold waits for more evidence. Changes here do not install or modify hooks.",
          "规则对当前标签页内的所有记录生效。更高阈值需要更多重复证据。此处调整不会安装或修改钩子。",
        ),
      ),
      editor,
      presets,
    ),
    div(
      "panel",
      title(
        t("Before the next read", "下一次读取前"),
        t(
          "Optional Claude Code hook. Only identical, completed native Read cycles are eligible. Review the setup guide before enabling it.",
          "可选 Claude Code 钩子。仅处理已完成且内容相同的原生 Read 循环。启用前请查看配置说明。",
        ),
      ),
      el(
        "pre",
        "",
        "loopquench hook --repeats " +
          opts.repeats +
          " --period " +
          opts.period,
      ),
      note(
        t(
          "A command retry, changed result, user turn or write breaks the guard sequence. Without the hook, no action is taken.",
          "命令重试、结果变化、用户输入或写操作都会打断拦截序列。未配置钩子时只提供观察。",
        ),
      ),
    ),
    div(
      "panel",
      title(
        t("Fixed benchmark", "固定评测集"),
        t(
          "Public SWE-agent trajectories, three repeats, periods 1–8. This study does not change with the controls above.",
          "公开 SWE-agent 运行记录，固定连续 3 次、周期 1–8。此处数据不随上方设置变化。",
        ),
      ),
      div(
        "bench",
        ...stats(
          [
            t("Traces", "轨迹"),
            t("Same command", "只比命令"),
            t("Same result too", "同时比结果"),
            t("Of those, successful", "其中成功"),
          ],
          [
            number(b.rows),
            b.commandOnly.flagged,
            b.exact.flagged,
            b.exact.flaggedSuccesses,
          ],
        ),
      ),
      note(
        t(
          "Repeating work can be legitimate. These are observational flags, not estimates of time or token savings.",
          "重复可能合理。这里只统计观察信号，无法衡量实际节省。",
        ),
      ),
    ),
  );
}
$("#language").onclick = () => {
  chinese = !chinese;
  refresh();
};
$("#import").onclick = openImport;
listenDrop();
refresh();
load()
  .then(async (items) => {
    let broken = 0;
    for (const item of items) {
      try {
        await importRun(item.name, item.raw, item.id, true);
      } catch {
        broken++;
      }
    }
    shelf();
    if (broken)
      say(t("Some saved files could not be opened.", "部分本地记录无法打开。"));
  })
  .catch(() =>
    say(
      t(
        "Local storage unavailable. Imports will use memory only.",
        "本地存储不可用，仅使用内存。",
      ),
    ),
  );
function hot() {
  const rows = hotspots(report);
  const total = rows.reduce((sum, g) => sum + g.extraChars, 0);
  const header = title(
    t("Repeated tool output", "重复返回的内容"),
    t(
      "Ranked by characters seen again after the first matching input and result. Includes legitimate rechecks across turns. These are not billable tokens.",
      "按相同输入和结果首次出现后，重复返回的字符数排序。包含跨轮次的正常复查，不能换算为计费 Token。",
    ),
  );
  const items = div("hotspots");
  const charts = div("panel", header, items);
  const evidencePanel = div("panel");
  const show = (idx) => {
    evidencePanel.replaceChildren(
      el("h2", "", t("Inspect matching calls", "核对相同调用")),
      inspectCall(idx),
    );
  };
  if (rows.length) {
    show(rows[0].indices[0]);
    for (const group of rows.slice(0, 100)) {
      const first = group.indices[0],
        s = report.steps[first - 1];
      const size = el("span", "weight");
      size.style.width = (100 * group.extraChars) / rows[0].extraChars + "%";
      const item = button(
        div(
          "hotrow",
          div(
            "spread",
            el("strong", "mono", s.tool + " #" + first),
            el("span", "", group.indices.length + "×"),
          ),
          div("rail", size),
          el(
            "small",
            "",
            number(group.extraChars) + t(" additional chars", " 个重复字符"),
          ),
        ),
        () => show(first),
        "hotitem",
      );
      items.append(item);
    }
    if (rows.length > 100)
      items.append(note(t("Top 100 matches shown.", "显示前 100 项。")));
  } else
    evidencePanel.append(
      note(
        t(
          "No repeated result with the same input.",
          "未发现参数和结果同时相同的调用。",
        ),
      ),
    );
  return div(
    "stack",
    div(
      "panel",
      div(
        "bench",
        ...stats(
          [
            t("Repeated groups", "重复组数"),
            t("Repeated characters", "重复字符"),
            t("Total result characters", "全部结果字符"),
          ],
          [
            number(rows.length),
            number(total),
            number(report.steps.reduce((sum, s) => sum + s.chars, 0)),
          ],
        ),
      ),
    ),
    div("split", charts, evidencePanel),
  );
}
