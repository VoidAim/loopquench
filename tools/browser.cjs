/** Integration test for the shipped single-file page. Requires Playwright and Chrome. */
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path"),
  fs = require("node:fs");
const { pathToFileURL } = require("node:url");
const out = process.argv[2];
if (!out) throw Error("Pass a screenshot directory");
fs.mkdirSync(out, { recursive: true });
const url =
  process.argv[3] || pathToFileURL(path.resolve("dist/site/index.html")).href;
const privateText = "private-probe-73b";
const one = JSON.stringify({
  type: "tool",
  tool: "Read",
  input: { file_path: "<img onerror=alert(1)>" },
  output: privateText,
});
const lines = Array(5).fill(one).join("\n");
async function test() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    for (const width of [1380, 390, 320]) {
      const page = await browser.newPage({
        locale: "en-US",
        viewport: { width, height: 930 },
      });
      page.setDefaultTimeout(4500);
      const errors = [],
        leaks = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("request", (r) => {
        if (!["document"].includes(r.resourceType()) || r.method() !== "GET")
          leaks.push(r.resourceType());
      });
      await page.goto(url);
      await page.getByText("Tool activity").waitFor();
      const snap = (key) =>
        page.screenshot({
          path: path.join(out, width + "-" + key + ".png"),
          fullPage: true,
        });
      const size = async () =>
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
      const click = (name) =>
        page.getByRole("button", { name, exact: true }).click();
      const chooseRun = (name) =>
        page.locator("#library").getByText(name, { exact: true }).click();
      await snap("first");
      await page.locator(".signal").nth(1).click();
      await page.locator(".callchip").first().click();
      assert.match(await page.locator(".inspection strong").innerText(), /#7/);
      await snap("sequence");
      await chooseRun("Timed test failures");
      const option = page.getByRole("checkbox", { name: "Ignore test timing" });
      assert.equal(await option.isChecked(), false);
      assert.equal(await page.locator(".signal").count(), 0);
      assert.deepEqual(await page.locator(".duration").allTextContents(), [
        "0.015s",
        "0.015s",
        "0.013s",
        "0.011s",
        "0.015s",
      ]);
      await size();
      await snap("timing-exact");
      await option.press("Space");
      assert.equal(await option.isChecked(), true);
      assert.match(await page.locator("#timing-hint").innerText(), /call #3/);
      assert.equal(
        await option.evaluate((n) => document.activeElement === n),
        true,
      );
      assert.match(
        await page.locator(".signal").innerText(),
        /#3.*ignoring timing.*1–5/s,
      );
      assert.match(
        await page.locator(".detail").innerText(),
        /0\.015s.*0\.013s/s,
      );
      await size();
      await snap("test-timing");
      await page.locator(".evidence summary").click();
      assert.match(await page.locator(".evidence pre").innerText(), /0\.013s/);
      await page.locator(".callchip").first().click();
      await page.locator(".evidence summary").click();
      assert.match(await page.locator(".evidence pre").innerText(), /0\.015s/);
      await click("Compare");
      await size();
      assert.match(
        await page
          .getByRole("row")
          .filter({ hasText: "Ignoring timing" })
          .innerText(),
        /1\s+0\s+\+1/,
      );
      await click("Restart brief");
      assert.match(
        await page.locator(".brief").inputValue(),
        /ignoring test timing/,
      );
      await click("Rule lab");
      await size();
      assert.equal(await option.isChecked(), true);
      await option.uncheck();
      await click("Apply");
      await click("Replay");
      assert.equal(await page.locator(".signal").count(), 0);
      await page.locator("#language").click();
      await page.getByRole("checkbox", { name: "忽略测试计时" }).check();
      assert.match(await page.locator(".signal").innerText(), /忽略计时后重复/);
      assert.equal(await page.locator("#toast").isHidden(), true);
      await size();
      await snap("timing-zh");
      await page.locator("#language").click();
      await chooseRun("Checkout loop");
      // This trace has no test summary, so switching it off removes the control.
      assert.equal(await option.isChecked(), true);
      await option.click();
      assert.equal(await option.count(), 0);
      for (const label of [
        "Hotspots",
        "All calls",
        "Compare",
        "Restart brief",
        "Rule lab",
      ]) {
        await click(label);
        await size();
        if (label === "Hotspots") {
          await page.locator(".hotitem").last().click();
          assert.match(
            await page.locator(".inspection").innerText(),
            /Same input/,
          );
        }
        if (label === "All calls") {
          await page.getByRole("searchbox").fill("cart.ts");
          assert.equal(await page.locator(".callrow").count(), 9);
        }
        if (label === "Compare") {
          assert.equal(await page.locator("tbody tr").count(), 7);
        }
        if (label === "Rule lab") {
          await page.locator("input[name=budget]").fill("3");
          await click("Apply");
        }
      }
      await click("Replay");
      assert.match(await page.locator(".findings").innerText(), /budget/);
      await chooseRun("#76207 · Resolved");
      assert.match(await page.locator("#notices").innerText(), /Masked/);
      assert.equal(
        await page
          .getByRole("link", { name: "CC BY 4.0" })
          .getAttribute("href"),
        "https://creativecommons.org/licenses/by/4.0/",
      );
      await size();
      await chooseRun("#15420 · Resolved");
      await snap("public");
      const upload = async (files) => {
        await page.locator("#import").click();
        await page.locator("input[type=file]").setInputFiles(files);
      };
      const payload = {
        name: "unit.jsonl",
        mimeType: "text/plain",
        buffer: Buffer.from(lines),
      };
      const timed = fs
        .readFileSync("examples/timed-tests.jsonl", "utf8")
        .replaceAll("test_boundary", privateText);
      await upload([
        { ...payload, name: "timed.jsonl", buffer: Buffer.from(timed) },
      ]);
      await page.getByRole("heading", { name: "timed.jsonl" }).waitFor();
      await option.check();
      assert.equal(await page.locator(".duration").count(), 0);
      assert.doesNotMatch(
        await page.locator("#workspace").innerText(),
        /private-probe|0\.015|python3/,
      );
      await size();
      assert.match(
        await page
          .locator(".signal")
          .filter({ hasText: "ignoring timing" })
          .innerText(),
        /#3/,
      );
      const timingDownload = page.waitForEvent("download");
      await click("Export receipt");
      const timedReport = fs.readFileSync(
        await (await timingDownload).path(),
        "utf8",
      );
      assert.doesNotMatch(timedReport, /private-probe|0\.015|python3/);
      assert.equal(
        JSON.parse(timedReport).alerts.find((a) => a.match === "test-timing")
          .at,
        3,
      );
      const long = [1, 2, 3].map((i) => ({
        type: "tool",
        tool: "Bash",
        input: { command: "pytest -q" },
        error: true,
        output:
          "traceback\n".repeat(850) +
          "AssertionError: 37 != 51\n1 failed in 0.0" +
          i +
          "s\n",
      }));
      await upload([
        {
          ...payload,
          name: "long.jsonl",
          buffer: Buffer.from(JSON.stringify(long)),
        },
      ]);
      await page.getByRole("heading", { name: "long.jsonl" }).waitFor();
      await page
        .locator(".signal")
        .filter({ hasText: "ignoring timing" })
        .click();
      for (let i = 0; i < 3; i++) {
        await page.locator(".callchip").nth(i).click();
        assert.equal(await page.locator(".evidence pre").count(), 0);
        assert.doesNotMatch(
          await page.locator("#workspace").innerText(),
          /AssertionError|1 failed in/,
        );
        await page.locator(".evidence summary").click();
        const pre = page.locator(".evidence pre");
        const raw = await pre.innerText();
        assert.match(
          raw,
          /pytest -q[\s\S]*middle omitted[\s\S]*AssertionError: 37 != 51/,
        );
        assert(raw.includes("1 failed in 0.0" + (i + 1) + "s"));
        assert(raw.length < 6100);
        assert(
          await pre.evaluate(
            (node) =>
              node.scrollTop + node.clientHeight >= node.scrollHeight - 1,
          ),
        );
        await size();
      }
      const expandedDownload = page.waitForEvent("download");
      await click("Export receipt");
      assert.doesNotMatch(
        fs.readFileSync(await (await expandedDownload).path(), "utf8"),
        /37 != 51|pytest|traceback/,
      );
      await option.uncheck();
      await upload([
        payload,
        { ...payload, name: "same.jsonl" },
        { ...payload, name: "invalid.json", buffer: Buffer.from("not-json") },
      ]);
      await page.getByText("Import report").waitFor();
      assert.match(
        await page.locator("dialog").innerText(),
        /1 imported · 1 duplicates · 1 unreadable/,
      );
      await click("Close");
      const deep = Array.from({ length: 50 }).reduce((v) => [v], "ok");
      await upload([
        {
          ...payload,
          name: "unexpected.json",
          buffer: Buffer.from(
            JSON.stringify({ ...JSON.parse(one), input: deep }),
          ),
        },
      ]);
      await page.getByText("Import report").waitFor();
      assert.match(
        await page.locator("dialog").innerText(),
        /0 imported · 0 duplicates · 1 unreadable/,
      );
      await click("Close");
      assert.equal(await page.locator("#name").innerText(), "unit.jsonl");
      assert.equal(await page.getByText("unexpected.json").count(), 0);
      await page.locator(".evidence summary").click();
      assert.match(
        await page.locator("pre").first().innerText(),
        /private-probe/,
      );
      assert.equal(await page.locator("img").count(), 0);
      const pending = page.waitForEvent("download");
      await click("Export receipt");
      const receipt = fs.readFileSync(await (await pending).path(), "utf8");
      assert(!receipt.includes(privateText) && !receipt.includes("<img"));
      await click("Restart brief");
      const draft = page.locator(".brief");
      assert(!(await draft.inputValue()).includes(privateText));
      await draft.fill("temporary note");
      await click("Replay");
      await click("Restart brief");
      assert.equal(await draft.inputValue(), "temporary note");
      await click("Save locally");
      await page.locator("dialog .solid").click();
      await page.getByText("Saved in this browser").waitFor();
      await page.reload();
      await page.getByText("unit.jsonl").click();
      await page.locator("#language").click();
      await size();
      await click("移除");
      await click("确认移除");
      await page.locator("dialog").waitFor({ state: "hidden" });
      await page.reload();
      await page.waitForFunction(async () => {
        const db = await new Promise((r) => {
          const req = indexedDB.open("loopquench-local");
          req.onsuccess = () => r(req.result);
        });
        const n = await new Promise((r) => {
          const req = db.transaction("runs").objectStore("runs").count();
          req.onsuccess = () => r(req.result);
        });
        db.close();
        return n === 0;
      });
      assert.equal(await page.getByText("unit.jsonl").count(), 0);
      await page.goto(url + "#test-timing");
      await page.reload();
      await page
        .getByRole("heading", { name: "Timed test failures" })
        .waitFor();
      assert.equal(await option.isChecked(), false);
      assert.equal(await page.locator(".signal").count(), 0);
      assert.deepEqual(errors, []);
      assert.deepEqual(leaks, []);
      console.log(
        width,
        "PASS all views, bilingual test timing, local import, no subrequests, safe export, save, reload, delete",
      );
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exit(1);
});
