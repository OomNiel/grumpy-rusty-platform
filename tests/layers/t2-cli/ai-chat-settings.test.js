'use strict';

/**
 * The AI chat's settings form, run for real: the emitted webview script against a stub DOM.
 *
 * Asked 2026-12-08: *"GPU Offload (list all available options) · Context window (limit to a reasonable maximum
 * for the user's machine) · Longest answer (add an unlimited option) · replace 'A server I run (OpenAI-
 * compatible)' with 'llama.cpp' · replace 'Backend' with 'Select Inference engine' · only the settings
 * relevant for the chosen inference engine are visible."*
 *
 * None of that is provable by reading the source: it is what the form *does* when a state arrives and when a
 * field changes. So the script is loaded the way the webview loads it and driven with messages, and the
 * assertions are on the DOM and on what it posts back — the contract with the extension, which is what
 * actually writes the settings.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { test, ok, equal, contains } = require('../../lib/harness');
const { repoRoot } = require('../../lib/harness');
const dom = require('../../lib/dom');

const AI_CHAT = path.join(repoRoot(), 'out', 'ui', 'aiChatView.js');

/** The ids the settings form's script looks up, as the extension's HTML provides them. */
const IDS = [
    'status', 'log', 'progress', 'prompt', 'consoleOnly', 'ask', 'abort', 'implement', 'repair',
    'settingsBlock', 'settingsMessage', 'backend', 'endpoint', 'model', 'showDiff', 'stopAtStartup',
    'contextSize', 'contextNote', 'contextAuto', 'contextGauge', 'contextBar', 'contextFill', 'contextPct', 'maxTokens', 'maxTokensUnlimited', 'gpuOffload', 'engineOffNote',
    'engineRemote', 'engineModel', 'save', 'choose', 'unload', 'statusBtn', 'openEditorTab',
    'assistOn', 'assistOnLabel', 'toolsOn', 'internetOn', 'agentOn', 'revertAgent', 'chats', 'newChat', 'deleteChat',
    'fullAssist', 'rustAssist'
];

/** The inline script, taken out of the module that builds the webview's HTML. */
function panelScript() {
    const source = fs.readFileSync(AI_CHAT, 'utf8');
    const start = source.indexOf('<script nonce=');
    const end = source.indexOf('</script>', start);
    if (start < 0 || end < 0) throw new Error('the AI chat panel no longer builds an inline script');
    return source.slice(source.indexOf('>', start) + 1, end);
}

/** Boots the form with the stub DOM and returns its elements and the messages it posted. */
function boot() {
    const handle = dom.install();
    const elements = {};
    for (const id of IDS) elements[id] = handle.document.mount(id);
    // The stub has no HTML to read a type from, and the form's `setting()` helper branches on it: a checkbox
    // is set through `.checked`, a text box through `.value`.
    for (const id of ['showDiff', 'stopAtStartup', 'maxTokensUnlimited', 'contextAuto', 'assistOn', 'toolsOn', 'internetOn', 'agentOn']) {
        elements[id].type = 'checkbox';
    }
    elements.engineRemote.dataset.engine = 'external';
    elements.engineModel.dataset.engine = 'external bundled';

    // The script subscribes a MutationObserver to the transcript and scrolls on the next frame; neither is
    // part of what this test drives, so both are stubs that do nothing.
    global.MutationObserver = class {
        observe() { }
        disconnect() { }
    };
    global.requestAnimationFrame = () => 0;

    // Wrapped in a function so each boot is its own scope: the script declares `const vscode`, and a second
    // run in the same context would be a redeclaration rather than a fresh panel.
    vm.runInThisContext('(function () {\n' + panelScript() + '\n})();', { filename: 'aiChatView-webview.js' });
    return { ...handle, elements };
}

function state(overrides) {
    return {
        backend: 'external', endpoint: 'http://127.0.0.1:8080/v1', model: 'qwen2.5-coder',
        showDiff: true, aiTools: true, aiInternet: false, assistantOn: true, stopAtStartup: true,
        contextSize: 5120, maxTokens: 8192, loadGpu: 'auto', gpuLayers: 0,
        contextCeiling: 65536, totalRamGb: 28, hint: '', pinned: '', enabled: true,
        hostAllowed: true, hostWarning: '',
        ...overrides
    };
}

test('the engine selector is labelled as one, and offers llama.cpp by name', () => {
    // The label and the option text are what the user asked to change; a screenshot cannot be taken here, so
    // the emitted HTML is read where the wording lives.
    const { window, elements } = boot();
    const html = fs.readFileSync(AI_CHAT, 'utf8');
    ok(!html.includes('A server I run (OpenAI-compatible)'), 'the old wording is gone');
    ok(html.includes('<option value="external">llama.cpp</option>'), 'the option now says llama.cpp');
    ok(html.includes('<label for="backend">Select Inference engine</label>'), 'and the label says what it selects');
    ok(!html.includes('>Backend<'), 'the old label is gone');

    window.emit('message', { data: { type: 'state', state: state({}) } });
    equal(elements.backend.value, 'external', 'the selector still shows and drives the backend setting');
});

test('only the engine\'s own settings are visible, and the GPU row follows it', () => {
    const { window, elements } = boot();

    window.emit('message', { data: { type: 'state', state: state({}) } });
    equal(elements.engineRemote.hidden, false, 'llama.cpp keeps the endpoint and the model id');
    equal(elements.engineModel.hidden, false, 'and the model settings');
    equal(elements.engineOffNote.hidden, true, 'with no "nothing is configured" note');
    equal(elements.gpuOffload.children.map((option) => option.value).join(','), 'auto,off,max',
        'llama.cpp offers auto, off and all layers');

    window.emit('message', { data: { type: 'state', state: state({ backend: 'bundled', gpuLayers: 999 }) } });
    equal(elements.engineRemote.hidden, true, 'the runtime fills the address in itself, so it is not offered');
    equal(elements.engineModel.hidden, false, 'its own model settings are');
    equal(elements.gpuOffload.children.map((option) => option.value).join(','), 'off,max',
        'and the runtime takes a layer count, so auto is not offered there');
    equal(elements.gpuOffload.value, 'max', 'the stored layer count is shown as Maximum');

    window.emit('message', { data: { type: 'state', state: state({ backend: 'off' }) } });
    equal(elements.engineModel.hidden, true, 'off hides the model settings entirely');
    equal(elements.engineOffNote.hidden, false, 'and says so instead of leaving an empty block');
});

test('Save writes the setting the chosen engine owns, and not the other one', () => {
    const { window, elements, messages } = boot();
    window.emit('message', { data: { type: 'state', state: state({}) } });

    // Selecting the engine takes effect at once, before Save: that is what "only relevant settings" means.
    elements.backend.value = 'bundled';
    elements.backend.emit('change');
    equal(elements.engineRemote.hidden, true, 'the address disappears with the engine');

    elements.gpuOffload.value = 'max';
    elements.save.emit('click');
    const posted = messages[messages.length - 1];
    equal(posted.type, 'save', 'Save posts the form');
    equal(posted.settings.backend, 'bundled', 'the engine is written');
    equal(posted.settings.gpuLayers, 999, 'and the runtime\'s own layer count, not llama.cpp\'s ratio');
    notOkKey(posted.settings, 'loadGpu', 'the other engine\'s setting is left alone');
});

test('GPU offload is a list of every option the engines understand', () => {
    const { window, elements } = boot();
    window.emit('message', { data: { type: 'state', state: state({}) } });
    const values = elements.gpuOffload.children.map((option) => option.value);
    equal(values.join(','), 'auto,off,max', 'auto, off and maximum — the values the settings accept');
    const labels = elements.gpuOffload.children.map((option) => option.textContent);
    contains(labels[0], 'Auto', 'and each one is explained rather than named');
    contains(labels[2], 'Maximum', 'including the maximum');
});

test('the context window cannot be set beyond what this machine can hold', () => {
    const { window, elements, messages } = boot();
    window.emit('message', { data: { type: 'state', state: state({ contextCeiling: 65536, totalRamGb: 28 }) } });

    equal(elements.contextSize.max, '65536', 'the box itself refuses more');
    contains(elements.contextNote.textContent, '65,536', 'and the ceiling is stated under it');

    elements.contextSize.value = '999999';
    elements.save.emit('click');
    const posted = messages[messages.length - 1];
    equal(posted.settings.contextSize, 65536, 'a typed number above the ceiling is clamped');
    equal(elements.settingsMessage.hidden, false, 'and the clamp is said out loud, not applied silently');
    contains(elements.settingsMessage.textContent, '65,536', 'naming the limit');
});

test('Longest answer can be Unlimited, which is stored as -1 and leaves the number box alone', () => {
    const { window, elements, messages } = boot();
    window.emit('message', { data: { type: 'state', state: state({}) } });
    equal(elements.maxTokensUnlimited.checked, false, 'a numbered budget is the ordinary state');
    equal(elements.maxTokens.disabled, false, 'with the box usable');

    elements.maxTokensUnlimited.checked = true;
    elements.maxTokensUnlimited.emit('change', { target: elements.maxTokensUnlimited });
    equal(elements.maxTokens.disabled, true, 'Unlimited takes the number box out of the form');

    elements.save.emit('click');
    const posted = messages[messages.length - 1];
    equal(posted.settings.maxTokens, -1, 'and it is saved as the -1 the request path understands');

    window.emit('message', { data: { type: 'state', state: state({ maxTokens: -1 }) } });
    equal(elements.maxTokensUnlimited.checked, true, 'the setting round-trips back into the ticked box');
    equal(elements.maxTokens.value, '', 'the box does not show -1 as a budget');
});

/** `notOk('key' in object)` with a name, for the harness's plain signature. */
function notOkKey(settings, key, what) {
    ok(!(key in settings), `${what} (found ${key}: ${String(settings[key])})`);
}

test('Agent on is a switch beside Internet on, and Revert appears only when there is an undo', () => {
    // Asked 2026-12-08: a tick-box next to "Internet on" that lets the agent edit and build, plus a way back.
    const { window, elements, messages } = boot();
    window.emit('message', { data: { type: 'state', state: state({ agentEdits: true, canRevert: true }) } });
    equal(elements.agentOn.checked, true, 'the switch shows the setting');
    equal(elements.revertAgent.hidden, false, 'and Revert is offered when the last turn left files to put back');

    elements.agentOn.checked = false;
    elements.agentOn.emit('change', { target: elements.agentOn });
    const saved = messages[messages.length - 1];
    equal(saved.type, 'save', 'flipping it saves, like the other switches');
    equal(saved.settings.agentEdits, false, 'and the key is the setting the manifest declares');

    elements.revertAgent.emit('click');
    const command = messages[messages.length - 1];
    equal(command.type, 'command', 'Revert is handled by the extension, which owns the snapshot');
    equal(command.command, 'rustyPlatform.assistant.revertAgentEdit');

    window.emit('message', { data: { type: 'state', state: state({ agentEdits: true, canRevert: false }) } });
    equal(elements.revertAgent.hidden, true, 'with nothing to revert the button is hidden again');
});

test('Context window has an Auto tick box, which saves as 0 and hides the number', () => {
    const { window, elements, messages } = boot();
    // A numbered window first: Save only sends what changed, so the switch has to change something.
    window.emit('message', { data: { type: 'state', state: state({ contextSize: 60000, autoContext: 65536,
        autoContextText: 'Auto: 65,536 tokens — half of this machine\'s 18 GB available.' }) } });
    equal(elements.contextAuto.checked, false, 'a number is the ordinary state');

    elements.contextAuto.checked = true;
    elements.contextAuto.emit('change', { target: elements.contextAuto });
    equal(elements.contextSize.disabled, true, 'ticking Auto takes the number box out of the form');
    elements.save.emit('click');
    equal(messages[messages.length - 1].settings.contextSize, 0, 'Auto is saved as the value 0');

    window.emit('message', { data: { type: 'state', state: state({ contextSize: 0, autoContext: 65536,
        autoContextText: 'Auto: 65,536 tokens — half of this machine\'s 18 GB available.' }) } });
    equal(elements.contextAuto.checked, true, 'the state reads back as Auto');
    contains(elements.contextNote.textContent, '65,536', 'and the note says what Auto picked');

    // Turning it off restores a number, and saving writes that number.
    elements.contextAuto.checked = false;
    elements.contextAuto.emit('change', { target: elements.contextAuto });
    equal(elements.contextSize.disabled, false, 'the box is editable again');
    elements.contextSize.value = '32768';
    elements.save.emit('click');
    equal(messages[messages.length - 1].settings.contextSize, 32768, 'and the number is what is written');
});

test('the context gauge sits beside Console only and follows the state it is given', () => {
    const source = fs.readFileSync(AI_CHAT, 'utf8');
    ok(/id="consoleOnly"[\s\S]{0,400}?id="contextGauge"/.test(source), 'the gauge is in the Console-only row');
    const { window, elements } = boot();

    window.emit('message', { data: { type: 'state', state: state({ contextUse: { percent: 42, level: 'low', detail: '4,200 of 10,000 tokens (42%)' } }) } });
    equal(elements.contextGauge.hidden, false, 'a reading makes it visible');
    equal(elements.contextPct.textContent, '42%', 'and it shows the percentage');
    equal(elements.contextFill.style.width, '42%', 'the bar matches');

    window.emit('message', { data: { type: 'state', state: state({ contextUse: { percent: 95, level: 'full', detail: '9,500 of 10,000 tokens (95%)' } }) } });
    ok(elements.contextGauge.classList.contains('full'), 'a nearly full window is marked as such');
    contains(elements.contextGauge.title, 'trimming', 'and says what happens next');

    window.emit('message', { data: { type: 'context', use: { percent: 70, level: 'high', detail: 'x' } } });
    ok(elements.contextGauge.classList.contains('high'), 'a live reading moves it without a full state push');

    window.emit('message', { data: { type: 'state', state: state({ contextUse: undefined }) } });
    equal(elements.contextGauge.hidden, true, 'no reading yet: the gauge is not a permanent 0%');
});
