/* Undo for an agent turn: the part that needs a window.
 *
 * The storage and the safety rules live in `editSessionStore.ts`, which touches only the filesystem. This module
 * is the dialog and the palette entry — "Revert the Agent's Last Edit" — and nothing else, so the interesting
 * logic is testable and this file stays short enough to read.
 */

import * as path from 'path';
import * as vscode from 'vscode';
import {
    describeRevertPlan,
    lastSessionId,
    planRevert,
    readManifest,
    revertSession,
    stateOf
} from './editSessionStore';

/**
 * Revert the most recent agent turn, after saying what that means.
 *
 * `confirm` is injectable so the decision can be tested without a window (the same shape `llamaService` uses
 * for its stop dialog).
 */
export async function revertLastAgentEdit(
    root: vscode.Uri,
    confirm: (message: string, ...actions: string[]) => Promise<string | undefined> = async (message, ...actions) =>
        await vscode.window.showWarningMessage(message, { modal: true }, ...actions)
): Promise<string> {
    const id = lastSessionId(root.fsPath);
    if (!id) return 'There is no agent edit to revert.';
    const manifest = readManifest(root.fsPath, id);
    if (!manifest) return 'The record of the last agent edit is missing, so it cannot be reverted.';
    const preview = planRevert(manifest, (entry) => stateOf(entry.path));
    const files = [...preview.restore, ...preview.remove].map((entry) => path.basename(entry.path));
    const pick = await confirm(
        `Revert the agent's last edit?\n\n${describeRevertPlan(preview)}`
            + (files.length ? `\n\nFiles: ${files.join(', ')}` : ''),
        'Revert it'
    );
    if (pick !== 'Revert it') return 'Revert cancelled — nothing was changed.';
    const done = await revertSession(root.fsPath, id);
    if (!done) return 'The record of the last agent edit is missing, so it cannot be reverted.';
    const parts = [describeRevertPlan(done.plan)];
    if (done.plan.conflicts.length) {
        parts.push(`Left alone: ${done.plan.conflicts.map((entry) => path.basename(entry.path)).join(', ')}.`);
    }
    return `Reverted "${manifest.label}" — ${parts.join(' ')}`;
}
