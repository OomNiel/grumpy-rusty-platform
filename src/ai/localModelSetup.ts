/* The Command Palette front door for local models: the same operations the designer's ⚙ Code Fix/AI-Assist Settings panel
 * offers, asked for with quick picks and reported with notifications.
 *
 * WHAT THE SETUP REPLACES (2026-09-15). Doing it by hand meant knowing five things a developer should not
 * have to know: which port LM Studio serves on, the exact model id to pin, a context length, an offload
 * ratio, and that `Keep Model in Memory` has to be off because the kernel's lock limit is smaller than the
 * model. The user called that "way too complicated for a novice" and asked for a dropdown — this is that
 * dropdown, as a command (VS Code settings cannot enumerate models: `enum` is baked into the manifest at
 * build time).
 *
 * All the mechanics live in `localModelCore.ts` (NOTES.md §100–§101): `lms ls` for what is on disk, the
 * REST API's `state` for what is loaded, `lms server status` for the port, `--estimate-only` for what a
 * load would cost *before* paying it, and the newest server log to translate a failure. The two front
 * doors share them; this file only asks the questions and reports the answers.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { chatDetailed, describeEmptyAnswer, normalizeAssistantConfig } from './assistant';
import { refreshPanels } from './editor';
import { addModelFromHub } from './hubModels';
import { configView } from './settings';
import {
    bundledRuntimeRunning,
    customModelSpecs,
    setupBundledModel,
    stopModelServer,
    useModelFile
} from './runtime';
import { ownLlamaServerStatus, stopOwnLlamaServer } from './llamaServer';
import { showRowList } from './listPick';
import { log } from './log';
import {
    chatModels,
    discover,
    findLmsCli,
    lmStudioModelsRoot,
    run,
    scanForModelFiles,
    load,
    setupFacts,
    unloadAll,
    type Discovery
} from './localModelCore';
import {
    filesOfferedForSelection,
    lmStudioModelFolder,
    modelLabel,
    recommendedLoadOptions,
    type LoadOptions,
    type LocalModel,
    type SetupFacts
} from './localModels';

const SETTINGS = 'rustyPlatform.assistant';

/**
 * The delete action offered on every row whose weights are on this machine.
 *
 * A QuickPick row can carry a button, which is the only per-row action VS Code offers (the list has no
 * context menu), so this is the "delete" half of the model list: the trash button appears when a row is
 * hovered or active.
 */
const DELETE_BUTTON: vscode.QuickInputButton = {
    iconPath: new vscode.ThemeIcon('trash'),
    tooltip: 'Delete this model from this machine…'
};

/** What a row's trash button would delete. */
interface DeleteTarget {
    label: string;
    sizeGb?: number;
    /** LM Studio's model key, when the weights are in its own library. */
    lmStudioKey?: string;
    /** True when the LM Studio model is in memory and has to be unloaded before its folder can go. */
    loaded?: boolean;
    /** The absolute `.gguf`, when the weights are a file on this machine. */
    file?: string;
}

type ModelPickItem = vscode.QuickPickItem & {
    model?: LocalModel;
    action?: 'bundled' | 'custom' | 'llama' | 'file' | 'hub';
    file?: string;
    remove?: DeleteTarget;
};

/** The models a developer could pick, with the kind the REST API reported folded in. */
function modelsOf(found: Discovery): LocalModel[] {
    return chatModels(found);
}

/**
 * How long the picker waits for the two slow questions before it fills in with what it has.
 *
 * `lms` starts LM Studio's service on its first call of a session, and on a machine where that service will
 * not come up the call simply blocks until its timeout — measured at 20 s here, repeatedly (see the 15:43
 * line in the log behind the 2026-12-07 report: "asked in 20032 ms"). Waiting for that *before* the picker
 * exists is what made "Choose a local model…" look like a dead button. Both limits are deadlines for the
 * picker, not for the work: the answer may arrive later and be cached for the next click.
 */
const PICKER_DISCOVERY_MS = 5_000;
const PICKER_SCAN_BUDGET_MS = 6_000;
const PICKER_SCAN_DEADLINE_MS = 9_000;

/** `promise`, or `undefined` once `ms` have passed — a filesystem call that blocks cannot hold the picker. */
async function within<T>(promise: Promise<T>, ms: number, label: string): Promise<T | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<undefined>((resolve) => {
        timer = setTimeout(() => {
            log(`Choose a local model: ${label} did not answer within ${Math.round(ms / 1000)} s — carrying on without it`);
            resolve(undefined);
        }, ms);
    });
    try {
        return await Promise.race([promise, deadline]);
    } finally {
        if (timer) clearTimeout(timer);
    }
}

/** "AI: Choose a Local Model…" — the whole setup, with two confirmations and no jargon. */
export async function chooseLocalModel(context: vscode.ExtensionContext): Promise<void> {
    // The picker is shown FIRST, with its own spinner, and the rows that need LM Studio or a disk walk are
    // added when they arrive (`afterShow` on `showRowList`). Both of those can take tens of seconds on a
    // machine whose `lms` helper will not start, and building the list before showing it is what made the
    // button look dead (reported 2026-12-07: *"Nothing seems to happen when I click on 'Choose a local
    // Model...'"* — the log showed a 20 s discover and no scan line at all).
    let facts: SetupFacts | undefined;
    let found: Discovery | undefined;

    // The rows that need nothing from the machine. `Select a model…` comes first so the picker is useful even
    // while the rest is still being looked for.
    const staticItems: ModelPickItem[] = [
        {
            label: '$(package) Select a model…',
            description: 'Downloads a model once and runs it locally',
            detail: 'No LM Studio needed — the file is fetched into this extension\'s storage',
            action: 'bundled'
        },
        {
            // The Hub — the entry for anyone whose machine is not the one the built-in list was written around
            // (asked 2026-10-04). Without it the only models on offer were the two 4.4 GB entries below.
            label: '$(cloud) Add a model from Hugging Face…',
            description: 'any .gguf on the Hub',
            detail: 'Names the repo, lists its files with sizes, and adds the one that suits this machine — '
                + `${customModelSpecs().length ? `${customModelSpecs().length} added so far` : 'nothing added yet'}`,
            action: 'hub'
        },
        {
            // The user's own llama.cpp server (asked 2026-09-16). Offered here as well as in its own command
            // because this is the picker a developer opens when they want "a local model", and their own binary
            // is often the fastest of the three engines. Since 2026-10-04 it is also the one entry that sets
            // itself up: the command offers to install llama.cpp when the machine has none, and to fetch the
            // known 27B when that is missing.
            label: '$(server-process) My own llama-server',
            description: 'llama.cpp you have installed',
            detail: 'Starts your own llama-server and loads the weights for you — installs llama.cpp and downloads '
                + 'the 27B model if this machine does not have them yet',
            action: 'llama'
        },
        {
            label: '$(globe) A server I run myself',
            description: 'any OpenAI-compatible address',
            detail: 'Ollama, llama.cpp or anything else already running on this machine',
            action: 'custom'
        }
    ];

    // `let` because a row button can delete a model while the list is open, and the next delete must not bring
    // the first one back (the filtered list is what the picker keeps showing).
    let items: ModelPickItem[] = staticItems.slice();

    const pick = await showRowList({
        items,
        title: 'Which local model should write the code?',
        placeHolder: 'Looking for models on this machine…',
        prompt: 'The trash button on a model deletes its weights from this machine — you are asked first.',
        matchOnDetail: true,
        busy: true,
        onItemButton: async (item, button, setItems) => {
            if (button !== DELETE_BUTTON || !item.remove) return;
            if (!(await deleteModelFromDisk(item.remove))) return;
            items = items.filter((row) => row !== item);
            setItems(items);
            // An open chat panel names the model that is gone: redraw it from what the settings now say.
            void refreshPanels();
        },
        afterShow: async (ui) => {
            const loadedFacts = setupFacts();
            facts = loadedFacts;

            // A cached answer (the panel refreshes this on every open) comes back at once; a cold one is
            // capped, because the picker is already on screen and does not need LM Studio to be useful.
            ui.setPlaceHolder('asking LM Studio and checking this machine…');
            const discovered = await within(
                discover({ maxAgeMs: 15_000, cliTimeoutMs: PICKER_DISCOVERY_MS }),
                PICKER_DISCOVERY_MS + 2_000,
                'LM Studio'
            );
            if (discovered) found = discovered;

            // A machine can have models and no working LM Studio at all: the `lms` binary present but its
            // daemon refusing to start leaves `found.list` empty while `~/.lmstudio/models` is full. The scan is
            // the answer to "but they are right there on my disk" (reported 2026-10-04).
            ui.setPlaceHolder('looking for .gguf files already on this machine…');
            const files = await within(
                scanForModelFiles({
                    budgetMs: PICKER_SCAN_BUDGET_MS,
                    onProgress: (message) => ui.setPlaceHolder(message)
                }),
                PICKER_SCAN_DEADLINE_MS,
                'the model-file search'
            ) ?? [];

            const modelItems: ModelPickItem[] = [];
            if (found) {
                for (const model of modelsOf(found)) {
                    const loaded = found.loaded.some((id) => id === model.key || id.endsWith(model.key));
                    modelItems.push({
                        label: `${loaded ? '$(circle-filled) ' : '$(circle-outline) '}${modelLabel(model)}`,
                        description: loaded ? 'loaded' : '',
                        detail: `LM Studio · ${model.arch}${loaded ? ' · already in memory' : ''}`,
                        model,
                        buttons: [DELETE_BUTTON],
                        remove: { label: model.label, sizeGb: model.sizeGb, lmStudioKey: model.key, loaded }
                    });
                }
            }

            // The model files already on this machine, so "use the one I have" does not require knowing where
            // the file browser starts. Capped: a picker is not a directory listing, and the panel has the full
            // list.
            const lmStudioHasModels = (found?.list.chat.length ?? 0) > 0;
            for (const file of filesOfferedForSelection(files, lmStudioHasModels).slice(0, 25)) {
                modelItems.push({
                    label: `$(file) ${file.name}`,
                    description: `${file.sizeGb.toFixed(1)} GB`,
                    detail: `${file.inLmStudio ? 'inside LM Studio\'s folder' : 'found on this machine'} · ${file.folder}`
                        + ' · runs on the extension\'s own runtime',
                    action: 'file',
                    file: file.file,
                    buttons: [DELETE_BUTTON],
                    remove: { label: file.name, sizeGb: file.sizeGb, file: file.file }
                });
            }

            // What is there now, kept so a delete prunes the list the reader is actually looking at.
            items = [...modelItems, ...staticItems];
            ui.setItems(items);
            ui.setBusy(false);
            ui.setPlaceHolder(
                found?.cli
                    ? `LM Studio found · ${found.list.chat.length} chat model(s) on disk · ${loadedFacts.freeRamGb.toFixed(0)} GB RAM free`
                    : modelItems.length
                        ? `${modelItems.length} model(s) on this machine · ${loadedFacts.freeRamGb.toFixed(0)} GB RAM free`
                        : 'LM Studio is not installed — its own model needs nothing but the .NET SDK'
            );
            log(`Choose a local model: picker filled — ${modelItems.length} model row(s) found`);
        }
    });
    if (!pick) return;

    if (pick.action === 'hub') {
        await addModelFromHub(context);
        void refreshPanels();
        return;
    }
    if (pick.action === 'bundled') {
        await setupBundledModel(context);
        // The built-in path changes `backend`/`modelPath` just like the others, and it returns early — without
        // this, loading the extension's own model from the palette left an open panel naming the old one
        // (reported 2026-09-15).
        void refreshPanels();
        return;
    }
    if (pick.action === 'file') {
        const file = (pick as { file?: string }).file;
        if (!file) return;
        await useModelFile(context, file);
        void refreshPanels();
        return;
    }
    if (pick.action === 'custom') {
        await askForEndpoint();
        void refreshPanels();
        return;
    }
    if (pick.action === 'llama') {
        // Runs the shared command instead of importing the flow: the process and its own file picker live in
        // `llamaServer.ts`, and the command is registered by then (this picker only runs after activation).
        await vscode.commands.executeCommand('rustyPlatform.assistant.startLlamaServer');
        return;
    }

    // An LM Studio row only exists once `discover()` answered, so both are set whenever this is reachable; the
    // guard keeps the types honest rather than asserting.
    const model = pick.model;
    if (!model) return;
    if (!facts || !found?.cli) return;
    await setUpLmStudioModel(model, facts, found);
}

/**
 * Deletes one model's weights from this machine, after a modal warning.
 *
 * Two kinds are listed by the picker and both are handled: a `.gguf` file found on disk (ours or LM Studio's)
 * and LM Studio's own library entry. "Delete" here means the file is really removed — the extension does not
 * move it to a recycle bin — so the warning names the exact folder, and a model that is in use is unloaded
 * before it is touched (Windows locks a file that a process holds open).
 */
async function deleteModelFromDisk(target: DeleteTarget): Promise<boolean> {
    const where = target.lmStudioKey
        ? lmStudioModelFolder(lmStudioModelsRoot(), target.lmStudioKey) ?? target.lmStudioKey
        : target.file ?? '';
    const size = target.sizeGb !== undefined ? ` (${target.sizeGb.toFixed(1)} GB)` : '';
    const confirmed = await vscode.window.showWarningMessage(
        `Delete ${target.label}${size} from this machine?\n\n${where}\n\n`
        + 'The weights are removed from the disk and cannot be recovered. Using this model again means '
        + 'downloading it again.',
        { modal: true },
        'Delete',
        'Cancel'
    );
    if (confirmed !== 'Delete') return false;

    const deleted = target.lmStudioKey
        ? await deleteLmStudioModel(target.lmStudioKey, target.label, target.loaded === true)
        : await deleteModelFile(target.file ?? '', target.label);
    if (!deleted) return false;

    log(`Deleted model from disk: ${target.label} (${where})`);
    void vscode.window.showInformationMessage(`${target.label} was deleted from ${where}.`);
    return true;
}

/** LM Studio's library entry: `<models>/<key>/` holds the weights, so that folder is what goes. */
async function deleteLmStudioModel(key: string, label: string, loaded: boolean): Promise<boolean> {
    const root = lmStudioModelsRoot();
    const folder = lmStudioModelFolder(root, key);
    // A model key is not a path we control: refuse anything that would resolve outside LM Studio's folder.
    if (!folder) {
        void vscode.window.showErrorMessage(
            `Refusing to delete ${label}: "${key}" is not a path inside LM Studio's model folder (${root}).`
        );
        return false;
    }
    if (!fs.existsSync(folder)) {
        void vscode.window.showErrorMessage(
            `Could not find ${label} on disk — LM Studio lists it, but ${folder} does not exist. `
            + 'Remove it from LM Studio itself.'
        );
        return false;
    }

    const cli = findLmsCli();
    if (loaded && cli) {
        // Not waited on for its answer: if the unload fails, the delete below reports what is still held open.
        await run(cli, ['unload', key], 120000);
    }
    try {
        fs.rmSync(folder, { recursive: true, force: true });
    } catch (error) {
        void vscode.window.showErrorMessage(
            `Could not delete ${folder}: ${error instanceof Error ? error.message : String(error)}`
        );
        return false;
    }
    if (fs.existsSync(folder)) {
        void vscode.window.showErrorMessage(
            `Could not delete ${folder} — a runtime may still hold the weights open. Unload it in LM Studio and try again.`
        );
        return false;
    }

    // The pin cannot keep naming a model that is gone; the assistant stays as it is otherwise.
    const cfg = configView(SETTINGS);
    if (cfg.get<string>('model', '') === key) await cfg.update('model', '');
    return true;
}

/** A `.gguf` file the picker listed: the weights, the partial download and the verified marker all go. */
async function deleteModelFile(file: string, label: string): Promise<boolean> {
    const resolved = path.resolve(file);
    if (!fs.existsSync(resolved)) {
        void vscode.window.showErrorMessage(`${label} is no longer on disk — there is nothing to delete.`);
        return false;
    }

    const cfg = configView(SETTINGS);
    const configured = cfg.get<string>('modelPath', '');
    const pinned = !!configured && path.resolve(configured) === resolved;
    const own = ownLlamaServerStatus();
    const served = own.running && own.info ? path.resolve(own.info.modelPath) === resolved : false;

    // A runtime holding the file open makes `unlink` fail on Windows, so whichever one serves it stops first.
    if (pinned && cfg.get<string>('backend', 'off') !== 'off' && bundledRuntimeRunning().running) {
        try { stopModelServer(); } catch { /* best effort — the delete reports what is left */ }
    }
    if (served) {
        try { stopOwnLlamaServer(); } catch { /* best effort */ }
    }

    const kept: string[] = [];
    for (const target of [resolved, `${resolved}.part`, `${resolved}.verified`]) {
        try { fs.unlinkSync(target); } catch { /* already gone */ }
        if (fs.existsSync(target)) kept.push(path.basename(target));
    }
    if (kept.length) {
        void vscode.window.showErrorMessage(
            `${kept.join(', ')} could not be deleted — a runtime may still hold the file open. `
            + 'Press Unload and try again.'
        );
        return false;
    }

    // Clear the pins that named the deleted file, so nothing keeps pointing at a path that no longer exists.
    if (pinned) await cfg.update('modelPath', '');
    if (served) await cfg.update('llamaServerModelPath', '');
    return true;
}

/** Recommended values, one confirmation, with everything visible that a novice is trusting us with. */
async function askLoadOptions(model: LocalModel, facts: SetupFacts): Promise<LoadOptions | undefined> {
    const recommended = recommendedLoadOptions(model, facts);
    const detail = recommended.reasons.join('\n');
    const pick = await vscode.window.showQuickPick(
        [
            { label: '$(check) Use the recommended settings', detail, use: true },
            { label: '$(settings-gear) Change them…', detail: 'Context length, GPU offload, when to unload', use: false }
        ],
        { title: `${model.label} — how should it run?`, ignoreFocusOut: true }
    );
    if (!pick) return undefined;
    if (pick.use) return recommended;

    const context = await vscode.window.showInputBox({
        title: 'Context length (tokens)',
        value: String(recommended.contextLength),
        prompt: 'How much text the model can hold at once. Bigger costs memory.',
        validateInput: (v) => (/^\d{3,7}$/.test(v.trim()) ? undefined : 'A number, e.g. 8192')
    });
    if (!context) return undefined;
    const gpu = await vscode.window.showQuickPick(
        [
            { label: 'off', detail: 'CPU only — safest, and usually faster on a shared-memory GPU' },
            { label: 'max', detail: 'Push everything to the GPU' },
            { label: '0.5', detail: 'Half of the layers on the GPU' }
        ],
        { title: 'GPU offload', ignoreFocusOut: true }
    );
    if (!gpu) return undefined;
    const ttl = await vscode.window.showQuickPick(
        [
            { label: '15 minutes', detail: 'Frees the memory when you stop working', seconds: 900 },
            { label: '1 hour', detail: '', seconds: 3600 },
            { label: 'keep loaded', detail: 'Never unload automatically', seconds: 0 }
        ],
        { title: 'Unload the model when idle for…', ignoreFocusOut: true }
    );
    if (!ttl) return undefined;
    return { ...recommended, contextLength: Number(context), gpu: gpu.label, ttlSeconds: ttl.seconds };
}

async function setUpLmStudioModel(model: LocalModel, facts: SetupFacts, found: Discovery): Promise<void> {
    const options = await askLoadOptions(model, facts);
    if (!options) return;

    const report = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `Loading ${model.label}…`, cancellable: false },
        async (progress) =>
            load({
                model,
                options,
                facts,
                server: found.server,
                onProgress: (message) => progress.report({ message }),
                confirmOverBudget: async (estimate) => {
                    const answer = await vscode.window.showWarningMessage(
                        `${model.label} needs about ${estimate.totalGiB.toFixed(1)} GB and only ${facts.freeRamGb.toFixed(1)} GB is free. `
                        + 'Loading it may push the machine into swap.',
                        { modal: true },
                        'Load anyway',
                        'Cancel'
                    );
                    return answer === 'Load anyway';
                }
            })
    );
    if (report.cancelled) return;
    if (!report.ok || !report.endpoint) {
        const pick = await vscode.window.showErrorMessage(
            `Loading ${model.label} failed. ${report.message ?? ''}`,
            'Copy details',
            'Show status'
        );
        if (pick === 'Copy details') {
            await vscode.env.clipboard.writeText(`lms load failed\n${report.message ?? ''}\n\n${report.logTail ?? ''}`);
        }
        if (pick === 'Show status') await vscode.commands.executeCommand('rustyPlatform.assistant.status');
        return;
    }

    await wireSettings(report.endpoint, options.identifier);

    // Prove it before the user touches code.
    const proof = await proveItWorks();
    const raised = proof.raisedBudget
        ? ` It thinks before it answers, so the answer budget was raised to ${proof.raisedBudget}`
        + `${proof.thinkingTokens ? ` (it spent ${proof.thinkingTokens} tokens thinking about a one-word reply)` : ''}.`
        : '';
    const pick = await vscode.window.showInformationMessage(
        proof.ok
            ? `Ready — ${model.label} is answering on ${report.endpoint}.${raised} Try "AI: Implement in Function…" in a code-behind file.`
            : `The model is loaded on ${report.endpoint}, but the test request came back empty. ${proof.why ?? ''}`
            + ' Try "AI: Status and Hardware Check".',
        'Show status',
        'OK'
    );
    if (pick === 'Show status') await vscode.commands.executeCommand('rustyPlatform.assistant.status');

    // An open designer panel has to hear about this: the model just changed under it, and it is the panel — not
    // the notification — that the user looks at next (reported 2026-09-15).
    void refreshPanels();
}

/**
 * Writes the three settings that make the feature work.
 *
 * Shared with the designer's ⚙ Code Fix/AI-Assist Settings panel, which performs exactly this step after a successful load
 * — one implementation, so the two front doors cannot end up pointing at different addresses.
 */
export async function wireSettings(endpoint: string, modelIdentifier: string): Promise<void> {
    const cfg = configView(SETTINGS);
    await cfg.update('backend', 'external', vscode.ConfigurationTarget.Global);
    await cfg.update('endpoint', endpoint, vscode.ConfigurationTarget.Global);
    await cfg.update('model', modelIdentifier, vscode.ConfigurationTarget.Global);
    log(`AI assist wired to ${endpoint} with model "${modelIdentifier}"`);
}

/**
 * A one-line round trip, so "ready" means ready rather than "the CLI exited 0".
 *
 * It also **measures whether the model thinks**, because that is not visible from the model list and it
 * is the difference between working and silence: measured 2026-09-15, `qwen/qwen3.5-9b` spent 837 reasoning
 * tokens before answering a one-line question, so with a 900-token budget it wrote `content: ""` and the
 * extension reported "0 characters". When thinking is detected the answer budget is raised here, because
 * that is precisely the setting a novice would never know to change.
 */
export interface ProofResult {
    ok: boolean;
    /** Characters of thinking the test request produced (0 for a model that answers directly). */
    thinkingChars: number;
    thinkingTokens?: number;
    /** Set when the answer budget had to be raised, and to what. */
    raisedBudget?: number;
    /** Why the test came back empty, when it did. */
    why?: string;
}

export async function proveItWorks(): Promise<ProofResult> {
    const cfg = configView(SETTINGS);
    const start = cfg.get<number>('maxTokens', 8192);
    const ask = async (budget: number) => {
        const live = normalizeAssistantConfig({
            backend: 'external',
            endpoint: cfg.get<string>('endpoint', ''),
            model: cfg.get<string>('model', ''),
            maxTokens: budget,
            timeoutSeconds: 180
        });
        return chatDetailed(live, [{ role: 'user', content: 'Reply with the single word: ready' }], {});
    };

    try {
        let outcome = await ask(start);
        // A thinking model needs room to think *and* to answer. Retry once at the working floor, then at
        // the maximum — only ever when an empty answer is explained by thinking. Never guess otherwise.
        let raised: number | undefined;
        for (const budget of [8192, 16384]) {
            // `start <= 0` is Unlimited: it already asked for everything, so a smaller cap cannot help.
            if (start <= 0 || outcome.text.trim() || !outcome.reasoning || budget <= start || budget <= (raised ?? 0)) break;
            log(`The test request produced no answer but ${outcome.reasoning.length} characters of thinking `
                + `— retrying with maxTokens = ${budget}.`);
            raised = budget;
            outcome = await ask(budget);
        }
        const thinkingChars = outcome.reasoning.length;
        log(`Test request: ${outcome.text.trim().slice(0, 60) || '(no answer)'}`
            + `${thinkingChars ? ` after ${thinkingChars} characters of thinking` : ''}`
            + `${outcome.reasoningTokens ? ` (${outcome.reasoningTokens} thinking tokens)` : ''}`
            + `, finish reason "${outcome.finishReason ?? 'unknown'}".`);

        if (!outcome.text.trim()) {
            return {
                ok: false,
                thinkingChars,
                thinkingTokens: outcome.reasoningTokens,
                raisedBudget: raised,
                why: describeEmptyAnswer(outcome.text, {
                    reasoningChars: thinkingChars,
                    reasoningTokens: outcome.reasoningTokens,
                    finishReason: outcome.finishReason
                })
            };
        }
        // It answered — but if it thinks, keep the budget at the floor so real methods are not cut off.
        // `start > 0` because Unlimited is not a budget to raise, and lowering it here would take it away.
        if (thinkingChars > 0 && start > 0 && start < 8192) {
            await cfg.update('maxTokens', 8192, vscode.ConfigurationTarget.Global);
            raised = 8192;
        }
        return { ok: true, thinkingChars, thinkingTokens: outcome.reasoningTokens, raisedBudget: raised };
    } catch (err) {
        log(`Test request failed: ${err instanceof Error ? err.message : String(err)}`);
        return { ok: false, thinkingChars: 0, why: err instanceof Error ? err.message : String(err) };
    }
}

/** "A server I run myself" — for Ollama, a hand-built llama-server, or anything else. */
async function askForEndpoint(): Promise<void> {
    const cfg = configView(SETTINGS);
    const endpoint = await vscode.window.showInputBox({
        title: 'Address of your local server',
        value: cfg.get<string>('endpoint', 'http://127.0.0.1:1234/v1'),
        placeHolder: 'http://127.0.0.1:11434/v1',
        prompt: 'The OpenAI-compatible base URL, ending in /v1',
        ignoreFocusOut: true,
        validateInput: (v) => (/^https?:\/\/\S+$/i.test(v.trim()) ? undefined : 'An http:// or https:// address')
    });
    if (!endpoint) return;
    await cfg.update('backend', 'external', vscode.ConfigurationTarget.Global);
    await cfg.update('endpoint', endpoint.trim(), vscode.ConfigurationTarget.Global);
    void vscode.window.showInformationMessage(
        'Endpoint saved. Run "AI: Status and Hardware Check" to see the models it offers, and to pin one.'
    );
}

/** "AI: Unload the Loaded Model" — frees the memory without hunting for the GUI. */
export async function unloadLoadedModel(): Promise<void> {
    if (!findLmsCli()) {
        void vscode.window.showWarningMessage('LM Studio is not installed on this machine.');
        return;
    }
    // Announced: `lms unload` can take a long time — and up to two minutes when the helper is not answering —
    // and a button that is silent for that long is indistinguishable from a broken one (reported 2026-12-07).
    const result = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'Unloading the local models…', cancellable: false },
        () => unloadAll()
    );
    if (!result.ok) {
        void vscode.window.showErrorMessage(`Could not unload: ${result.message ?? ''}`);
        return;
    }
    log('LM Studio models unloaded');
    // Same reason as the load path: the panel would otherwise keep naming the model that is gone.
    void refreshPanels();
    void vscode.window.showInformationMessage('Every model is unloaded — its memory is free again.');
}
