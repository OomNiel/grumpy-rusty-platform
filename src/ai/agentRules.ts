/* The generic agent rules: the discipline an agent turn is held to, in any project (asked 2026-12-08).
 *
 * WHY A SEPARATE LIST. Everything learned from the 2026-12-08 weather-panel failure is a *rule*, not a
 * capability: the model read files and called tools perfectly well, and still replaced a 1,317-line generated
 * `main.rs` with code that could not compile, invented an API version it had been given, and shipped fake
 * readings. Each rule below is one of those failures turned into an instruction — and, where the loop can,
 * into a check (`write_file` guards, the host build, the placeholder scan).
 *
 * WHY SHORT. The rules travel in every agent request next to the project facts and the API notes, on a model
 * whose window is 16 K on this machine. ~400 tokens is the budget; `agentRulesTokens` is asserted in the suite
 * so the list cannot quietly grow into the wall of text models stop reading.
 *
 * WHY GENERIC. Nothing here names ESP32, esp-hal, Rust or a Designer — those are *project facts* and belong in
 * the prompt's context, not in a rule that would then be wrong in a C# project. The one place project shape is
 * mentioned, rule 3, says "the tool that generates it" rather than "the Designer".
 *
 * ORDER. House rules win: a project's measured conventions are appended after this block and the header says
 * so, because a developer who has told the assistant how *their* code is written outranks a generic default.
 */

export interface AgentRule {
    /** Stable id, so an enforcement check can name the rule it is enforcing (and tests can pin them). */
    id: string;
    text: string;
}

/**
 * The fourteen rules. Each is an imperative with a trigger ("when X, do Y"), which a small model follows far
 * more reliably than an adjective ("be careful").
 */
export const AGENT_RULES: readonly AgentRule[] = [
    { id: 'plan-scope', text: 'Plan first: name the files you will touch (at most six) and touch nothing else.' },
    { id: 'read-before-write', text: 'Read a file completely before writing it; never write a file you have not read in this turn.' },
    { id: 'generated-files', text: 'A file whose first lines say it is generated belongs to the tool that makes it — change the source it is generated from, or the hand-written file beside it.' },
    { id: 'keep-declarations', text: 'Keep every declaration you have no reason to change: `mod`, `use`, attributes and sibling items stay.' },
    { id: 'no-fragments', text: 'Never replace a whole file with a fragment: over about 200 lines, edit or append. A shorter file means you deleted something.' },
    { id: 'versions-are-authority', text: 'The dependency versions in this project\'s own manifest are the authority, not your memory; for an API you have not seen here, fetch its documentation first.' },
    { id: 'say-unknown', text: 'If a fact is not in the workspace and not in the documentation, say you do not know; never invent a pin, a feature, an endpoint or a signature.' },
    { id: 'no-fake-data', text: 'Never invent data: fetch it or report it missing. `"0.0"`, `// Example value` and `todo!()` are not answers.' },
    { id: 'build-each-step', text: 'Build after every editing step (`build_project`, `mode: "check"`) before writing any prose.' },
    { id: 'first-error', text: 'Fix the first error the compiler reported, then build again; do not fix errors you were not shown.' },
    { id: 'build-is-done', text: 'The turn is not finished until the last build passed, or one line says exactly what blocks it.' },
    { id: 'report-observed', text: 'Report only what you observed: the files you changed and the exact build result. Never claim a build or a behaviour you did not see.' },
    { id: 'no-code-blocks', text: 'No code blocks in the reply unless the developer asked for a code block; the file on disk is the answer.' },
    { id: 'short-ending', text: 'Finish in at most five lines: files changed, build result, what to look at on the device.' }
];

/** The budget for the block, in estimated tokens (characters / 4) — the same estimate the prompt uses. */
export const AGENT_RULES_MAX_TOKENS = 480;

/**
 * The block as it goes into the system message.
 *
 * The header states the precedence, because the house rules are appended after it by the caller (they are part
 * of the project facts) and a rule that arrives second must not lose to one that arrives first by accident.
 */
export function agentRulesBlock(): string {
    return [
        'Agent rules — how to work in this project. A house rule below outranks one of these where they conflict:',
        ...AGENT_RULES.map((rule, index) => `${index + 1}. ${rule.text}`)
    ].join('\n');
}

/** Roughly what the block costs, with the same arithmetic the prompt budget uses. */
export function agentRulesTokens(block = agentRulesBlock()): number {
    return Math.ceil(String(block ?? '').length / 4);
}

/** One rule by id, or undefined — used by the enforcement sites to quote the rule they refused for. */
export function agentRule(id: string): AgentRule | undefined {
    return AGENT_RULES.find((rule) => rule.id === id);
}
