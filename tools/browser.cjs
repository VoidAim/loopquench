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
      await snap("first");
      await page.locator(".signal").nth(1).click();
      await page.locator(".callchip").first().click();
      assert.match(await page.locator(".inspection strong").innerText(), /#7/);
      await snap("sequence");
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
      await page.locator(".sideRun").nth(3).click();
      assert.match(await page.locator("#notices").innerText(), /Masked/);
      await page.locator(".sideRun").nth(4).click();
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
      assert.deepEqual(errors, []);
      assert.deepEqual(leaks, []);
      console.log(
        width,
        "PASS all views, local import, no subrequests, safe export, save, reload, delete",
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
