# @rkgiri/agent-observer

[![npm version](https://img.shields.io/npm/v/@rkgiri/agent-observer?color=CB3837)](https://www.npmjs.com/package/@rkgiri/agent-observer)
[![Node.js](https://img.shields.io/node/v/@rkgiri/agent-observer)](https://nodejs.org)
[![License: MIT](https://img.shields.io/npm/l/@rkgiri/agent-observer)](https://github.com/rishikgiri/agent-observer/blob/main/LICENSE)

See what your AI agent really did: every tool, step, error, how long it took and how many tokens it used. It also notices when an agent calls the same tool again and again, and can stop it.

```js
import { createObserver, fileSink } from "@rkgiri/agent-observer";

const watch = createObserver({ sinks: [fileSink("agent.jsonl")] });
const tools = watch.tools({
  search: async (query) => ["result for " + query],
  sendMail: async () => { throw new Error("no connection"); },
});
const askYourAi = async () => ({ usage: { input_tokens: 900, output_tokens: 40 } }); // your request

await watch.run("answer a question", async () => {
  await watch.model("claude-opus-5-6", askYourAi);
  await tools.search("opening hours");
  await watch.step("reply", () => tools.sendMail("ana").catch(() => {}));
});
await watch.flush();
```

```sh
npx @rkgiri/agent-observer agent.jsonl --run last
```

```text
ok     run   answer a question 4.4 ms
  ok     model claude-opus-5-6 0.5 ms 900+40 tokens
  ok     tool  search 2.3 ms
  ok     step  reply 0.3 ms
    FAILED tool  sendMail 0.2 ms Error: no connection
```

It works with any agent code and any AI provider. Everything stays in your own file, and no other packages are needed.

**On this page:** [Install](#install) · [How to use it](#how-to-use-it) · [Stop loops](#stop-loops) · [Read the log](#read-the-log) · [Where it writes](#where-it-writes) · [Options](#options) · [Inputs and outputs](#inputs-and-outputs) · [Good to know](#good-to-know) · [Related packages](#related-packages)

## Install

```sh
npm install @rkgiri/agent-observer
```

Needs Node.js 22.12 or newer. Has TypeScript types and works with `import` and `require`.

## How to use it

You wrap what you want to see:

| Wrap | With |
|---|---|
| One task, from start to end | `watch.run(name, work)` |
| A request to an AI | `watch.model(name, work)`. Reads the tokens from `usage` |
| Your tools | `watch.tools({ … })` for all, or `watch.tool(name, fn)` for one |
| Any other part | `watch.step(name, work)` |

They give back what your code gives back, and errors go on to your code as before. Steps inside steps become a tree, also when they run side by side.

With streaming, the tokens come later. Note them yourself inside `watch.model`: `watch.usage({ input: 900, output: 40 })`.

## Stop loops

An agent that is stuck often calls the same tool with the same input. That costs time and money:

```js
import { consoleSink, createObserver } from "@rkgiri/agent-observer";

const watch = createObserver({ sinks: [consoleSink()], maxRepeats: 2, onLoop: "stop", maxSteps: 50 });
const search = watch.tool("search", async () => []);

await watch.run("stuck", async () => {
  while (true) await search("the same thing");
}).catch((e) => console.log("Stopped:", e.message));
await watch.flush();
```

```text
ok     tool  search 1 ms
ok     tool  search 1 ms
FAILED tool  search 1 ms WARNING search was called 3 times with the same input AgentLoopError: search was called 3 times with the same input
FAILED run   stuck 1 ms AgentLoopError: search was called 3 times with the same input
Stopped: search was called 3 times with the same input
```

With `onLoop: "warn"`, which is the default, it only writes a warning. `maxSteps` stops an agent that takes too many steps of any kind.

## Read the log

```sh
npx agent-observer agent.jsonl
```

```text
1 runs, 0 failed, 4 steps, 900 input and 40 output tokens
Tools
  search                   1 calls, 0 failed, 2 ms on average, 2 ms at most
  sendMail                 1 calls, 1 failed, 0 ms on average, 0 ms at most
Models
  claude-opus-5-6          1 calls, 0 failed, 1 ms on average, 1 ms at most
Errors
  1x sendMail: Error: no connection
```

| Option | What it does |
|---|---|
| `--run <id>` | Shows one run, step by step. `last` is the newest |
| `--json` | Prints JSON |

In code, `summarize(spans)` and `tree(spans, run)` do the same.

## Where it writes

| Sink | What it does |
|---|---|
| `fileSink(file)` | One line of JSON for each step |
| `consoleSink()` | Prints each step |
| `memorySink()` | Keeps them in `spans`, for tests |

A sink is only a function, so you can send the steps anywhere:

```js
createObserver({ sinks: [(span) => db.insert("agent_steps", span)] });
```

Each entry has `run`, `id`, `parent`, `kind`, `name`, `start`, `ms`, `ok`, and `error`, `warning`, `inputTokens` and `outputTokens` if there are any. A problem with a sink never breaks your agent. It's reported to `onError`.

## Options

| Option | What it does | Default |
|---|---|---|
| `sinks` | Where to write | none |
| `maxRepeats` | How often a tool may be called with the same input in one run | 5 |
| `onLoop` | `warn` or `stop` | `warn` |
| `maxSteps` | Most steps in one run | no limit |
| `recordData` | Also keeps the input and output of tools | `false` |
| `clean(value)` | Cleans that data before it's written | none |
| `onError(e)` | Called when writing fails | writes to `console.error` |

## Inputs and outputs

By default, they aren't kept, because they can hold private data. If you need them, remove secrets first, for example with [@rkgiri/log-sanitizer](https://www.npmjs.com/package/@rkgiri/log-sanitizer):

```js
import { sanitize } from "@rkgiri/log-sanitizer";

createObserver({ sinks: [fileSink("agent.jsonl")], recordData: true, clean: sanitize });
```

Long texts are cut after 2000 characters.

## Good to know

- Call `await watch.flush()` before your program ends, so that nothing is lost.
- The file grows without a limit, so rotate or delete it yourself.
- Error messages are always kept, up to 500 characters. They can hold private data too.

## Related packages

| Package | Use it to |
|---|---|
| [@rkgiri/mcp-testkit](https://www.npmjs.com/package/@rkgiri/mcp-testkit) | Test an MCP server: tools, schemas, answers and errors |
| [@rkgiri/ai-cost-guard](https://www.npmjs.com/package/@rkgiri/ai-cost-guard) | Stop an AI request before it costs too much |
| [@rkgiri/ai-output-validator](https://www.npmjs.com/package/@rkgiri/ai-output-validator) | Make sure that an AI's JSON has the form your app expects |
| [@rkgiri/prompt-versioner](https://www.npmjs.com/package/@rkgiri/prompt-versioner) | Keep versions of your prompts and see which one works best |
| [@rkgiri/log-sanitizer](https://www.npmjs.com/package/@rkgiri/log-sanitizer) | Keep passwords, tokens and private data out of your logs |

[See all packages](https://www.npmjs.com/~rkgiri)

## Help

Found a bug or have an idea? [Open an issue](https://github.com/rishikgiri/agent-observer/issues). More about this package is on [its page](https://rishikeshkumar.com/node-packages/agent-observer/).

## License

MIT, by [Rishikesh Giri](https://rishikeshkumar.com)
