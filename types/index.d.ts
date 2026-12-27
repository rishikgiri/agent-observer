/** @param {Options} [options] */
export function createObserver({ sinks, recordData, clean, maxRepeats, onLoop, maxSteps, onError }?: Options): {
    /** One task of the agent, from start to end. @template T @param {string} name @param {() => T | Promise<T>} work */
    run: <T>(name: string, work: () => T | Promise<T>) => Promise<T>;
    /** Any part that you want to measure. @template T @param {string} name @param {() => T | Promise<T>} work */
    step: <T>(name: string, work: () => T | Promise<T>) => Promise<T>;
    /** One request to an AI. Reads the tokens from `result.usage`. @template T @param {string} name @param {() => T | Promise<T>} work @returns {Promise<T>} */
    model: <T>(name: string, work: () => T | Promise<T>) => Promise<T>;
    /** Notes tokens for the current step, for example after streaming. @param {{ input: number, output: number }} tokens */
    usage({ input, output }: {
        input: number;
        output: number;
    }): void;
    /** @template {(...args: any[]) => any} F @param {string} name @param {F} fn @returns {(...args: Parameters<F>) => Promise<Awaited<ReturnType<F>>>} */
    tool: <F extends (...args: any[]) => any>(name: string, fn: F) => (...args: Parameters<F>) => Promise<Awaited<ReturnType<F>>>;
    /** Watches every function of an object. @template {Record<string, (...args: any[]) => any>} T @param {T} tools @returns {{ [K in keyof T]: (...args: Parameters<T[K]>) => Promise<Awaited<ReturnType<T[K]>>> }} */
    tools: <T extends Record<string, (...args: any[]) => any>>(tools: T) => { [K in keyof T]: (...args: Parameters<T[K]>) => Promise<Awaited<ReturnType<T[K]>>>; };
    /** Waits until everything is written. */
    flush(): Promise<void>;
};
/** @returns {Sink & { spans: Span[] }} */
export function memorySink(): Sink & {
    spans: Span[];
};
/** Adds one JSON line for each span. @param {string} file @returns {Sink} */
export function fileSink(file: string): Sink;
/** @param {Iterable<Span>} spans @returns {Summary} */
export function summarize(spans: Iterable<Span>): Summary;
/** One run as a tree of text. @param {Iterable<Span>} spans @param {string} run */
export function tree(spans: Iterable<Span>, run: string): string;
/**
 * @typedef {{ run: string, id: string, parent: string | null, kind: "run" | "step" | "tool" | "model", name: string, start: string, ms: number, ok: boolean, error?: string, inputTokens?: number, outputTokens?: number, input?: string, output?: string, warning?: string }} Span
 * @typedef {(span: Span) => unknown} Sink
 * @typedef {{ name: string, calls: number, failed: number, averageMs: number, slowestMs: number }} Row
 * @typedef {{ runs: number, failedRuns: number, steps: number, inputTokens: number, outputTokens: number, tools: Row[], models: Row[], warnings: string[], errors: { name: string, error: string, count: number }[] }} Summary
 * @typedef {{ sinks?: Sink[], recordData?: boolean, clean?: (value: unknown) => unknown, maxRepeats?: number, onLoop?: "warn" | "stop", maxSteps?: number, onError?: (e: unknown) => void }} Options `recordData` also keeps what tools were called with and what they gave back, which can hold private data.
 */
export class AgentLoopError extends Error {
    /** @param {string} message */
    constructor(message: string);
}
export function consoleSink(print?: (line: string) => void): Sink;
export type Span = {
    run: string;
    id: string;
    parent: string | null;
    kind: "run" | "step" | "tool" | "model";
    name: string;
    start: string;
    ms: number;
    ok: boolean;
    error?: string;
    inputTokens?: number;
    outputTokens?: number;
    input?: string;
    output?: string;
    warning?: string;
};
export type Sink = (span: Span) => unknown;
export type Row = {
    name: string;
    calls: number;
    failed: number;
    averageMs: number;
    slowestMs: number;
};
export type Summary = {
    runs: number;
    failedRuns: number;
    steps: number;
    inputTokens: number;
    outputTokens: number;
    tools: Row[];
    models: Row[];
    warnings: string[];
    errors: {
        name: string;
        error: string;
        count: number;
    }[];
};
/**
 * `recordData` also keeps what tools were called with and what they gave back, which can hold private data.
 */
export type Options = {
    sinks?: Sink[];
    recordData?: boolean;
    clean?: (value: unknown) => unknown;
    maxRepeats?: number;
    onLoop?: "warn" | "stop";
    maxSteps?: number;
    onError?: (e: unknown) => void;
};
