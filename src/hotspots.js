/** Repeated observational payloads, including legitimate rechecks across turns. */
export function hotspots(report) {
  const groups = new Map();
  for (const s of report.steps) {
    if (!s.chars) continue;
    const key = s.token;
    if (!groups.has(key))
      groups.set(key, {
        key,
        kind: s.kind,
        indices: [],
        chars: s.chars,
        extraChars: 0,
      });
    const group = groups.get(key);
    if (group.indices.length) group.extraChars += s.chars;
    group.indices.push(s.index);
  }
  return [...groups.values()]
    .filter((g) => g.indices.length > 1)
    .sort((a, b) => b.extraChars - a.extraChars || a.indices[0] - b.indices[0]);
}
