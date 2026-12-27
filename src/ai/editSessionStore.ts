/* The storage half of undo: what a file looked like just before an agent turn touched it.
 *
 * Split from `editSession.ts` on purpose. This module touches only the filesystem and plain strings — no
 * `vscode`, no window, no `Uri` — so the part that decides *whether it is safe to put a file back* can be
 * driven by the suite with real files in a temporary folder. The dialog and the palette command live in the
 * other half.
 *
 * WHAT IS SAVED, AND WHEN. On the *first* write to a path in a turn, the previous bytes (or "the file did not
 * exist") are copied into the session folder. Nothing is saved for a file the model only read. When the turn
 * ends, the hash of what the agent left is recorded too, which is what makes "revert" safe:
 *
 *   - the file still holds what the agent wrote  -> restore the saved bytes (or delete a created file);
 *   - the file was edited since (by the developer, or the Designer) -> do NOT touch it, and say so. Silently
 *     discarding somebody's work is not "undo the agent's change".
 *
 * The manifest is on disk, not in memory, so a window reload does not lose the ability to undo.
 */

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

/** One file an agent turn touched. */
export interface EditEntry {
    /** Absolute filesystem path, as written. */
    path: string;
    /** False when the model created the file: reverting deletes it. */
    existed: boolean;
    /** The saved copy of the previous bytes, relative to the session folder. */
    backup?: string;
    /** Hash of the previous bytes, for the log and for a sanity check on restore. */
    beforeSha?: string;
    /**
     * Hash of what the agent left, or `absent` when it deleted the file. Undefined means the turn never
     * finished — an open session cannot be reverted safely.
     */
    afterSha?: string;
}

export interface EditManifest {
    id: string;
    /** What the turn was about — the request that started it. */
    label: string;
    startedAt: number;
    finishedAt?: number;
    files: EditEntry[];
}

/** Where the model left a path: its content hash, or `absent` when it does not exist. */
export type CurrentState = string;

/** The state a path has when it is not there. A constant so a hash can never collide with it. */
export const ABSENT = 'absent';

/** What reverting one entry would do. */
export type RevertDecision = 'restore' | 'delete' | 'conflict' | 'unchanged' | 'unfinished';

/**
 * Decide what to do with one entry. Pure, and the whole safety story is here.
 *
 * `unchanged` is not a failure: a file the agent wrote and then restored itself needs no action. `conflict` is
 * the protected case — somebody else changed the file after the agent did.
 */
export function decideRevert(entry: EditEntry, current: CurrentState): RevertDecision {
    if (!entry.afterSha) return 'unfinished';
    if (current !== entry.afterSha) return 'conflict';
    if (!entry.existed) return 'delete';
    if (entry.beforeSha && current === entry.beforeSha) return 'unchanged';
    return 'restore';
}

/** The plan for a whole session, so the confirmation dialog can say exactly what will happen. */
export interface RevertPlan {
    restore: EditEntry[];
    remove: EditEntry[];
    /** Files edited after the agent did — left alone. */
    conflicts: EditEntry[];
    /** Entries with nothing to do (see `decideRevert`). */
    skipped: EditEntry[];
}

export function planRevert(manifest: EditManifest, current: (entry: EditEntry) => CurrentState): RevertPlan {
    const plan: RevertPlan = { restore: [], remove: [], conflicts: [], skipped: [] };
    for (const entry of manifest.files) {
        switch (decideRevert(entry, current(entry))) {
            case 'restore':
                plan.restore.push(entry);
                break;
            case 'delete':
                plan.remove.push(entry);
                break;
            case 'conflict':
                plan.conflicts.push(entry);
                break;
            default:
                plan.skipped.push(entry);
                break;
        }
    }
    return plan;
}

/** The dialog's own sentence: what reverting will do, and what it will not. */
export function describeRevertPlan(plan: RevertPlan): string {
    const parts: string[] = [];
    if (plan.restore.length) parts.push(`restore ${plan.restore.length} file(s)`);
    if (plan.remove.length) parts.push(`delete ${plan.remove.length} file(s) the agent created`);
    if (plan.conflicts.length) {
        parts.push(`leave ${plan.conflicts.length} file(s) alone because they changed after the agent's edit`);
    }
    if (parts.length === 0) return 'Nothing to revert — the files already match their state before the turn.';
    return parts.join(', ') + '.';
}

/** A hash of file bytes, as the manifest stores it. */
export function hashText(text: string): string {
    return crypto.createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
}

/** The hash of a file on disk, or `absent`. */
export function stateOf(file: string): CurrentState {
    try {
        return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    } catch {
        return ABSENT;
    }
}

/** Where one session lives. */
export function sessionFolderPath(rootDir: string, id: string): string {
    return path.join(rootDir, id);
}

/** How many sessions to keep before the oldest is pruned. */
const KEEP_SESSIONS = 20;

/** Read a manifest, or undefined when it is missing or unreadable. */
export function readManifest(rootDir: string, id: string): EditManifest | undefined {
    try {
        return JSON.parse(fs.readFileSync(path.join(sessionFolderPath(rootDir, id), 'manifest.json'), 'utf8')) as EditManifest;
    } catch {
        return undefined;
    }
}

/** The id of the most recent session, if any — what the Revert button acts on. */
export function lastSessionId(rootDir: string): string | undefined {
    try {
        const id = fs.readFileSync(path.join(rootDir, 'last.txt'), 'utf8').trim();
        return id || undefined;
    } catch {
        return undefined;
    }
}

function writeLastSession(rootDir: string, id: string): void {
    fs.mkdirSync(rootDir, { recursive: true });
    fs.writeFileSync(path.join(rootDir, 'last.txt'), id + '\n', 'utf8');
}

/** Delete all but the newest few session folders, so undo does not grow without limit. */
export function pruneSessions(rootDir: string, keep = KEEP_SESSIONS): void {
    try {
        const names = fs.readdirSync(rootDir, { withFileTypes: true })
            .filter((entry) => entry.isDirectory() && entry.name.startsWith('edit-'))
            .map((entry) => entry.name)
            .sort();
        for (const name of names.slice(0, Math.max(0, names.length - keep))) {
            fs.rmSync(path.join(rootDir, name), { recursive: true, force: true });
        }
    } catch {
        /* nothing to prune */
    }
}

/**
 * An edit session in progress.
 *
 * `before` is idempotent per path — a file written twice in one turn keeps the bytes from before the *first*
 * write, which is exactly "the state just before editing started".
 */
export interface AgentEditSession {
    readonly id: string;
    /** Record a path's current bytes, if they are not recorded yet. Called before the code overwrites it. */
    before(fsPath: string): Promise<void>;
    /** Close the session: hash what the agent left, write the manifest, prune old sessions. */
    finish(): Promise<EditManifest>;
    /** The paths touched so far — the panel says how many. */
    paths(): string[];
}

/** Resume-safe session ids: sortable, and unique per start. */
function newSessionId(now = Date.now()): string {
    return `edit-${now.toString(36)}`;
}

/**
 * Start a session. Nothing is written until the model actually touches a file, so a read-only turn leaves no
 * record — and `last.txt` keeps pointing at the previous turn, which is what the Revert button shows.
 */
export function beginAgentEditSession(rootDir: string, label: string): AgentEditSession {
    const id = newSessionId();
    const folder = sessionFolderPath(rootDir, id);
    const files: EditEntry[] = [];
    const seen = new Set<string>();
    let sequence = 0;
    let closed = false;

    return {
        id,
        paths: () => files.map((entry) => entry.path),
        async before(fsPath: string): Promise<void> {
            if (closed || seen.has(fsPath)) return;
            seen.add(fsPath);
            fs.mkdirSync(folder, { recursive: true });
            let existed = false;
            let beforeSha: string | undefined;
            let backup: string | undefined;
            try {
                const bytes = await fs.promises.readFile(fsPath);
                existed = true;
                beforeSha = crypto.createHash('sha256').update(bytes).digest('hex');
                backup = `before-${sequence}.bak`;
                sequence += 1;
                await fs.promises.writeFile(path.join(folder, backup), bytes);
            } catch {
                // A file that is not there is the normal case for a new module: revert means "delete it".
                existed = false;
            }
            files.push({ path: fsPath, existed, backup, beforeSha });
        },
        async finish(): Promise<EditManifest> {
            closed = true;
            const manifest: EditManifest = { id, label, startedAt: Date.now(), finishedAt: Date.now(), files };
            if (files.length === 0) return manifest;
            for (const entry of files) {
                entry.afterSha = stateOf(entry.path);
            }
            fs.mkdirSync(folder, { recursive: true });
            fs.writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify(manifest, undefined, 2), 'utf8');
            writeLastSession(rootDir, id);
            pruneSessions(rootDir);
            return manifest;
        }
    };
}

/**
 * Put the files of one session back, and answer what happened.
 *
 * The backup bytes are hashed again before they are written: a truncated copy would otherwise be "restored"
 * over a working file, which is the one failure worse than no undo at all.
 */
export async function revertSession(rootDir: string, id: string): Promise<{ plan: RevertPlan; manifest: EditManifest } | undefined> {
    const manifest = readManifest(rootDir, id);
    if (!manifest) return undefined;
    const folder = sessionFolderPath(rootDir, id);
    const plan = planRevert(manifest, (entry) => stateOf(entry.path));
    for (const entry of [...plan.restore, ...plan.remove]) {
        try {
            if (entry.existed && entry.backup) {
                const saved = await fs.promises.readFile(path.join(folder, entry.backup));
                if (entry.beforeSha && crypto.createHash('sha256').update(saved).digest('hex') !== entry.beforeSha) {
                    plan.conflicts.push(entry);
                    continue;
                }
                await fs.promises.writeFile(entry.path, saved);
            } else {
                await fs.promises.rm(entry.path, { force: true });
            }
        } catch {
            plan.conflicts.push(entry);
        }
    }
    // Read back rather than assume: what is on disk now is what a second Revert must compare against.
    for (const entry of manifest.files) {
        entry.afterSha = stateOf(entry.path);
    }
    fs.writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify(manifest, undefined, 2), 'utf8');
    return { plan, manifest };
}
