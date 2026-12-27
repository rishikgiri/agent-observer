#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { summarize, tree } from "./index.js";

const HELP = `agent-observer <file.jsonl>    sums up what your agent did

  --run <id>    show one run, step by step ("last" for the newest)
  --json`;
try {
  const { values: o, positionals: [file] } = parseArgs({ allowPositionals: true, options: { run: { type: "string" }, json: { type: "boolean" }, help: { type: "boolean", short: "h" } } });
  if (o.help) { console.log(HELP); process.exit(0); }
  if (!file) throw new Error(`give a file\n\n${HELP}`);
  let broken = 0;
  const spans = (await readFile(file, "utf8")).split("\n").filter(Boolean).flatMap((l) => { try { return [/** @type {import("./index.js").Span} */ (JSON.parse(l))]; } catch { broken++; return []; } });
  if (broken) console.error(`${broken} lines couldn't be read`);
  if (o.run) {
    const id = o.run === "last" ? spans.filter((s) => s.kind === "run").at(-1)?.run : spans.find((s) => s.run.startsWith(/** @type {string} */ (o.run)))?.run; if (!id) throw new Error("there's no such run");
    console.log(o.json ? JSON.stringify(spans.filter((s) => s.run === id), null, 2) : tree(spans, id));
  } else {
    const s = summarize(spans), table = (/** @type {string} */ title, /** @type {import("./index.js").Row[]} */ rows) => rows.length ? `\n${title}\n${rows.map((r) => `  ${r.name.padEnd(24)} ${r.calls} calls, ${r.failed} failed, ${r.averageMs} ms on average, ${r.slowestMs} ms at most`).join("\n")}` : "";
    console.log(o.json ? JSON.stringify(s, null, 2) : `${s.runs} runs, ${s.failedRuns} failed, ${s.steps} steps, ${s.inputTokens} input and ${s.outputTokens} output tokens${table("Tools", s.tools)}${table("Models", s.models)}${s.errors.length ? `\nErrors\n${s.errors.map((e) => `  ${e.count}x ${e.name}: ${e.error}`).join("\n")}` : ""}${s.warnings.length ? `\nWarnings\n${s.warnings.map((w) => `  ${w}`).join("\n")}` : ""}`);
  }
} catch (e) { console.error(`agent-observer: ${/** @type {Error} */ (e).message}`); process.exitCode = 2; }
