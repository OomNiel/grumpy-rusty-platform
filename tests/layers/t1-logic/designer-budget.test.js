'use strict';

/**
 * The Designer's memory budget guard.
 *
 * The estimate is coarse by design -- it counts the Designer's own footprint and nothing else -- but
 * it is the only thing standing between a growing design and a boot that panics with "stack pointer
 * out of range", so its shape is worth pinning: the fixed and per-node costs must match the crate's
 * DWARF-measured sizes, native widgets must not count, the canvas scratch must follow the rotation,
 * and the warning must fire exactly when the estimate eats into the board's stack source.
 */

const { test, ok, notOk, equal, contains } = require('../../lib/harness');
const { compiled } = require('../../lib/harness');
const {
    GUI_BYTES_PER_NODE,
    GUI_FIXED_BYTES,
    SAFETY_MARGIN_BYTES,
    designerBytes,
    boardStackBytes,
    budgetProblems,
} = compiled('designer/budget');
const { starterDocument } = compiled('designer/generate');
const { boardById } = compiled('boards/catalog');

const CYD = { boardId: 'sunton-3248s035r', panelWidth: 320, panelHeight: 480 };

function documentWith(widgetCount, overrides = {}) {
    const document = starterDocument({ ...CYD, rotation: 0, ...overrides });
    // The starter design has two widgets; pad it out with plain labels to reach the requested count.
    while (document.widgets.length < widgetCount) {
        const index = document.widgets.length;
        document.widgets.push({
            id: `pad_${index}`,
            tag: 'label',
            x: 0,
            y: 0,
            width: 40,
            height: 12,
            props: {},
            events: [],
        });
    }
    return document;
}

// ---------------------------------------------------------------- the estimate

test('the per-node and fixed costs match the crate\'s measured sizes', () => {
    // 528 B WidgetNode + 42 B of small per-node fields; the 516 B of per-class and per-history
    // vectors moved into the fixed cost when the vendored crate capped them at STYLE_SLOTS = 8.
    equal(GUI_BYTES_PER_NODE, 570, 'per-node cost after the STYLE_SLOTS cap');
    // 2,902 B measured at N = 29 before the cap, plus 8 slots × 516 B of capped vectors.
    equal(GUI_FIXED_BYTES, 7030, 'fixed cost including the capped slots');
    equal(SAFETY_MARGIN_BYTES, 8 * 1024, 'the verification recipe keeps 8 KB between frame and stack end');
});

test('the estimate grows by the per-node cost plus the small extras for every widget', () => {
    const base = designerBytes(documentWith(2));
    const grown = designerBytes(documentWith(12));
    equal(grown - base, 10 * (GUI_BYTES_PER_NODE + 4), 'ten more widgets cost ten nodes plus 4 B each');
});

test('the starter design is far inside any board\'s budget', () => {
    const bytes = designerBytes(starterDocument({ ...CYD, rotation: 0 }));
    ok(bytes < 16 * 1024, `the starter design estimates at ${bytes} B, well under 16 KB`);
});

test('the canvas scratch follows the rotation, so a wide canvas costs more', () => {
    // 320 × 480 at rotation 0 designs in 320 columns; at rotation 1 the axes swap and the canvas
    // is 480 wide, which doubles the per-row scratch the damage buffer is sized from.
    const upright = designerBytes(documentWith(2, { rotation: 0 }));
    const turned = designerBytes(documentWith(2, { rotation: 1 }));
    ok(turned > upright, `a 480-wide canvas (${turned} B) costs more than a 320-wide one (${upright} B)`);
});

// ---------------------------------------------------------------- the board budgets

test('only the ESP chips have a published stack source', () => {
    equal(boardStackBytes(boardById('esp32-devkitc')), 196_608, 'ESP32 classic RWDATA');
    equal(boardStackBytes(boardById('lilygo-tqt')), 342_784, 'ESP32-S3 RWDATA');
    equal(boardStackBytes(boardById('pico')), undefined, 'RP boards have no published figure here');
    equal(boardStackBytes(undefined), undefined, 'no board, no budget');
});

// ---------------------------------------------------------------- the warning

test('a small design on an ESP board is never warned about', () => {
    equal(budgetProblems(starterDocument({ ...CYD, rotation: 0 }), boardById('esp32-devkitc')).length, 0,
        'the starter design fits');
});

test('a board without a published budget is never warned about', () => {
    const huge = documentWith(400);
    equal(budgetProblems(huge, boardById('pico')).length, 0, 'no figure, no warning');
    equal(budgetProblems(huge, undefined).length, 0, 'no board, no warning');
});

test('a design that eats into the stack source is warned about, and says why', () => {
    // 196,608 B of RWDATA minus the 8 KB margin leaves ~188 KB; the estimate must pass it.
    const huge = documentWith(400);
    ok(designerBytes(huge) + SAFETY_MARGIN_BYTES > 196_608, 'the test design really exceeds the budget');
    const problems = budgetProblems(huge, boardById('esp32-devkitc'));
    equal(problems.length, 1, 'exactly one warning');
    contains(problems[0], 'estimated memory', 'the warning names the estimate');
    contains(problems[0], 'RWDATA', 'the warning names the stack source');
    contains(problems[0], 'ESP32', 'the warning names the board');
});

test('the warning fires at the budget boundary, not before it', () => {
    const board = boardById('esp32-devkitc');
    // Solve for the widget count where the estimate plus margin first exceeds the budget, and check
    // both sides of it: one widget below the boundary is silent, one above is not.
    const budget = 196_608 - SAFETY_MARGIN_BYTES;
    const perWidget = GUI_BYTES_PER_NODE + 4;
    const base = designerBytes(documentWith(2));
    const boundary = Math.ceil((budget - base) / perWidget) + 2;
    equal(budgetProblems(documentWith(boundary - 1), board).length, 0, 'just under the boundary: silent');
    equal(budgetProblems(documentWith(boundary), board).length, 1, 'at the boundary: warned');
});