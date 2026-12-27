# @rkgiri/agent-observer

Shows what your AI agent did: tools, steps, errors, time and tokens.

```sh
npm install @rkgiri/agent-observer
```

Needs Node.js 22.12 or newer. Has TypeScript types and works with `import` and `require`.

## What it does

- Works with any agent code. You wrap your tools and requests
- Keeps the order and the tree of steps, also when work runs side by side
- Finds an agent that calls the same tool again and again, and can stop it
- Leaves out inputs and outputs unless you ask for them
- A problem with the log never breaks the agent

## Use it

```js
import { consoleSink, createObserver, fileSink } from "@rkgiri/agent-observer";

const watch = createObserver({ sinks: [consoleSink(), fileSink("agent.jsonl")], maxRepeats: 3, onLoop: "stop" });
const tools = watch.tools({
  search: async (query) => ["result for " + query]
});

await watch.run("answer a question", async () => {
  await watch.model("claude-opus-5-6", async () => ({ usage: { input_tokens: 900, output_tokens: 40 } })); // your request
  await tools.search("opening hours");
});
await watch.flush();
```

## In the terminal

```sh
npx @rkgiri/agent-observer agent.jsonl
npx @rkgiri/agent-observer agent.jsonl --run last
```

Add `--help` to see all options.

## Good to know

- With `recordData: true`, the log can hold private data. Use `clean` to remove it.
- The file grows without a limit, so rotate or delete it yourself.

## License

MIT, by [Rishikesh Giri](https://rishikeshkumar.com)
