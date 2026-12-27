import { analyze, limits } from "./analyze.js";
import { canonical } from "./normalize.js";

/**
 * Synchronous decision, asynchronous read. Use one instance per serial task.
 * The caller supplies the actual read so the guard never interprets a model command.
 */
export class ReadGuard {
  #events = [];
  #running = false;
  #options;
  constructor(settings = {}) {
    this.#options = limits(settings);
  }
  reset() {
    if (this.#running) throw new Error("A read is pending");
    this.#events = [];
  }
  async read(input, execute) {
    if (
      !input ||
      typeof input.file_path !== "string" ||
      !input.file_path ||
      typeof execute !== "function"
    )
      throw new TypeError("Expected a read request and callback");
    if (this.#running) throw new Error("One guard supports one serial task");
    if (this.#events.length) {
      const trace = { events: this.#events, commands: this.#events.length };
      const report = analyze(trace, this.#options);
      const hit = report.alerts.find(
        (a) => a.type === "cycle" && a.last === trace.commands,
      );
      if (
        hit &&
        canonical(trace.events.at(-hit.period).args) === canonical(input)
      ) {
        return { blocked: true, period: hit.period };
      }
    }
    this.#running = true;
    try {
      const key = structuredClone(input);
      canonical(key, 1);
      const output = await execute();
      if (
        typeof output === "string" &&
        output.trim() &&
        output.length <= 131072
      ) {
        this.#events.push({
          kind: "read",
          tool: "Read",
          args: key,
          result: output,
          failed: false,
        });
        if (this.#events.length > this.#options.repeats * this.#options.period)
          this.#events.shift();
      } else this.#events = [];
      return { blocked: false, output };
    } catch (e) {
      this.#events = [];
      throw e;
    } finally {
      this.#running = false;
    }
  }
}
