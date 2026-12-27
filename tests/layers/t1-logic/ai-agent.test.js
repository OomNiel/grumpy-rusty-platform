'use strict';

/**
 * Agent mode: the rules, the undo, and the API notes (asked 2026-12-08).
 *
 * The failure these pin is on record in `chats/` of a real test project: asked to add a weather panel, the model
 * answered with an example, then — asked to implement it — listed three steps and did nothing. So the tests here
 * are about *policy* (does the prompt demand edits, does the loop not believe a claim without a build) and about
 * the one mechanism that makes autonomy survivable: the snapshot every `write_file` takes first.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, ok, notOk, equal, contains } = require('../../lib/harness');
const { compiled } = require('../../lib/harness');

const agent = compiled('ai/agentMode');
const digest = compiled('ai/apiDigestCore');
const store = compiled('ai/editSessionStore');

// ---------------------------------------------------------------- the prompt and the gate

test('agent guidance demands the edit, not an example of it', () => {
    const text = agent.agentEditGuidance();
    contains(text, 'write_file', 'it names the tool that changes the file');
    contains(text, 'build_project', 'and the one that proves the change');
    contains(text, 'Do not paste the code', 'the answer is the file, not a listing of it');
    contains(text, 'read_file', 'a write must follow a read');
    contains(text, 'numbered plan', 'it plans before acting (B5)');
    contains(text, 'fetch_web_page', 'and reaches for documentation instead of guessing an API');
    contains(text, 'generated', 'it respects the Designer-owned files');
});

test('the repair prompt quotes the build and says which attempt it is', () => {
    const text = agent.repairPrompt('error[E0433]: could not find `ClockControl`', 2, 3);
    contains(text, 'E0433', 'the compiler\'s own words travel');
    contains(text, '2 of 3', 'the round is stated, so the model knows the budget');
    contains(text, 'write_file', 'and the fix is an edit');
    contains(text, '"check"', 'followed by a check build');
});

test('a pasted implementation is recognised, prose is not', () => {
    const fenced = '```rust\n' + 'let x = 1;\n'.repeat(40) + '```';
    ok(agent.looksLikePastedAnswer(fenced), 'a long fenced block is an answer, not an edit');
    notOk(agent.looksLikePastedAnswer('Changed src/net.rs: the task now publishes a Signal.'), 'a summary is fine');
    notOk(agent.looksLikePastedAnswer('```\nshort\n```'), 'a two-line fence is not an implementation');
});

test('invented values are caught, real code is not', () => {
    // The 2026-12-08 answer shipped these under a heading that claimed the values were fetched.
    ok(agent.hasPlaceholderData('let rainfall = "0.0"; // Example value'), 'an example value is marked');
    ok(agent.hasPlaceholderData('fn parse() {\n    todo!()\n}'), 'an unfinished body is marked');
    notOk(agent.hasPlaceholderData('let rainfall = fetch().await?;'), 'a real call is not');
});

test('a run passes only when the task was done, not described', () => {
    const task = agent.AGENT_EVAL_TASKS.find((entry) => entry.id === 'weather-feature');
    const good = agent.classifyAgentRun(task, {
        filesWritten: ['/p/src/weather.rs'],
        builds: 2,
        lastBuildOk: true,
        answer: 'Changed src/weather.rs and src/ui_handlers.rs; the panel shows the five values.'
    });
    ok(good.pass, 'an edit plus a passing build passes');

    const pasted = agent.classifyAgentRun(task, {
        filesWritten: [],
        builds: 0,
        lastBuildOk: false,
        answer: 'Here is an example:\n\n```rust\n' + 'x\n'.repeat(200) + '```'
    });
    notOk(pasted.pass, 'the 2026-12-08 answer fails');
    const failed = pasted.checks.filter((check) => !check.ok).map((check) => check.name).join();
    contains(failed, 'edited a file');
    contains(failed, 'built the project');
    contains(failed, 'pasted');
});

test('the five eval tasks go from narrow to the one that failed', () => {
    equal(agent.AGENT_EVAL_TASKS.length, 5);
    equal(agent.AGENT_EVAL_TASKS[0].id, 'narrow-edit');
    equal(agent.AGENT_EVAL_TASKS[4].id, 'weather-feature');
    ok(agent.AGENT_EVAL_TASKS.every((task) => task.expectEdit), 'every task is an edit, not a question');
});

// ---------------------------------------------------------------- the snapshot and the revert

function tempRoot() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'rusty-edit-'));
}

test('a turn can be put back: the file it changed is restored, the file it created is deleted', async () => {
    const root = tempRoot();
    const project = fs.mkdtempSync(path.join(root, 'project-'));
    const changed = path.join(project, 'main.rs');
    const created = path.join(project, 'weather.rs');
    fs.writeFileSync(changed, 'fn main() {}\n', 'utf8');

    const session = store.beginAgentEditSession(root, 'add weather');
    await session.before(changed);
    await session.before(created);
    fs.writeFileSync(changed, 'fn main() { broken() }\n', 'utf8');
    fs.writeFileSync(created, 'pub fn fetch() {}\n', 'utf8');
    const manifest = await session.finish();

    equal(manifest.files.length, 2, 'both paths are in the record');
    equal(store.lastSessionId(root), session.id, 'and the manifest is the one Revert acts on');

    const done = await store.revertSession(root, session.id);
    equal(fs.readFileSync(changed, 'utf8'), 'fn main() {}\n', 'the changed file is back to its bytes');
    ok(!fs.existsSync(created), 'the created file is gone');
    equal(done.plan.restore.length, 1, 'one restore');
    equal(done.plan.remove.length, 1, 'one delete');
});

test('a file edited after the agent is left alone, and said so', async () => {
    const root = tempRoot();
    const file = path.join(root, 'ui_handlers.rs');
    fs.writeFileSync(file, 'old\n', 'utf8');

    const session = store.beginAgentEditSession(root, 'touch a handler');
    await session.before(file);
    fs.writeFileSync(file, 'agent\n', 'utf8');
    await session.finish();
    // The developer edits on top afterwards.
    fs.writeFileSync(file, 'human\n', 'utf8');

    const done = await store.revertSession(root, session.id);
    equal(fs.readFileSync(file, 'utf8'), 'human\n', 'their work survives');
    equal(done.plan.conflicts.length, 1, 'and the conflict is reported');
    const sentence = store.describeRevertPlan(done.plan);
    contains(sentence, 'leave 1 file(s) alone', 'with a sentence that explains it');
});

test('the first write of a turn is what is saved, not the last', async () => {
    const root = tempRoot();
    const file = path.join(root, 'counter.rs');
    fs.writeFileSync(file, 'zero\n', 'utf8');
    const session = store.beginAgentEditSession(root, 'twice');
    await session.before(file);
    fs.writeFileSync(file, 'one\n', 'utf8');
    await session.before(file); // a second write in the same turn must not overwrite the snapshot
    fs.writeFileSync(file, 'two\n', 'utf8');
    await session.finish();
    await store.revertSession(root, session.id);
    equal(fs.readFileSync(file, 'utf8'), 'zero\n', 'the state just before editing started');
});

test('a read-only turn leaves no record, so Revert keeps pointing at the last real edit', async () => {
    const root = tempRoot();
    const file = path.join(root, 'read.rs');
    fs.writeFileSync(file, 'a\n', 'utf8');

    const real = store.beginAgentEditSession(root, 'real edit');
    await real.before(file);
    fs.writeFileSync(file, 'b\n', 'utf8');
    await real.finish();
    const id = store.lastSessionId(root);

    const readOnly = store.beginAgentEditSession(root, 'a question');
    await readOnly.finish();
    equal(store.lastSessionId(root), id, 'the empty session did not take the pointer');
});

test('revert decisions are the safety rule, not a guess', () => {
    const entry = { path: '/p/a.rs', existed: true, backup: 'before-0.bak', beforeSha: 'aaa', afterSha: 'bbb' };
    equal(store.decideRevert(entry, 'bbb'), 'restore', 'untouched since the agent: restore');
    equal(store.decideRevert(entry, 'ccc'), 'conflict', 'changed since: leave alone');
    equal(store.decideRevert({ ...entry, afterSha: undefined }, 'bbb'), 'unfinished', 'an open session is not revertable');
    equal(store.decideRevert({ ...entry, existed: false, backup: undefined }, 'bbb'), 'delete', 'a created file the agent left is deleted');
    equal(
        store.decideRevert({ path: '/p/a.rs', existed: true, beforeSha: 'aaa', afterSha: 'aaa' }, 'aaa'),
        'unchanged',
        'already at the pre-turn state'
    );
});

// ---------------------------------------------------------------- the API notes

const CARGO = [
    '[package]',
    'name = "x"',
    '',
    '[dependencies]',
    'esp-hal = { version = "~1.2.2", features = ["esp32", "unstable"] }',
    'embassy-net = { version = "0.9.1", features = ["dhcpv4", "dns", "udp"] }',
    'mipidsi = "0.10.0"',
    'rusty-gui-widgets = { path = "codegen/rusty-gui-widgets" }',
    'log = "0.4.27"',
    '',
    '[patch.crates-io]',
    'embedded-gui = { path = "codegen/embedded-gui" }'
].join('\n');

test('the dependency versions a project actually uses are read out of Cargo.toml', () => {
    const refs = digest.crateRefs(CARGO);
    const byName = Object.fromEntries(refs.map((ref) => [ref.name, ref.version]));
    equal(byName['esp-hal'], '1.2.2', 'cargo\'s ~ operator is stripped: docs.rs wants the version');
    equal(byName['embassy-net'], '0.9.1');
    equal(byName['mipidsi'], '0.10.0');
    equal(byName['rusty-gui-widgets'], undefined, 'a path dependency has no docs.rs page');
    notOk('embedded-gui' in byName, '[patch.crates-io] is not a dependency list');
});

test('the digest prefers the crates whose API is the problem', () => {
    const refs = digest.crateRefs(CARGO);
    const chosen = digest.chooseDigestCrates(refs, 3).map((ref) => ref.name);
    equal(chosen.join(','), 'esp-hal,embassy-net,mipidsi', 'the three the failure was about, not `log`');
    equal(digest.docsUrl({ name: 'esp-hal', version: '1.2.2' }), 'https://docs.rs/esp-hal/1.2.2/esp-hal/');
    equal(digest.docsUrl({ name: 'esp-hal' }), 'https://docs.rs/esp-hal/latest/esp-hal/');
});

test('the notes are invalidated when the dependency list changes', () => {
    const refs = digest.crateRefs(CARGO);
    equal(digest.isDigestStale(undefined, refs), true, 'no notes: stale');
    const fresh = `${digest.digestHeader(refs)}\n\n## https://docs.rs/esp-hal/1.2.2/esp-hal/\nSpi::new(...)`;
    equal(digest.isDigestStale(fresh, refs), false, 'the same versions: fresh');
    const bumped = digest.crateRefs(CARGO.replace('~1.2.2', '~1.3.0'));
    equal(digest.isDigestStale(fresh, bumped), true, 'a bumped crate makes them stale');
    contains(digest.digestPrompt(fresh), 'Trust these signatures over your memory', 'and the prompt says why');
});

test('the digest fits a small window', () => {
    const pages = [1, 2, 3, 4].map((index) => ({ url: `https://docs.rs/x/${index}/x/`, text: 'a'.repeat(2000) }));
    const text = digest.assembleDigest(pages);
    ok(text.length <= digest.DIGEST_MAX, `bounded (${text.length} <= ${digest.DIGEST_MAX})`);
    ok(text.includes('https://docs.rs/x/1/x/'), 'the first page is there');
    ok(text.endsWith('…\n') || text.length < 400, 'a trimmed page says it was trimmed');
    contains(digest.trimPage('x'.repeat(5000), 900), '…', 'and trimming marks the cut');
});

// ---------------------------------------------------------------- the generic agent rules

const rules = compiled('ai/agentRules');

test('there are fourteen generic rules, each with a stable id and a short instruction', () => {
    equal(rules.AGENT_RULES.length, 14, 'the set that was agreed');
    const ids = rules.AGENT_RULES.map((rule) => rule.id);
    equal(new Set(ids).size, 14, 'ids are unique — an enforcement site quotes one by id');
    for (const rule of rules.AGENT_RULES) {
        ok(rule.text.length <= 170, `${rule.id} is short enough to be read (${rule.text.length})`);
        ok(/^[A-Z]/.test(rule.text), `${rule.id} is an imperative`);
    }
});

test('the rule block fits its token budget, so it cannot grow into a wall of text', () => {
    const block = rules.agentRulesBlock();
    const tokens = rules.agentRulesTokens(block);
    ok(tokens <= rules.AGENT_RULES_MAX_TOKENS, `${tokens} <= ${rules.AGENT_RULES_MAX_TOKENS} estimated tokens`);
    contains(block, '1. ', 'the rules are numbered, which is what a model follows');
    contains(block, '14. ', 'all fourteen are there');
});

test('the block says a house rule wins, because the project facts arrive after it', () => {
    contains(rules.agentRulesBlock(), 'A house rule below outranks one of these',
        'the precedence is stated, not implied by order');
});

test('a rule can be found by id, for the check that refuses a write', () => {
    equal(rules.agentRule('read-before-write').text.includes('never write a file you have not read'), true);
    equal(rules.agentRule('no-fake-data').text.includes('Never invent data'), true);
    equal(rules.agentRule('nope'), undefined, 'an unknown id is undefined, not a guess');
});

test('the rules carry the four failures of 2026-12-08 by name', () => {
    const all = rules.agentRulesBlock();
    contains(all, 'generated', 'the replaced main.rs');
    contains(all, 'authority', 'the esp-hal version it was given and ignored');
    contains(all, 'Never invent data', 'the fake "0.0"/"NNE" readings');
    contains(all, 'last build passed', 'the turn that never compiled');
});

// ---------------------------------------------------------------- the write guards (2026-12-08 loss)

const guards = compiled('ai/writeGuards');

test('a placeholder over a real file is refused, and the message says what to do', () => {
    // The actual bytes: the model wrote this over a 24 087-byte generated src/ui.rs.
    const refusal = guards.inspectWrite({
        path: 'src/ui.rs',
        before: 'x'.repeat(24087),
        after: '<MODIFIED_UI_RS_CONTENT>',
        append: false
    });
    ok(refusal, 'the write is refused');
    equal(refusal.rule, 'no-fake-data', 'and it quotes the rule the model was given');
    contains(refusal.message, 'append: true', 'with the way forward');
    equal(guards.inspectWrite({ path: 'a.rs', before: 'x'.repeat(10), after: '<NEW_CONTENT>', append: false }), undefined,
        'a small file replaced by a placeholder is still the model\'s call');
});

test('a fragment cannot replace a substantial file', () => {
    const refusal = guards.inspectWrite({
        path: 'src/main.rs',
        before: 'line\n'.repeat(400),
        after: 'fn main() {}\n',
        append: false
    });
    equal(refusal && refusal.rule, 'no-fragments', '1 317 lines do not become 12');
    equal(guards.inspectWrite({ path: 'src/main.rs', before: 'line\n'.repeat(400), after: 'fn main() {}\n', append: true }),
        undefined, 'appending is how a short answer adds to a long file');
    equal(guards.inspectWrite({ path: 'src/small.rs', before: 'a\n'.repeat(20), after: 'b\n', append: false }), undefined,
        'a small file may be rewritten outright');
});

test('a file that says it is generated is somebody else\'s source of truth', () => {
    const header = '// Generated by Grumpy\'s Rusty Platform for VS Code.\n// Template: designer\n\npub struct Designer;\n';
    const refusal = guards.inspectWrite({ path: 'src/ui.rs', before: header, after: header + '// tweak\n', append: false });
    equal(refusal && refusal.rule, 'generated-files', 'the agent is sent to the hand-written file instead');
    contains(refusal.message, 'hand-written', 'and told which file that is');
    equal(
        guards.inspectWrite({ path: 'src/ui.rs', before: header, after: header, append: false }),
        undefined,
        'an unchanged write is not a refusal'
    );
    const handWritten = '// a person wrote this\nfn go() {}\n';
    equal(guards.inspectWrite({ path: 'src/ui_handlers.rs', before: handWritten, after: handWritten + '\n', append: false }),
        undefined, 'a hand-written file is fair game');
});

test('"revert" typed into the chat is the extension\'s, not the model\'s', () => {
    ok(agent.isRevertRequest('revert'), 'the message that failed on 2026-12-08');
    ok(agent.isRevertRequest('Undo it.'), 'and its variations');
    ok(agent.isRevertRequest('please revert that'), 'politely');
    notOk(agent.isRevertRequest('revert the colour to blue'), 'a code request is not the undo');
    notOk(agent.isRevertRequest('how do I revert a commit?'), 'nor a question about it');
    notOk(agent.isRevertRequest('undo the last two turns and rebuild'), 'nor a compound instruction');
});

// ---------------------------------------------------------------- fitting the window (2026-12-09)

const budget = compiled('ai/promptBudget');

test('the window is the server\'s, and a mismatch is said out loud', () => {
    // The real numbers: the panel said 60 000, the unit had -c 16384, the request was 19 471 tokens.
    const clash = budget.effectiveContextSize(60000, 16384);
    equal(clash.size, 16384, 'the smaller window wins — sending more is a refused request');
    equal(clash.source, 'server', 'and the server is the authority when it is the smaller');
    contains(clash.mismatch, '16,384', 'the message names what the server has');
    contains(clash.mismatch, '60,000', 'and what the setting asked for');
    contains(clash.mismatch, '--ctx-size 60000', 'and the way to fix it');

    equal(budget.effectiveContextSize(60000, undefined).size, 60000, 'no /props answer: trust the setting');
    equal(budget.effectiveContextSize(8192, 32768).size, 8192, 'a bigger server does not raise the setting');
    equal(budget.effectiveContextSize(8192, 8192).mismatch, undefined, 'agreement is silent');
    // `-c 60000` is served as 60160 (llama.cpp rounds up to a slot), which is the same window, not a clash.
    equal(budget.effectiveContextSize(60000, 60160).mismatch, undefined, 'rounding is not a mismatch');
    equal(budget.effectiveContextSize(60000, 60160).size, 60160, 'and the server\'s own number is used');
    equal(budget.effectiveContextSize(0, undefined, 8192).size, 8192, 'nothing known: the default');
});

test('the prompt budget leaves the answer its share and a floor', () => {
    equal(budget.promptBudget(16384, 8192), 16384 - 8192 - 64);
    equal(budget.promptBudget(16384, -1), 16384 - 64, 'Unlimited reserves nothing for a cap');
    ok(budget.promptBudget(1000, 900) >= budget.MIN_ROOM, 'a tiny window still leaves the floor');
});

test('a transcript longer than the window keeps the system message, the first ask and the newest turns', () => {
    const system = { role: 'system', content: 'rules '.repeat(100) };
    const first = { role: 'user', content: 'add the weather panel' };
    const middle = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'x'.repeat(400) }));
    const newest = { role: 'user', content: 'now fix the build' };
    const plan = budget.planTranscript([system, first, ...middle, newest], 900);

    ok(plan.trimmed, 'it was trimmed');
    ok(plan.kept.includes(system), 'the system message survives — it carries the rules and the API notes');
    ok(plan.kept.includes(first), 'the request that started the conversation survives');
    ok(plan.kept.includes(newest), 'and the newest message survives');
    ok(plan.dropped > 0, 'something was left out');
    contains(plan.note, 'were not sent', 'and the transcript says so');
    ok(plan.kept.length < 23, `not everything was sent (${plan.kept.length} of 23)`);
    const order = plan.kept.map((m) => m.content.slice(0, 8));
    equal(order[1], first.content.slice(0, 8), 'the kept messages are still in their original order');
});

test('a transcript that fits is sent untouched', () => {
    const messages = [
        { role: 'system', content: 'rules' },
        { role: 'user', content: 'hello' },
        { role: 'assistant', content: 'hi' }
    ];
    const plan = budget.planTranscript(messages, 8192);
    equal(plan.trimmed, false);
    equal(plan.kept.length, 3);
    equal(plan.note, '');
});

test('/props n_ctx is read, so the real window is known', () => {
    const models = compiled('ai/localModels');
    const parsed = models.parseLlamaProps({
        model_path: '/m/qwen3.gguf',
        build_info: 'b10365',
        total_slots: 1,
        default_generation_settings: { n_ctx: 16384 }
    });
    equal(parsed.contextSize, 16384, 'the window the server was started with');
    equal(models.parseLlamaProps({}).contextSize, undefined, 'a server that did not say stays unknown');
    equal(models.parseLlamaProps({ default_generation_settings: { n_ctx: 'x' } }).contextSize, undefined, 'junk is unknown');
});

// ---------------------------------------------------------------- Auto context and Abort (2026-12-09)

test('Auto picks a window from free memory, capped by what the machine may be offered', () => {
    // This machine: 28 GB total, ~18 GB available, ceiling 65 536.
    equal(budget.resolveContextSize(0, 18, 65536), 65536, 'Auto on a roomy machine reaches the ceiling');
    ok(budget.autoContextFor(4, 65536) < 65536, 'a tight machine gets less than the ceiling');
    ok(budget.autoContextFor(4, 65536) >= 4096, 'but never less than a usable window');
    equal(budget.autoContextFor(4, 4096), 4096, 'the ceiling wins when it is the smaller number');
    equal(budget.resolveContextSize(60000, 18, 65536), 60000, 'an explicit value is used as asked');
    equal(budget.resolveContextSize(999999, 18, 65536), 65536, 'and clamped to the ceiling');
    equal(budget.AUTO_CONTEXT, 0, 'Auto is the value 0, which no real size can be');
});

test('Auto is monotonic: more free memory never picks a smaller window', () => {
    let previous = 0;
    for (const gb of [1, 2, 4, 8, 16, 32, 64]) {
        const size = budget.autoContextFor(gb, 262144);
        ok(size >= previous, `${gb} GB => ${size} (was ${previous})`);
        previous = size;
    }
});

test('a zero context survives normalisation, so Auto is not silently clamped to 512', () => {
    const assistant = compiled('ai/assistant');
    equal(assistant.normalizeAssistantConfig({ contextSize: 0 }).contextSize, 0, 'Auto reaches the caller intact');
    equal(assistant.normalizeAssistantConfig({ contextSize: 60000 }).contextSize, 60000);
    equal(assistant.normalizeAssistantConfig({ contextSize: 999999 }).contextSize, 262144, 'still capped');
});

// ---------------------------------------------------------------- the context gauge (2026-12-09)

test('the gauge reports a percentage and how alarming it is', () => {
    equal(budget.contextUse(1000, 10000).percent, 10, 'a tenth');
    equal(budget.contextUse(1000, 10000).level, 'low');
    equal(budget.contextUse(7500, 10000).level, 'high', '70 % is worth watching');
    equal(budget.contextUse(9500, 10000).level, 'full', '90 % is where trimming starts');
    contains(budget.contextUse(19471, 60160).detail, '19,471', 'the tooltip gives the numbers, not just a %');
    contains(budget.contextUse(19471, 60160).detail, '60,160', 'including the window');
    equal(budget.contextUse(99999, 10000).percent, 100, 'a server-side overflow never reads over 100');
    equal(budget.contextUse(0, 0).percent, 0, 'a zero window is not a division by zero');
});
