/* Fitting a conversation into the window the *server* actually has (asked 2026-12-09).
 *
 * THE FAILURE THIS COMES FROM. The panel said "Context window: 60000", the llama-server had been started by hand
 * with `-c 16384`, and the chat sent the whole transcript anyway: 19 471 tokens into a 16 384-token window, and
 * llama.cpp refused the request outright —
 *
 *     request (19471 tokens) exceeds the available context size (16384 tokens)
 *
 * Two independent mistakes, and both are fixed here rather than at the server:
 *
 *   1. **The setting is not the window.** `contextSize` is what the extension *asks for* when it starts a
 *      runtime; a server that is already running keeps the `--ctx-size` it was launched with, and `/props`
 *      reports it. The smaller of the two is the truth, and a mismatch is worth saying once.
 *   2. **The transcript was never measured.** Every turn was sent every time, so the window was filled by
 *      history and the answer was refused instead of the history being trimmed.
 *
 * The planning is deterministic (no extra request, no lossy summary): keep the system message and the *first*
 * user turn — the request that started the conversation is the context a follow-up depends on — then the newest
 * turns that fit. What is left out is reported in the transcript, so a shortened prompt is visible rather than
 * silently different.
 *
 * Pure, so the arithmetic is asserted in the suite instead of discovered by a server error.
 */

import type { ChatMessage } from './assistant';

/** Tokens reserved for the chat template and the stop marker, as in `assistant.promptRoom`. */
const SLACK = 64;

/** The least room worth sending a request with. Below this, trimming cannot help. */
export const MIN_ROOM = 512;

/**
 * The Context window value that means **Auto** — as much as this machine's free memory allows.
 *
 * Stored as `0`, because that is a value no size can be and a number a settings file can hold. (It already meant
 * "let the extension decide" for the bundled runtime; this makes the decision explicit and visible instead of a
 * silent 8 192.)
 */
export const AUTO_CONTEXT = 0;

/**
 * Roughly what one token of context cache costs, in KiB.
 *
 * Measured on this machine's Qwen3-Coder-30B (`-c 60000` produced about 5.6 GB of KV): 48 layers × 512 dims ×
 * K and V × 2 bytes ≈ 96 KiB. A small model costs far less, a 70 B far more, so this is deliberately a
 * conservative middle: over-estimating leaves headroom, under-estimating is an out-of-memory crash.
 */
export const KV_KIB_PER_TOKEN = 96;

/** The share of free memory Auto is willing to spend on the cache — the rest is the model, the OS and the editor. */
export const AUTO_MEMORY_SHARE = 0.5;

/**
 * The window Auto picks: half of the free memory, at `KV_KIB_PER_TOKEN`, rounded down to 512 and clamped to what
 * the machine is allowed to be offered at all (`contextCeilingFor`).
 *
 * `availableGb` is *available* memory, not "free": on a machine where the weights are memory-mapped, reclaimable
 * page cache is memory the cache can use.
 */
export function autoContextFor(availableGb: number, ceiling: number, kvKibPerToken = KV_KIB_PER_TOKEN): number {
    const usable = Math.max(0, Number(availableGb) || 0) * AUTO_MEMORY_SHARE;
    const perGb = (1024 * 1024) / Math.max(8, kvKibPerToken); // tokens per GiB of cache
    const tokens = Math.floor((usable * perGb) / 512) * 512;
    return Math.max(4096, Math.min(Math.max(4096, ceiling), tokens));
}

/** Resolve the setting: Auto (0) becomes a number, anything else is used as asked. */
export function resolveContextSize(configured: number, availableGb: number, ceiling: number): number {
    const asked = Math.round(Number(configured) || 0);
    return asked > 0 ? Math.min(asked, Math.max(4096, ceiling)) : autoContextFor(availableGb, ceiling);
}

export interface EffectiveContext {
    /** The window a request may use. */
    size: number;
    /** Where the number came from: the setting, the running server, or the default. */
    source: 'setting' | 'server' | 'default';
    /**
     * A sentence for the developer when the two disagree — the setting cannot change a server that is already
     * running, and that is the whole reason this needs saying. Undefined when they agree or one is unknown.
     */
    mismatch?: string;
}

/**
 * The window to plan against: the smaller of what the settings ask for and what the server reports.
 *
 * Smaller, not larger, and not "the setting wins": sending more than the server has is a refused request,
 * while sending less than it could hold is merely conservative.
 */
export function effectiveContextSize(
    configured: number,
    served: number | undefined,
    fallback = 8192
): EffectiveContext {
    const asked = Number(configured) > 0 ? Math.round(Number(configured)) : undefined;
    const has = Number(served) > 0 ? Math.round(Number(served)) : undefined;
    // llama.cpp rounds a requested window up to a slot size (`-c 60000` serves 60160), so "different" has to
    // mean *materially* different or an ordinary start would report a mismatch nobody can act on.
    const tolerance = asked === undefined ? 0 : Math.max(512, Math.round(asked * 0.05));
    if (has !== undefined && asked !== undefined && Math.abs(asked - has) > tolerance) {
        return {
            size: Math.min(asked, has),
            source: has < asked ? 'server' : 'setting',
            mismatch: has < asked
                ? `The server is running with a ${has.toLocaleString('en-US')}-token window, but the Context window `
                    + `setting says ${asked.toLocaleString('en-US')}. A running server keeps the \`--ctx-size\` it was `
                    + `started with, so requests are being fitted to ${has.toLocaleString('en-US')} — restart it with `
                    + `\`--ctx-size ${asked}\` (or let the extension start it) to use the larger one.`
                : `The Context window setting says ${asked.toLocaleString('en-US')} but the server reports `
                    + `${has.toLocaleString('en-US')}; requests are being fitted to the server's window.`
        };
    }
    if (has !== undefined) return { size: has, source: 'server' };
    if (asked !== undefined) return { size: asked, source: 'setting' };
    return { size: fallback, source: 'default' };
}

/** How many tokens are left for the prompt once the answer has its share of the window. */
export function promptBudget(contextSize: number, maxTokens: number): number {
    const answer = Math.max(0, Math.round(Number(maxTokens) || 0));
    return Math.max(MIN_ROOM, Math.floor(contextSize - answer - SLACK));
}

export interface TranscriptPlan {
    /** The messages to send, in their original order. */
    kept: ChatMessage[];
    /** How many turns were left out, and which (for the note). */
    dropped: number;
    /** True when the transcript had to be shortened. */
    trimmed: boolean;
    /** The sentence shown in the transcript, or '' when nothing was dropped. */
    note: string;
    /** The estimate the plan was made against. */
    tokens: number;
    /** The budget it had to fit. */
    room: number;
}

/** Roughly what a message costs, by the same `characters / 4` estimate the rest of the prompt uses. */
export function messageTokens(message: ChatMessage): number {
    return Math.ceil(String(message.content ?? '').length / 4) + 4;
}

/**
 * Fit a conversation into `room` tokens.
 *
 * Order of sacrifice, and why:
 *   - the **system message** is never dropped: it carries the agent rules, the project facts and the API notes;
 *   - the **first user turn** is kept next: a follow-up ("fix that") means nothing without it;
 *   - the newest turns are kept newest-first until the budget is spent, so the most recent exchange always
 *     survives;
 *   - the middle goes first. That is the part a summary would compress, and until there is one, sending
 *     nothing from it is more honest than sending half of it.
 */
export function planTranscript(messages: ChatMessage[], room: number): TranscriptPlan {
    const budget = Math.max(MIN_ROOM, Math.floor(Number(room) || 0));
    const total = messages.reduce((sum, message) => sum + messageTokens(message), 0);
    if (total <= budget) {
        return { kept: [...messages], dropped: 0, trimmed: false, note: '', tokens: total, room: budget };
    }
    const system = messages.filter((message) => message.role === 'system');
    const rest = messages.filter((message) => message.role !== 'system');
    let used = system.reduce((sum, message) => sum + messageTokens(message), 0);
    const kept: ChatMessage[] = [];
    const firstUser = rest.findIndex((message) => message.role === 'user');
    if (firstUser >= 0) {
        const cost = messageTokens(rest[firstUser]!);
        if (used + cost <= budget) {
            kept.push(rest[firstUser]!);
            used += cost;
        }
    }
    // Newest first, then put back in order and merged with the system message and the first turn.
    const newest: ChatMessage[] = [];
    for (let i = rest.length - 1; i >= 0; i -= 1) {
        const message = rest[i]!;
        if (i === firstUser) continue;
        const cost = messageTokens(message);
        if (used + cost > budget) break;
        newest.push(message);
        used += cost;
    }
    newest.reverse();
    const ordered = [...system, ...kept, ...newest];
    const dropped = messages.length - ordered.length;
    return {
        kept: ordered,
        dropped,
        trimmed: dropped > 0,
        note: dropped > 0
            ? `(${dropped} earlier message(s) were not sent — the conversation is longer than the `
                + `${budget.toLocaleString('en-US')}-token room this window leaves. Start a new chat to clear it.)`
            : '',
        tokens: total,
        room: budget
    };
}

/** How full the window is, and how alarming that is. */
export interface ContextUse {
    /** 0–100, rounded. Never above 100: a server can report a prompt larger than the window it refused. */
    percent: number;
    /** `low` is comfortable, `high` is worth watching, `full` is where a request is likely to be trimmed. */
    level: 'low' | 'high' | 'full';
    /** The sentence a tooltip shows: the numbers, not just the percentage. */
    detail: string;
}

/**
 * The gauge's arithmetic, pure.
 *
 * Thresholds are about *consequences*, not taste: below 70 % the whole transcript is being sent; from 70 % the
 * next few turns will start to push it out; above 90 % the request is one tool result away from being trimmed
 * (`planTranscript`) — which is the moment a new chat is cheaper than a lost middle.
 */
export function contextUse(usedTokens: number, windowTokens: number): ContextUse {
    const used = Math.max(0, Math.round(Number(usedTokens) || 0));
    const window = Math.max(1, Math.round(Number(windowTokens) || 0));
    const percent = Math.min(100, Math.round((used / window) * 100));
    const level = percent >= 90 ? 'full' : percent >= 70 ? 'high' : 'low';
    return {
        percent,
        level,
        detail: `${used.toLocaleString('en-US')} of ${window.toLocaleString('en-US')} tokens (${percent}%)`
    };
}
