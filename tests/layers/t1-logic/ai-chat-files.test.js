'use strict';

/**
 * Where a conversation is kept: one JSON file per chat, inside the project.
 *
 * The behaviour worth pinning is the layout and its consequences — a chat written into `<root>/chats` is a
 * chat read back from it, `chats/` is ignored by git without touching the rest of `.gitignore`, deleting a
 * chat deletes its file, and the move out of the old machine-wide file happens exactly once so a conversation
 * deleted since does not come back. Real temporary directories, because the thing under test is a walk over
 * real `readdir`/`readFile` results — and because the module has no `vscode` import, which is what lets t1
 * reach it.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, ok, equal, notOk } = require('../../lib/harness');
const { compiled } = require('../../lib/harness');

const files = compiled('ai/chatFiles');
const store = compiled('ai/chatStore');

function makeProject() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'rusty-chats-'));
}

function chat(id, workspace, updatedAt, turns) {
    return { ...store.newChat(id, workspace, updatedAt), turns };
}

const ask = (text) => ({ role: 'user', text });
const answer = (text) => ({ role: 'assistant', text });

test('a chat is one file in the project, and it is read back as the same chat', () => {
    const root = makeProject();
    const first = chat('chat-b', root, 20, [ask('first question'), answer('an answer')]);
    const second = chat('chat-a', root, 10, [ask('an older question')]);

    files.writeChatFile(root, first);
    files.writeChatFile(root, second);

    ok(fs.existsSync(path.join(root, 'chats', 'chat-b.json')), 'the file is named after the id');
    const text = fs.readFileSync(path.join(root, 'chats', 'chat-b.json'), 'utf8');
    ok(text.includes('\n  "id"'), 'and is human-readable JSON, because it lives in the project');

    const read = files.readProjectChats(root);
    equal(read.chats.map((c) => c.id), ['chat-b', 'chat-a'], 'newest first');
    equal(read.chats[0].turns.map((t) => t.text), ['first question', 'an answer'], 'with its turns intact');

    fs.rmSync(root, { recursive: true, force: true });
});

test('a folder that is not there is no chats yet, and a file that is not a chat is skipped', () => {
    const root = makeProject();
    equal(files.readProjectChats(root).chats, [], 'no folder, no chats');

    fs.mkdirSync(path.join(root, 'chats'));
    fs.writeFileSync(path.join(root, 'chats', 'chat-ok.json'), store.serialiseChat(chat('chat-ok', root, 1, [ask('hi')])));
    fs.writeFileSync(path.join(root, 'chats', 'broken.json'), '{"id": "chat-broken", "tur');
    fs.writeFileSync(path.join(root, 'chats', 'notes.txt'), 'not a chat');
    fs.writeFileSync(path.join(root, 'chats', 'no-id.json'), '{"turns": []}');

    equal(files.readProjectChats(root).chats.map((c) => c.id), ['chat-ok'], 'the usable chat survives the junk');

    fs.rmSync(root, { recursive: true, force: true });
});

test('deleting a chat deletes its file and leaves the others alone', () => {
    const root = makeProject();
    files.writeChatFile(root, chat('keep', root, 1, [ask('a')]));
    files.writeChatFile(root, chat('drop', root, 2, [ask('b')]));
    files.deleteChatFile(root, 'drop');
    equal(files.readProjectChats(root).chats.map((c) => c.id), ['keep']);
    files.deleteChatFile(root, 'drop'); // already gone: a second Delete click must not throw
    notOk(fs.existsSync(path.join(root, 'chats', 'drop.json')));

    fs.rmSync(root, { recursive: true, force: true });
});

test('an id from a file cannot name a path outside the chats folder', () => {
    const root = makeProject();
    files.writeChatFile(root, chat('../../escaped', root, 1, [ask('x')]));
    equal(fs.existsSync(path.join(path.dirname(root), 'escaped.json')), false, 'nothing was written outside the project');
    equal(fs.readdirSync(path.join(root, 'chats')).length, 1, 'the chat landed inside chats/');
    files.writeChatFile(root, chat('..', root, 2, [ask('y')]));
    equal(fs.readdirSync(path.join(root, 'chats')).sort(), ['chat.json', 'escaped.json'], 'and a nameless id still gets a file');

    fs.rmSync(root, { recursive: true, force: true });
});

test('chats/ goes into .gitignore once, without disturbing what is there', () => {
    const root = makeProject();
    const ignore = path.join(root, '.gitignore');
    fs.writeFileSync(ignore, '/target');

    files.writeChatFile(root, chat('one', root, 1, [ask('a')]));
    equal(fs.readFileSync(ignore, 'utf8'), '/target\nchats/\n', 'appended on its own line, after the existing rule');

    files.writeChatFile(root, chat('two', root, 2, [ask('b')]));
    equal(fs.readFileSync(ignore, 'utf8').match(/chats/g).length, 1, 'a second write does not add it again');

    const trailing = makeProject();
    fs.writeFileSync(path.join(trailing, '.gitignore'), '/target\n');
    files.writeChatFile(trailing, chat('one', trailing, 1, [ask('a')]));
    equal(fs.readFileSync(path.join(trailing, '.gitignore'), 'utf8'), '/target\nchats/\n', 'no blank line when there already is one');

    const absent = makeProject();
    files.writeChatFile(absent, chat('one', absent, 1, [ask('a')]));
    equal(fs.readFileSync(path.join(absent, '.gitignore'), 'utf8'), 'chats/\n', 'created when the project has none');

    const spelled = makeProject();
    fs.writeFileSync(path.join(spelled, '.gitignore'), '/chats/\n');
    files.writeChatFile(spelled, chat('one', spelled, 1, [ask('a')]));
    equal(fs.readFileSync(path.join(spelled, '.gitignore'), 'utf8'), '/chats/\n', 'another spelling of the same rule counts');

    for (const dir of [root, trailing, absent, spelled]) fs.rmSync(dir, { recursive: true, force: true });
});

test('the old machine-wide file is carried over once, and a deleted chat does not come back', () => {
    const root = makeProject();
    const other = makeProject();
    const legacy = store.storeOf([
        chat('mine-1', root, 3, [ask('about this project')]),
        chat('mine-empty', root, 2, []),
        chat('theirs', other, 1, [ask('about another project')]),
    ]);

    equal(files.migrateProjectChats(root, legacy), 1, 'only this project, only conversations with turns');
    equal(files.readProjectChats(root).chats.map((c) => c.id), ['mine-1'], 'the chat is in the project now');

    files.deleteChatFile(root, 'mine-1');
    equal(files.migrateProjectChats(root, legacy), 0, 'the folder is the marker: the move already happened');
    equal(files.readProjectChats(root).chats, [], 'so a chat deleted since stays deleted');

    const fresh = makeProject();
    equal(files.migrateProjectChats(fresh, store.emptyStore()), 0, 'a project with nothing to carry gets nothing');
    notOk(fs.existsSync(path.join(fresh, 'chats')), 'not even an empty folder');
    notOk(fs.existsSync(path.join(fresh, '.gitignore')), 'and no .gitignore line for a folder it does not have');

    for (const dir of [root, other, fresh]) fs.rmSync(dir, { recursive: true, force: true });
});

test('the empty window keeps the extension-wide file, and it round-trips', () => {
    const root = makeProject();
    const file = path.join(root, 'globalStorage', 'ai-chats.json');
    equal(files.readGlobalChats(file).chats, [], 'a missing file is no chats');

    const saved = store.storeOf([chat('window-chat', undefined, 5, [ask('no folder open')])]);
    files.writeGlobalChats(file, saved);
    equal(files.readGlobalChats(file).chats.map((c) => c.id), ['window-chat']);

    fs.rmSync(root, { recursive: true, force: true });
});
