/* The disk half of the chat store: one JSON file per conversation, inside the project.
 *
 * WHERE AND WHY. A conversation belongs to the project it was had in, so it lives there — `<root>/chats/`
 * — rather than in this installation's `globalStorage`. That is what lets a chat survive a reinstall, a
 * second machine, or a window that was never reloaded, and what lets a developer read, copy or delete one
 * with the tools they already use on the project.
 *
 * WHY IT IS ITS OWN MODULE. `chatStore.ts` holds the data decisions and no IO; this holds the IO and no
 * decisions, which is what lets the layout be tested against a temporary folder instead of an editor. The
 * view (`aiChatView.ts`) is the only caller, and it keeps the logging: nothing here throws to the user, and
 * nothing here imports `vscode`.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
    CHAT_DIR,
    chatFileName,
    chatsFor,
    emptyStore,
    parseChat,
    parseStore,
    serialiseChat,
    storeOf,
    type ChatStoreFile,
    type StoredChat
} from './chatStore';

/** The folder a project's conversations live in. */
export function chatsDir(root: string): string {
    return path.join(root, CHAT_DIR);
}

/**
 * Every conversation file in `<root>/chats`, newest first.
 *
 * A missing folder is "no chats yet". A file that is not a chat is skipped — a truncated write, or something
 * else the developer put there, must not take the panel down with it.
 */
export function readProjectChats(root: string): ChatStoreFile {
    let names: string[];
    try {
        names = fs.readdirSync(chatsDir(root));
    } catch {
        return emptyStore();
    }
    const chats: StoredChat[] = [];
    for (const name of names) {
        if (!name.endsWith('.json')) continue;
        try {
            const chat = parseChat(fs.readFileSync(path.join(chatsDir(root), name), 'utf8'));
            if (chat) chats.push(chat);
        } catch {
            /* one unreadable file is one missing conversation, not a broken panel */
        }
    }
    return storeOf(chats);
}

/** The extension-wide file, used by an empty window, which has no project to write into. */
export function readGlobalChats(file: string): ChatStoreFile {
    try {
        return parseStore(fs.readFileSync(file, 'utf8'));
    } catch {
        return emptyStore();
    }
}

export function writeGlobalChats(file: string, store: ChatStoreFile): void {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(store), 'utf8');
}

/** Writes one conversation into the project, creating the folder and the ignore line on the way. */
export function writeChatFile(root: string, chat: StoredChat): void {
    fs.mkdirSync(chatsDir(root), { recursive: true });
    ensureChatsIgnored(root);
    fs.writeFileSync(path.join(chatsDir(root), chatFileName(chat.id)), serialiseChat(chat), 'utf8');
}

/** Deletes one conversation. Already gone is not an error — the caller may have deleted it in a file manager. */
export function deleteChatFile(root: string, id: string): void {
    fs.rmSync(path.join(chatsDir(root), chatFileName(id)), { force: true });
}

/**
 * Puts `chats/` in the project's `.gitignore` if it is not there.
 *
 * A conversation is working material — prompts, the model's code, whatever was pasted into it — and without
 * this the next `git add .` would stage it. Checked on every write rather than once, because `.gitignore` is
 * a file the developer may rewrite; the check is a small read, and a write only happens when the line is
 * genuinely absent. Other ignore spellings (`/chats`, `chats/**`) count as present.
 */
export function ensureChatsIgnored(root: string): void {
    const file = path.join(root, '.gitignore');
    const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (/(^|\n)\s*\/?chats(\/|\/\*\*)?\s*(\r?\n|$)/.test(text)) return;
    const separator = text === '' || text.endsWith('\n') ? '' : '\n';
    fs.writeFileSync(file, `${text}${separator}chats/\n`, 'utf8');
}

/**
 * Carries this project's chats over from the old machine-wide file, once.
 *
 * The folder's existence is the marker: before the move every chat lived in `globalStorage/ai-chats.json`,
 * and after it a project's chats live here. So the copy runs only when there is no `chats/` folder yet, and
 * a conversation deleted afterwards is never resurrected. Chats with no turns are skipped: they were empty
 * windows in a picker, not conversations. A project with nothing to carry over gets no folder and no
 * `.gitignore` line — neither is created until there is a conversation to keep.
 */
export function migrateProjectChats(root: string, legacy: ChatStoreFile): number {
    if (fs.existsSync(chatsDir(root))) return 0;
    const mine = chatsFor(legacy, root).filter((chat) => chat.turns.length > 0);
    for (const chat of mine) writeChatFile(root, chat);
    return mine.length;
}
