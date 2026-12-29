import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";
const [page, css, bundle] = await Promise.all([
  readFile("web/index.html", "utf8"),
  readFile("web/style.css", "utf8"),
  build({
    entryPoints: ["web/app.js"],
    loader: { ".jsonl": "text" },
    bundle: true,
    format: "iife",
    minify: true,
    target: "es2022",
    write: false,
  }),
]);
const js = bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const hash = createHash("sha256").update(js).digest("base64");
const out = page
  .replace("__CSS__", () => css)
  .replace("__CSP__", hash)
  .replace("__BUNDLE__", () => js);
await mkdir("dist/site", { recursive: true });
await writeFile("dist/site/index.html", out);
console.log("Offline report built:", Buffer.byteLength(out), "bytes");
