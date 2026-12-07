'use strict';

/**
 * The chat file: what is kept, what is dropped, and which conversation is which.
 *
 * The panel persists a conversation so a reload does not throw it away, and the rules that decide its shape —
 * the title, the workspace grouping, the bounds — are pure functions here. The tests drive them with plain
 * objects, which is what lets the file format be pinned without an editor or a filesystem.
 */

const { test, ok, equal } = require('../../lib/harness');
const { compiled } = require('../../lib/harness');

const store = compiled('ai/chatStore');

const turn = (role, text) => ({ role, text });

test('a junk or truncated file is an empty store, never an error', () => {
    equal(store.parseStore(undefined), { version: 1, chats: [] });
    equal(store.parseStore(''), { version: 1, chats: [] });
    equal(store.parseStore('{ not json'), { version: 1, chats: [] });
    equal(store.parseStore('null'), { version: 1, chats: [] });
    equal(store.parseStore('{"chats":"nope"}'), { version: 1, chats: [] });
});

test('unusable entries are dropped and usable ones kept', () => {
    const parsed = store.parseStore(JSON.stringify({
        version: 1,
        chats: [
            null,
            { id: '', turns: [] },
            { id: 'good', workspace: '/w', updatedAt: 5, turns: [turn('user', 'hello'), turn('narrator', '?'), turn('assistant', 'hi')] }
        ]
    }));
    equal(parsed.chats.length, 1);
    equal(parsed.chats[0].id, 'good');
    equal(parsed.chats[0].turns.map((t) => t.role), ['user', 'assistant'], 'an unknown role is not a turn');
    equal(parsed.chats[0].title, 'hello', 'the title comes from the first question');
});

test('the title is the first question, one line, cut to fit', () => {
    equal(store.titleFor([]), 'New chat');
    equal(store.titleFor([turn('assistant', 'hi')]), 'New chat');
    equal(store.titleFor([turn('user', '\n  \nFix the blink loop please\nmore')]), 'Fix the blink loop please');
    const long = store.titleFor([turn('user', 'x'.repeat(200))]);
    equal(long.length, 60);
    ok(long.endsWith('…'), 'a cut title says it was cut');
});

test('upsert replaces by id, renames from the turns and keeps the newest first', () => {
    const one = { ...store.newChat('a', '/w', 1), turns: [turn('user', 'first question')] };
    let s = store.upsertChat(store.emptyStore(), one);
    equal(s.chats.length, 1);
    equal(s.chats[0].title, 'first question');

    const renamed = { ...one, title: 'kept name' };
    s = store.upsertChat(s, renamed);
    equal(s.chats.length, 1, 'the same id is replaced, not duplicated');
    equal(s.chats[0].title, 'kept name');

    const later = { ...store.newChat('b', '/w', 2), turns: [] };
    s = store.upsertChat(s, later);
    equal(s.chats.map((c) => c.id), ['b', 'a'], 'newest first');
});

test('a conversation is listed only in its own workspace', () => {
    let s = store.emptyStore();
    s = store.upsertChat(s, { ...store.newChat('in-project', '/proj', 1), turns: [] });
    s = store.upsertChat(s, { ...store.newChat('elsewhere', '/other', 2), turns: [] });
    s = store.upsertChat(s, { ...store.newChat('no-window', undefined, 3), turns: [] });

    equal(store.chatsFor(s, '/proj').map((c) => c.id), ['in-project']);
    equal(store.chatsFor(s, '/other').map((c) => c.id), ['elsewhere']);
    equal(store.chatsFor(s, undefined).map((c) => c.id), ['no-window'], 'an empty window has its own list');
});

test('remove drops one chat and leaves the rest', () => {
    let s = store.emptyStore();
    s = store.upsertChat(s, { ...store.newChat('a', '/w', 1), turns: [] });
    s = store.upsertChat(s, { ...store.newChat('b', '/w', 2), turns: [] });
    equal(store.removeChat(s, 'a').chats.map((c) => c.id), ['b']);
});

test('sessions are never dropped: only a single conversation is bounded', () => {
    // The old store capped the whole file at 50 chats, machine-wide — the oldest project's history went when a
    // busy one kept going. Chats are one file per session now, so the list is unbounded and only a conversation
    // that would never finish is trimmed.
    let s = store.emptyStore();
    for (let i = 0; i < 60; i += 1) {
        s = store.upsertChat(s, { ...store.newChat(`chat-${i}`, '/w', i), turns: [] });
    }
    equal(s.chats.length, 60, 'sixty conversations are sixty files');
    equal(s.chats[0].id, 'chat-59', 'newest first');

    const long = { ...store.newChat('long', '/w', 1), turns: [] };
    for (let i = 0; i < store.MAX_TURNS + 20; i += 1) long.turns.push(turn('user', `q${i}`));
    const trimmed = store.upsertChat(store.emptyStore(), long);
    equal(trimmed.chats[0].turns.length, store.MAX_TURNS);
    equal(trimmed.chats[0].turns[trimmed.chats[0].turns.length - 1].text, `q${store.MAX_TURNS + 19}`, 'the newest turns survive');
});

test('a conversation is one file in the project, and its name cannot escape that folder', () => {
    equal(store.CHAT_DIR, 'chats', 'the folder is a plain, findable name in the project root');
    equal(store.chatFileName('chat-mxdd9049-r705mq'), 'chat-mxdd9049-r705mq.json', 'a generated id is its name');
    equal(store.chatFileName('../../main.rs'), 'main.rs.json', 'a path in an id is a name, not a path');
    equal(store.chatFileName('a/b\\c'), 'a-b-c.json', 'separators become dashes');
    equal(store.chatFileName('..'), 'chat.json', 'and an id that empties out still names a file');
    equal(store.chatFileName(''), 'chat.json');
});

test('a chat file round-trips, and a file that is not one reads as no chat', () => {
    // What is written is what `remember()` writes: the chat as the store holds it, titled from its first question.
    const chat = store.upsertChat(store.emptyStore(), {
        ...store.newChat('chat-1', '/w', 7),
        turns: [turn('user', 'why the blink?'), turn('assistant', 'because…')],
    }).chats[0];
    const text = store.serialiseChat(chat);
    ok(text.endsWith('\n'), 'the file ends with a newline');
    ok(text.includes('\n  "id"'), 'and is indented, because a developer may open it');
    equal(store.parseChat(text), chat, 'what was written is what is read');

    equal(store.parseChat(undefined), undefined, 'nothing is no chat');
    equal(store.parseChat(''), undefined);
    equal(store.parseChat('{ not json'), undefined, 'a truncated write is one lost chat, not an error');
    equal(store.parseChat('{"turns": []}'), undefined, 'a chat with no id cannot be named, so it is not a chat');
});
