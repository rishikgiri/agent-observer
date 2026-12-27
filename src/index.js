import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID } from "node:crypto";
import { appendFile } from "node:fs/promises";

/**
 * @typedef {{ run: string, id: string, parent: string | null, kind: "run" | "step" | "tool" | "model", name: string, start: string, ms: number, ok: boolean, error?: string, inputTokens?: number, outputTokens?: number, input?: string, output?: string, warning?: string }} Span
 * @typedef {(span: Span) => unknown} Sink
 * @typedef {{ name: string, calls: number, failed: number, averageMs: number, slowestMs: number }} Row
 * @typedef {{ runs: number, failedRuns: number, steps: number, inputTokens: number, outputTokens: number, tools: Row[], models: Row[], warnings: string[], errors: { name: string, error: string, count: number }[] }} Summary
 * @typedef {{ sinks?: Sink[], recordData?: boolean, clean?: (value: unknown) => unknown, maxRepeats?: number, onLoop?: "warn" | "stop", maxSteps?: number, onError?: (e: unknown) => void }} Options `recordData` also keeps what tools were called with and what they gave back, which can hold private data.
 */
export class AgentLoopError extends Error {
  /** @param {string} message */
  constructor(message) { super(message); this.name = "AgentLoopError"; }
}
const LONG = 2000;

/** @param {Options} [options] */
export function createObserver({ sinks = [], recordData = false, clean = (v) => v, maxRepeats = 5, onLoop = "warn", maxSteps = Infinity, onError = (e) => console.error("agent-observer:", e instanceof Error ? e.message : e) } = {}) {
  /** @typedef {{ run: string, id: string, state: { steps: number, seen: Map<string, number> }, span: Partial<Span> }} Now */
  /** @type {AsyncLocalStorage<Now>} */ const here = new AsyncLocalStorage();
  /** @type {Set<Promise<unknown>>} */ const sending = new Set();
  const emit = (/** @type {Span} */ s) => { for (const sink of sinks) { const p = Promise.resolve().then(() => sink(s)).catch(onError).finally(() => sending.delete(p)); sending.add(p); } };
  const short = (/** @type {unknown} */ v) => { try { const t = JSON.stringify(clean(v)) ?? "undefined"; return t.length > LONG ? `${t.slice(0, LONG)}…` : t; } catch { return "[can't be shown]"; } };

  /**
   * @template T @param {Span["kind"]} kind @param {string} name @param {() => T | Promise<T>} work @param {unknown[]} [args] @returns {Promise<T>}
   */
  async function span(kind, name, work, args) {
    const up = kind === "run" ? undefined : here.getStore(), state = up?.state ?? { steps: 0, seen: new Map() };
    /** @type {Now} */ const now = { run: up?.run ?? randomUUID(), id: randomUUID(), state, span: {} };
    const start = new Date().toISOString(), t = performance.now(), extra = now.span;
    /** @type {string | undefined} */ let error;
    if (recordData && args) extra.input = short(args.length === 1 ? args[0] : args);
    try {
      if (kind !== "run" && ++state.steps > maxSteps) throw new AgentLoopError(`The agent took more than ${maxSteps} steps`);
      if (kind === "tool") {
        let text; try { text = JSON.stringify(args); } catch { text = randomUUID(); }
        const key = createHash("sha256").update(`${name}\n${text}`).digest("base64"), n = (state.seen.get(key) ?? 0) + 1; state.seen.set(key, n);
        if (n > maxRepeats) { extra.warning = `${name} was called ${n} times with the same input`; if (onLoop === "stop") throw new AgentLoopError(extra.warning); }
      }
      const result = await here.run(now, async () => work());
      if (recordData && kind === "tool") extra.output = short(result);
      return result;
    } catch (e) { error = (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).slice(0, 500); throw e; } finally {
      emit({ run: now.run, id: now.id, parent: up?.id ?? null, kind, name, start, ms: Math.round((performance.now() - t) * 10) / 10, ok: error === undefined, ...(error === undefined ? {} : { error }), ...extra });
    }
  }
  const api = {
    /** One task of the agent, from start to end. @template T @param {string} name @param {() => T | Promise<T>} work */
    run: (name, work) => span("run", name, work),
    /** Any part that you want to measure. @template T @param {string} name @param {() => T | Promise<T>} work */
    step: (name, work) => span("step", name, work),
    /** One request to an AI. Reads the tokens from `result.usage`. @template T @param {string} name @param {() => T | Promise<T>} work @returns {Promise<T>} */
    model: (name, work) => span("model", name, async () => { const r = await work(), u = /** @type {any} */ (r)?.usage; if (u) api.usage({ input: (u.input_tokens ?? u.prompt_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), output: u.output_tokens ?? u.completion_tokens ?? 0 }); return r; }),
    /** Notes tokens for the current step, for example after streaming. @param {{ input: number, output: number }} tokens */
    usage({ input, output }) { const s = here.getStore()?.span; if (s) { s.inputTokens = (s.inputTokens ?? 0) + input; s.outputTokens = (s.outputTokens ?? 0) + output; } },
    /** @template {(...args: any[]) => any} F @param {string} name @param {F} fn @returns {(...args: Parameters<F>) => Promise<Awaited<ReturnType<F>>>} */
    tool: (name, fn) => (...args) => span("tool", name, () => fn(...args), args),
    /** Watches every function of an object. @template {Record<string, (...args: any[]) => any>} T @param {T} tools @returns {{ [K in keyof T]: (...args: Parameters<T[K]>) => Promise<Awaited<ReturnType<T[K]>>> }} */
    tools: (tools) => /** @type {any} */ (Object.fromEntries(Object.entries(tools).map(([k, f]) => [k, api.tool(k, f.bind(tools))]))),
    /** Waits until everything is written. */
    async flush() { while (sending.size) await Promise.all(sending); },
  };
  return api;
}

/** @returns {Sink & { spans: Span[] }} */
export function memorySink() {
/** @type {Span[]} */ const spans = []; return Object.assign((/** @type {Span} */ s) => { spans.push(s); }, { spans }); }
/** Adds one JSON line for each span. @param {string} file @returns {Sink} */
export function fileSink(file) {
/** @type {Promise<unknown>} */ let last = Promise.resolve(); return (s) => { const p = last.then(() => appendFile(file, `${JSON.stringify(s)}\n`, { mode: 0o600 })); last = p.catch(() => {}); return p; }; }
/** @param {(line: string) => void} [print] @returns {Sink} */
export const consoleSink = (print = console.log) => (s) => print(`${s.ok ? "ok    " : "FAILED"} ${s.kind.padEnd(5)} ${s.name} ${s.ms} ms${s.inputTokens !== undefined ? ` ${s.inputTokens}+${s.outputTokens} tokens` : ""}${s.warning ? ` WARNING ${s.warning}` : ""}${s.error ? ` ${s.error}` : ""}`);

/** @param {Iterable<Span>} spans @returns {Summary} */
export function summarize(spans) {
  const all = [...spans], runs = all.filter((s) => s.kind === "run"), sum = (/** @type {Span[]} */ l, /** @type {"inputTokens" | "outputTokens" | "ms"} */ k) => l.reduce((n, s) => n + (s[k] ?? 0), 0);
  const rows = (/** @type {Span["kind"]} */ kind) => [...Map.groupBy(all.filter((s) => s.kind === kind), (s) => s.name)].map(([name, l]) => ({ name, calls: l.length, failed: l.filter((s) => !s.ok).length, averageMs: Math.round(sum(l, "ms") / l.length), slowestMs: Math.round(l.reduce((m, s) => Math.max(m, s.ms), 0)) })).sort((a, b) => b.calls - a.calls);
  const failed = all.filter((s) => !s.ok && s.kind !== "run");
  return { runs: runs.length, failedRuns: runs.filter((s) => !s.ok).length, steps: all.length - runs.length, inputTokens: sum(all, "inputTokens"), outputTokens: sum(all, "outputTokens"), tools: rows("tool"), models: rows("model"), warnings: [...new Set(all.flatMap((s) => s.warning ?? []))], errors: [...Map.groupBy(failed, (s) => `${s.name}\n${s.error}`)].map(([, l]) => ({ name: l[0].name, error: l[0].error ?? "", count: l.length })).sort((a, b) => b.count - a.count) };
}
/** One run as a tree of text. @param {Iterable<Span>} spans @param {string} run */
export function tree(spans, run) {
  const kids = Map.groupBy([...spans].filter((s) => s.run === run), (s) => s.parent), out = /** @type {string[]} */ ([]);
  const walk = (/** @type {string | null} */ id, /** @type {number} */ depth) => { for (const s of (kids.get(id) ?? []).sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0))) { consoleSink((l) => out.push("  ".repeat(depth) + l))(s); walk(s.id, depth + 1); } };
  walk(null, 0); return out.join("\n");
}
