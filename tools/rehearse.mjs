/**
 * Run a scripted read loop against real files with the CLI as a subprocess.
 * No network, credentials or model. Test both the intervention and a changing control.
 */
import { mkdtemp, writeFile, readFile, appendFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
const cli = fileURLToPath(new URL("../bin/loopquench.mjs", import.meta.url));
async function run(guard, changing) {
  const dir = await mkdtemp(join(tmpdir(), "lq-"));
  try {
    const transcript_path = join(dir, "transcript.jsonl");
    const file_path = join(dir, "sample.txt");
    const session_id = "local-probe";
    await writeFile(transcript_path, "");
    await writeFile(file_path, "same three words");
    const append = (type, content) =>
      appendFile(
        transcript_path,
        JSON.stringify({
          type,
          sessionId: session_id,
          message: { role: type, content },
        }) + "\n",
      );
    let reads = 0,
      denied = null;
    for (let i = 0; i < 12; i++) {
      const id = "call-" + i,
        input = { file_path };
      const request = {
        session_id,
        transcript_path,
        hook_event_name: "PreToolUse",
        tool_name: "Read",
        tool_input: input,
        tool_use_id: id,
      };
      await append("assistant", [
        { type: "tool_use", id, name: "Read", input },
      ]);
      if (guard) {
        const p = spawnSync(process.execPath, [cli, "hook"], {
          encoding: "utf8",
          input: JSON.stringify(request),
        });
        assert.equal(p.status, 0);
        const response = JSON.parse(p.stdout);
        if (response.hookSpecificOutput?.permissionDecision === "deny") {
          denied = i + 1;
          break;
        }
        assert.deepEqual(response, {});
      }
      if (changing) await writeFile(file_path, "revision " + i);
      const content = await readFile(file_path, "utf8");
      reads++;
      await append("user", [{ type: "tool_result", tool_use_id: id, content }]);
    }
    return { reads, denied };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
const observation = {
  unprotected: await run(false, false),
  guarded: await run(true, false),
  changing: await run(true, true),
};
console.log(JSON.stringify(observation, null, 2));
assert.deepEqual(observation, {
  unprotected: { reads: 12, denied: null },
  guarded: { reads: 3, denied: 4 },
  changing: { reads: 12, denied: null },
});
