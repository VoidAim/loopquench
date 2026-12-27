import { open, stat } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { inspect, LIMIT, publicView } from "./index.js";

export async function readFileBounded(path) {
  if (!(await stat(path)).isFile()) throw new Error("Expected a regular file");
  const fh = await open(path, "r");
  try {
    const st = await fh.stat();
    if (!st.isFile() || st.size > LIMIT)
      throw new Error("Expected a regular file of at most 32 MiB");
    const buf = Buffer.alloc(st.size);
    let offset = 0;
    while (offset < buf.length) {
      const { bytesRead } = await fh.read(
        buf,
        offset,
        buf.length - offset,
        offset,
      );
      if (!bytesRead) throw new Error("Changed while reading");
      offset += bytesRead;
    }
    return buf.toString("utf8");
  } finally {
    await fh.close();
  }
}

// A tail can end inside a multi-byte character or incomplete JSON record.
// Reparse complete lines so replacement/truncation never splices old and new calls.
export function watcher(settings = {}) {
  let previous = null;
  return (text) => {
    const complete = text.slice(0, text.lastIndexOf("\n") + 1);
    if (complete === previous) return null;
    previous = complete;
    if (!complete) return { state: "waiting", calls: 0 };
    try {
      const r = publicView(inspect(complete, settings));
      const { steps, ...summary } = r;
      return { state: "snapshot", ...summary };
    } catch {
      return {
        state: "waiting",
        calls: 0,
        warning: "No decodable tool calls in complete records",
      };
    }
  };
}
export async function watch(
  path,
  settings,
  emit,
  { interval = 1500, signal } = {},
) {
  const update = watcher(settings);
  while (!signal?.aborted) {
    const snapshot = update(await readFileBounded(path));
    if (snapshot) await emit(snapshot);
    await sleep(interval, undefined, { signal }).catch((e) => {
      if (e.name !== "AbortError") throw e;
    });
  }
}
