/** Synthetic traces. Values are illustrative, never used for published benchmarks. */
export function scenario(mode = "loop") {
  const rows = [];
  function record(tool, input, output, error = false) {
    const i = rows.length;
    rows.push({
      type: "tool",
      tool,
      input,
      output,
      error,
      timestamp: new Date(Date.UTC(2026, 11, 20, 9, 16, i * 13)).toISOString(),
      usage: {
        input_tokens: 800 + i * 130,
        cached_input_tokens: i * 81,
        output_tokens: 130 + i,
      },
    });
  }
  function read(path, offset = 1) {
    record(
      "Read",
      { file_path: "src/" + path, offset },
      "Contents of " +
        path +
        " · lines " +
        offset +
        " to " +
        (offset + 24) +
        "\n" +
        (path === "cart.ts"
          ? "export const lines = cart.items.map(row => row.quantity);\n".repeat(
              38,
            )
          : "return total >= 50;"),
    );
  }
  const pair = () => {
    read("cart.ts");
    read("shipping.ts");
  };
  rows.push({ type: "user" });
  record(
    "Glob",
    { pattern: "src/*.ts" },
    "cart.ts, shipping.ts, routes.ts, checkout.ts",
  );
  read("routes.ts");
  read("checkout.ts");
  record(
    "Bash",
    { command: "npm test" },
    "free shipping boundary failed",
    true,
  );
  pair();
  if (mode === "loop") {
    rows.push({ type: "compact" });
    pair();
    pair();
    pair();
    pair();
    rows.push({ type: "compact" });
    pair();
    pair();
    pair();
    pair();
  } else if (mode === "retry") {
    for (let i = 0; i < 5; i++)
      record(
        "Bash",
        { command: "npm run build" },
        "Missing local build dependency",
        true,
      );
  } else {
    read("cart.ts", 26);
    record("Edit", { file_path: "src/shipping.ts" }, "Edited one condition");
    record("Bash", { command: "npm test" }, "All checks passed");
  }
  return JSON.stringify(rows);
}
