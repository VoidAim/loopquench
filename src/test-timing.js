// A terminal summary plus an explicit failure and a direct runner invocation.
// Only the seconds field is variable. Never remove timings from assertion text,
// traces, file reads, passing tests or arbitrary shell output.
const runner =
  /^(?:(?:uv|poetry)[ \t]+run[ \t]+)?(?:[^ \t]*\/)?(?:python(?:[23](?:\.\d+)?)?[ \t]+-m[ \t]+(unittest|pytest)|pytest|py\.test)(?:[ \t]|$)/;
const unittest =
  /(?:^|\n)Ran [1-9]\d* tests? in (?<seconds>\d+(?:\.\d+)?)s(?:\r?\n){1,2}FAILED \((?<counts>[a-z\d, =]{1,200})\)(?:\r?\n)?$/d;
const pytest =
  /(?:^|\n)(?:=+ )?(?<counts>\d[a-z\d, ]{1,200}) in (?<seconds>\d+(?:\.\d+)?)s(?: =+)?(?:\r?\n)?$/d;

export function testTiming(event) {
  if (event.kind !== "run" || event.failed !== true || !event.result)
    return null;
  const args = event.args;
  const command =
    typeof args === "string" ? args : (args?.command ?? args?.cmd);
  if (typeof command !== "string" || /[;&|<>\r\n`$]/.test(command)) return null;
  const invocation = runner.exec(command.trim());
  if (!invocation) return null;
  if (/truncated|omitted due to/i.test(event.result)) return null;
  const unit = invocation[1] === "unittest";
  const summary = (unit ? unittest : pytest).exec(event.result);
  if (!summary) return null;
  const counts = summary.groups.counts.split(", ");
  const label = unit
    ? /^(?:failures|errors|skipped|expected failures|unexpected successes)=[1-9]\d*$/
    : /^[1-9]\d* (?:failed|passed|error|errors|skipped|xfailed|xpassed|warnings?|deselected|rerun|reruns)$/;
  const failed = unit
    ? /^(?:failures|errors|unexpected successes)=/
    : /^\d+ (?:failed|errors?)$/;
  if (
    !counts.every((s) => label.test(s)) ||
    !counts.some((s) => failed.test(s))
  )
    return null;
  return summary.indices.groups.seconds;
}
