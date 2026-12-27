/* Running the five agent-eval tasks against whatever model the settings are pointed at (B6).
 *
 * WHY THIS EXISTS. Everything before it is an argument: "a 30 B model would do better", "docs would fix it",
 * "the build loop would catch it". Those are testable claims, and the way to test them is to ask the same five
 * questions of each configuration and read the results — not to judge a model by one astonishing failure.
 *
 * SAFETY. The eval *does* let the model edit the open project, because an agent eval that cannot edit measures
 * nothing. Every task is snapshotted first and reverted afterwards, so the project is left as it was found; a
 * file the developer edited between the run and the revert is left alone and reported (the same rule the
 * Revert button follows).
 *
 * The tasks and the pass/fail rules are pure data in `agentMode.ts`, so the parts that can be wrong without a
 * model are tested.
 */

import * as vscode from 'vscode';
import { normalizeAssistantConfig, type ChatMessage } from './assistant';
import { chatWithTools, verifyProjectBuild } from './assistantTools';
import { chatSystemPrompt } from './assistLanguage';
import { agentRulesBlock } from './agentRules';
import { AGENT_EVAL_TASKS, classifyAgentRun, describeVerdict, type AgentRunFacts } from './agentMode';
import { beginAgentEditSession, revertSession } from './editSessionStore';
import { configView } from './settings';
import { log } from './log';
import { readActiveProject } from '../project/activeProject';

/** The settings the eval forces, whatever the user has switched on: the point is to measure agent mode. */
function evalConfig() {
    const cfg = configView('rustyPlatform.assistant');
    return normalizeAssistantConfig({
        enabled: true,
        backend: cfg.get('backend'),
        endpoint: cfg.get('endpoint'),
        model: cfg.get('model'),
        modelPath: cfg.get('modelPath'),
        threads: cfg.get('threads'),
        contextSize: cfg.get('contextSize'),
        gpuLayers: cfg.get('gpuLayers'),
        bundledBackend: cfg.get('bundledBackend'),
        timeoutSeconds: cfg.get('timeoutSeconds'),
        maxTokens: cfg.get('maxTokens'),
        temperature: cfg.get('temperature'),
        showDiff: true,
        tools: true,
        internetTools: cfg.get('internetTools'),
        agentEdits: true
    });
}

/**
 * Run every task once and answer one line per task.
 *
 * Sequential on purpose: two chats at once share one model and one build directory, and the second's failures
 * would be the first's.
 */
export async function runAgentEval(
    storageRoot: vscode.Uri,
    onProgress: (message: string) => void = () => undefined
): Promise<string[]> {
    const project = await readActiveProject();
    if (!project) return ['No project is open — open one first: the eval edits it.'];
    const cfg = evalConfig();
    const results: string[] = [];
    for (const task of AGENT_EVAL_TASKS) {
        onProgress(`${task.id}: asking…`);
        const session = beginAgentEditSession(storageRoot.fsPath, `eval: ${task.id}`);
        let builds = 0;
        let lastBuildOk = false;
        const messages: ChatMessage[] = [
            { role: 'system', content: `${chatSystemPrompt('rust', true)}\n\n${agentRulesBlock()}` },
            { role: 'user', content: task.request }
        ];
        let answer = '';
        try {
            const outcome = await chatWithTools(cfg, messages, {
                beforeWrite: (fsPath) => session.before(fsPath),
                verifyBuild: verifyProjectBuild,
                onToolResult: (result) => {
                    if (result.name !== 'build_project') return;
                    builds += 1;
                    lastBuildOk = result.ok;
                },
                onRepairRound: (round) => onProgress(`${task.id}: repair ${round}…`)
            });
            answer = outcome.text;
        } catch (error) {
            answer = `The turn failed: ${error instanceof Error ? error.message : String(error)}`;
        }
        const manifest = await session.finish();
        const facts: AgentRunFacts = {
            filesWritten: manifest.files.map((entry) => entry.path),
            builds,
            lastBuildOk,
            answer
        };
        const verdict = classifyAgentRun(task, facts);
        const line = describeVerdict(task, verdict);
        log(`agent eval: ${line}`);
        results.push(line);
        // Leave the project as it was found. A file edited between the run and this line is reported, not
        // overwritten (see `decideRevert`).
        if (manifest.files.length > 0) {
            const reverted = await revertSession(storageRoot.fsPath, manifest.id);
            const conflicts = reverted?.plan.conflicts.length ?? 0;
            if (conflicts) results.push(`  (${conflicts} file(s) changed during the eval were left alone)`);
        }
    }
    return results;
}
