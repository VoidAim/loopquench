import { test } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { mkdtemp, writeFile, appendFile, rename, rm } from "node:fs/promises";
import { watch } from "../src/watch.js";
import { ReadGuard } from "../src/index.js";

test("watch observes appends, ignores partial lines and resets after rotation", async () => {
  const dir = await mkdtemp(join(tmpdir(), "loopquench-"));
  const file = join(dir, "record.jsonl");
  const row = JSON.stringify({
    type: "tool",
    tool: "Read",
    input: "probe",
    output: "unchanged",
  });
  const snapshots = [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    await writeFile(file, row + "\n" + row.slice(0, 10));
    await watch(
      file,
      {},
      async (update) => {
        snapshots.push(update.calls);
        switch (snapshots.length) {
          case 1:
            await appendFile(file, row.slice(10) + "\n" + row + "\n");
            break;
          case 2:
            await writeFile(file + ".next", row + "\n");
            await rename(file + ".next", file);
            break;
          case 3:
            controller.abort();
        }
      },
      { interval: 25, signal: controller.signal },
    );
    assert.deepEqual(snapshots, [1, 3, 1]);
  } finally {
    clearTimeout(timer);
    await rm(dir, { recursive: true, force: true });
  }
});
test("CLI hook on corrupt input leaves the host in charge", () => {
  const p = spawnSync(process.execPath, ["bin/loopquench.mjs", "hook"], {
    input: "{broken api-key-eg",
    encoding: "utf8",
  });
  assert.equal(p.status, 0);
  assert.deepEqual(JSON.parse(p.stdout), {});
});
test("compare does not export commands and strict check returns distinct codes", () => {
  const run = (args) =>
    spawnSync(process.execPath, ["bin/loopquench.mjs", ...args], {
      encoding: "utf8",
    });
  const a = "examples/reads.jsonl",
    b = "examples/progress.jsonl";
  const r = run(["compare", a, b, "--json"]);
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).delta.alerts, -1);
  assert(!r.stdout.includes("cart.ts"));
  assert.equal(run(["check", b, "--strict"]).status, 0);
  assert.equal(run(["check", a, "--strict"]).status, 1);
  assert.equal(run(["check", "missing", "--strict"]).status, 2);
});
test("in-process guard blocks only next matching member of an observed sequence", async () => {
  const guard = new ReadGuard();
  for (const file_path of ["a", "b", "a", "b", "a", "b"]) {
    const r = await guard.read({ file_path }, () => file_path);
    assert.equal(r.blocked, false);
  }
  assert.equal(
    (await guard.read({ file_path: "a" }, () => assert.fail())).blocked,
    true,
  );
  assert.equal(
    (await guard.read({ file_path: "c" }, () => "ok")).blocked,
    false,
  );
});
test("read guard rejects overlap explicitly", async () => {
  const guard = new ReadGuard();
  let finish;
  const pending = guard.read(
    { file_path: "a" },
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await assert.rejects(guard.read({ file_path: "b" }, () => "b"));
  assert.throws(() => guard.reset());
  finish("a");
  await pending;
});
