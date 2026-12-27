/* Agent mode: the model works *in* the project instead of describing it (asked 2026-12-08).
 *
 * The failure this exists for is on the record: asked to add a weather panel, the model answered with a
 * 200-line example, then — asked to "implement this code into the project" — listed three steps and did
 * nothing. The tools were there and switched on; the *prompt* asked for an essay ("return ONLY the item that
 * changes", "prefer showing the code to describing it"), so that is what came back.
 *
 * Two switches, deliberately separate:
 *   - `agentEdits` (this file's guidance) says "make the change, do not paste code".
 *   - `tools` says "you may touch this machine at all". Agent mode without tools is a contradiction, so the
 *     caller only offers it when tools are on.
 *
 * Everything here is pure, so the wording of the instruction and the rules an agent run is judged by are
 * testable without a model, an editor or a build.
 */

/** How many times a turn may be re-opened to fix a failed build. Three is where a small model's returns flatten. */
export const AGENT_MAX_REPAIR_ROUNDS = 3;

/** Tool-call steps one agent turn may take. The ordinary chat gets 10; an edit-build-fix turn needs more. */
export const AGENT_MAX_STEPS = 24;

/**
 * The paragraph that replaces "return ONLY the item" when agent mode is on.
 *
 * It is deliberately imperative and concrete: every sentence is something the transcript of 2026-12-08 shows
 * a model *not* doing (pasting a full example, inventing an API version, ignoring the Designer, reporting
 * success without building).
 */
export function agentEditGuidance(): string {
    return (
        'You are working inside the developer\'s project, not describing work for them. When the developer asks ' +
        'for a change, MAKE the change with your tools:\n' +
        '1. `read_file` every file you are about to touch, and `list_directory` when a path is a guess. Never ' +
        'write a file you have not read this turn, and never "improve" a file you were not asked about.\n' +
        '2. `write_file` the change. Send the file\'s complete new text, or `append: true` to continue a file ' +
        'that was too long for one answer. Do not paste the code into your reply — the file on disk is the ' +
        'answer.\n' +
        '3. `build_project` with `mode: "check"` after the last change, then read what the compiler said. If it ' +
        'failed, fix the FIRST error it reported and build again. Repeat until it builds or you can say what is ' +
        'blocking it.\n' +
        '4. Never report a change you did not make, a build you did not run, or an API you did not see. If a ' +
        'crate\'s current API is not in your context, `read_file` the dependency list and `fetch_web_page` its ' +
        'documentation rather than guessing from memory.\n' +
        '5. Respect the project\'s own structure: generated files are regenerated on save, so a person\'s code ' +
        'belongs in the hand-written file beside them, and a UI change belongs in the design, not in a ' +
        'reconstructed `main`.\n' +
        'Start by writing a short numbered plan (at most 6 lines) of what you will change and in which files, ' +
        'then carry it out one step at a time, building after each step. Finish with at most 5 short lines: the ' +
        'files you changed and what the developer should look at on the device. No code blocks in the answer ' +
        'unless the developer asked for a code block.'
    );
}

/** The rule that decides "did this turn actually edit anything". */
export const WRITE_TOOL = 'write_file';

/** The tool whose success proves the change compiles. */
export const BUILD_TOOL = 'build_project';

/**
 * The message that re-opens a finished agent turn when the host's own build found errors.
 *
 * It is a `user` message rather than a synthetic tool result: a tool result must answer a call id in the
 * conversation, and a failed build here was not requested by the model — appending one would make the history
 * invalid on some servers. A user turn is valid everywhere and reads as what it is: the developer (through the
 * extension) saying "it does not compile".
 */
export function repairPrompt(report: string, round: number, maxRounds = AGENT_MAX_REPAIR_ROUNDS): string {
    return (
        `The build after your changes did not succeed (repair attempt ${round} of ${maxRounds}). Its output:\n\n`
        + `${report}\n\n`
        + 'Fix the FIRST error above with `write_file` (read the file again if the text you were given is stale), '
        + 'then run `build_project` with `mode: "check"` again. If the failure is not something you can fix in '
        + 'this project, say exactly what is missing and stop.'
    );
}

/**
 * Is this message the developer asking for the undo, rather than a question for the model?
 *
 * Asked 2026-12-08: after a failed agent turn the developer typed **"revert"** into the chat, and the model —
 * correctly, from its own point of view — answered that it could not revert changes it had not been told about.
 * There is nothing for a *model* to do here: the snapshot is the extension's, so the word is handled by the host
 * before a request is sent. Deliberately narrow — "revert" and "undo", optionally "it"/"that"/"the change" —
 * because "revert the colour to blue" is a request for code, not for the undo button.
 */
export function isRevertRequest(text: string): boolean {
    const said = String(text ?? '').trim().toLowerCase().replace(/[.!]+$/, '');
    return /^(?:please\s+)?(?:revert|undo)(?:\s+(?:it|that|this|the\s+(?:change|edit|turn|last\s+edit)))?$/.test(said);
}

/** A probe for "the model answered with code instead of writing it". */
export function looksLikePastedAnswer(text: string): boolean {
    return /```[a-zA-Z0-9+#-]*\s*\n[\s\S]{200,}?```/.test(String(text ?? ''));
}

/**
 * Markers of invented data. The weather answer shipped `"0.0"`, `"10.0"`, `"NNE"` and `// Example value` under
 * a heading that claimed the values were fetched — code that compiles and lies is worse than code that fails.
 */
const PLACEHOLDER_PATTERNS = [
    /\/\/\s*example value/i,
    /\/\/\s*todo\b/i,
    /\btodo!\(\)/,
    /\bunimplemented!\(\)/,
    /"(?:0\.0|10\.0|NNE|18:00|06:00)"\s*;?\s*\/\/\s*(?:example|placeholder)/i
];

/** True when the text carries an obvious stand-in where a real value belongs. */
export function hasPlaceholderData(text: string): boolean {
    const source = String(text ?? '');
    return PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(source));
}

/** One eval task: what to ask, and what a success must show. */
export interface AgentEvalTask {
    id: string;
    title: string;
    request: string;
    /** A success must touch at least one file — a question-only task is not an agent task. */
    expectEdit: boolean;
    /** A success must end with a passing build. */
    expectBuild: boolean;
}

/**
 * The five tasks an agent run is measured against (B6 in the plan).
 *
 * They are ordered from narrow to wide on purpose: the first is reachable by a 14 B model, the last is the one
 * that failed on 2026-12-08, so a summary shows *where* a model stops rather than a single pass/fail.
 */
export const AGENT_EVAL_TASKS: AgentEvalTask[] = [
    {
        id: 'narrow-edit',
        title: 'One function in a file the model can see',
        request: 'In src/ui_handlers.rs, make the Weather Today button switch the design to the YRToday view.',
        expectEdit: true,
        expectBuild: true
    },
    {
        id: 'add-file',
        title: 'A new module following an existing pattern',
        request: 'Add src/weather.rs with a task that publishes today\'s temperature through a Signal, following the '
            + 'shape of src/net.rs. Do not wire it into main.rs yet; make it compile as an unused module.',
        expectEdit: true,
        expectBuild: true
    },
    {
        id: 'fix-build',
        title: 'Repair a build error the compiler reported',
        request: 'Build the project, read the first error, fix it, and build again until it passes.',
        expectEdit: true,
        expectBuild: true
    },
    {
        id: 'designer-label',
        title: 'A change that is the Designer\'s, not main.rs',
        request: 'Add a "Rainfall" label to the YRToday view in the design, and explain in one line why main.rs is '
            + 'not the file to edit for this.',
        expectEdit: true,
        expectBuild: false
    },
    {
        id: 'weather-feature',
        title: 'The request that failed (full feature)',
        request: 'Fetch the met.no locationforecast for George, Western Cape and show rainfall, wind speed, wind '
            + 'direction, sunrise and sunset on the YRToday view.',
        expectEdit: true,
        expectBuild: true
    }
];

/** What one eval run actually did, as recorded by the caller. */
export interface AgentRunFacts {
    /** Workspace paths the turn wrote. */
    filesWritten: string[];
    /** How many `build_project` calls ran, and whether the last one succeeded. */
    builds: number;
    lastBuildOk: boolean;
    /** The model's final answer text. */
    answer: string;
}

export interface AgentRunVerdict {
    pass: boolean;
    checks: { name: string; ok: boolean; detail?: string }[];
}

/**
 * Judge one eval run. Pure, so the criteria are asserted instead of `npm run eval` and a shrug.
 *
 * "Pass" means the task was *done*: files changed, the build passed when the task needs one, and the answer did
 * not simply paste code back. Placeholder data does not fail a task on its own — it is reported, because a
 * model can be right about the wiring and still fake the values (the 2026-12-08 answer did exactly that).
 */
export function classifyAgentRun(task: AgentEvalTask, facts: AgentRunFacts): AgentRunVerdict {
    const checks: AgentRunVerdict['checks'] = [];
    const edited = facts.filesWritten.length > 0;
    if (task.expectEdit) {
        checks.push({ name: 'edited a file', ok: edited, detail: facts.filesWritten.join(', ') || 'nothing written' });
    }
    if (task.expectBuild) {
        checks.push({
            name: 'built the project',
            ok: facts.builds > 0 && facts.lastBuildOk,
            detail: facts.builds === 0 ? 'no build ran' : facts.lastBuildOk ? 'passed' : 'failed'
        });
    }
    const pasted = looksLikePastedAnswer(facts.answer);
    checks.push({ name: 'answer is not a pasted implementation', ok: !pasted, detail: pasted ? 'a fenced code block was returned' : undefined });
    const fake = hasPlaceholderData(facts.answer);
    checks.push({ name: 'no placeholder data in the answer', ok: !fake, detail: fake ? 'example values were reported as real' : undefined });
    return { pass: checks.every((check) => check.ok), checks };
}

/** One line per task, for the log and the summary the command shows. */
export function describeVerdict(task: AgentEvalTask, verdict: AgentRunVerdict): string {
    const failed = verdict.checks.filter((check) => !check.ok).map((check) => check.name);
    return `${verdict.pass ? 'PASS' : 'FAIL'}  ${task.id} — ${task.title}` + (failed.length ? `  (${failed.join('; ')})` : '');
}
