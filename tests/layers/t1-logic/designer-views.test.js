'use strict';

/**
 * Views: more than one screenful of widgets in one design.
 *
 * A view is a *layer* of the one screen rather than a second screen. Two things follow from that, and both are
 * what these tests are about: the markup does not change at all (every widget is emitted, so the crate's parser
 * and the goldens stay as they were), and the generated `ui.rs` is where a view exists -- it hides the widgets
 * of the views that are not on show, using the runtime's own hidden flag.
 *
 * The other half is the document: a design that names a view nothing has, or two views that become the same
 * Rust variant, is a build error waiting to happen, so the validator refuses both.
 */

const { test, ok, notOk, equal, contains, notContains, compiled } = require('../../lib/harness');
const { loadDocument, renderDesign } = compiled('designer/store');
const { navigateTriggerFor, widgetRaises } = compiled('designer/catalog');
const {
    createDocument,
    defaultChildren,
    defaultProps,
    designViews,
    startViewId,
    unknownProps,
    validateDocument,
    viewEnumName,
    widgetViewId,
    widgetsInView,
    DESIGNER_FILE_VERSION,
} = compiled('designer/model');
const { emitKdl } = compiled('designer/kdl');
const { emitUiRs } = compiled('designer/generate');
const { requiredHandlers } = compiled('designer/generate');
const {
    addView,
    addWidget,
    assignView,
    duplicateView,
    initialState,
    freeViewId,
    removeView,
    renameView,
    renameViewWithLabel,
    setStartView,
    setViewLabel,
    toggleEvent,
    undo,
    viewsOf,
    widgetAt,
} = compiled('designer/state');
const { hitTest } = compiled('designer/hit');

function document(widgets = []) {
    const doc = createDocument({
        boardId: 'sunton-3248s035r',
        panelWidth: 320,
        panelHeight: 480,
        rotation: 0,
        screenId: 'Panel',
    });
    doc.widgets = widgets;
    return doc;
}

function widget(id, tag, box, props = {}) {
    return {
        id,
        tag,
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        props: { ...defaultProps(tag), ...props },
        events: [],
        children: defaultChildren(tag),
    };
}

/** A design with two views: `main` holding a label, `settings` holding a button. */
function twoViewDocument() {
    const doc = document([
        widget('title', 'label', { x: 0, y: 0, width: 120, height: 20 }),
        widget('open', 'button', { x: 0, y: 40, width: 120, height: 32 }),
    ]);
    doc.views = [
        { id: 'main', label: 'Main' },
        { id: 'settings', label: 'Settings' },
    ];
    doc.widgets[1].view = 'settings';
    return doc;
}

test('a design with no views is the single view it always was', () => {
    const doc = document([widget('title', 'label', { x: 0, y: 0, width: 40, height: 20 })]);
    equal(designViews(doc).map((view) => view.id), ['main'], 'the implicit first view is called main');
    equal(startViewId(doc), 'main', 'and it is the one the board starts on');
    equal(widgetViewId(doc, doc.widgets[0]), 'main', 'a widget that names no view belongs to it');
});

test('a widget naming a view the design does not have is refused', () => {
    const doc = document([widget('title', 'label', { x: 0, y: 0, width: 40, height: 20 })]);
    doc.widgets[0].view = 'settings';
    const problems = validateDocument(doc);
    ok(
        problems.some((problem) => problem.includes('belongs to view "settings"')),
        `expected a problem about the missing view, got ${JSON.stringify(problems)}`,
    );
});

test('two views that become the same Rust variant are refused', () => {
    // `view_1` and `View1` both become `View1`, and the generated enum would not compile. The validator says so
    // while the tab is still on screen, which is the whole point of owning the naming rule on both sides.
    const doc = document();
    doc.views = [
        { id: 'main', label: 'Main' },
        { id: 'view_1', label: 'One' },
        { id: 'view1', label: 'Also one' },
    ];
    const problems = validateDocument(doc);
    ok(
        problems.some((problem) => problem.includes('becomes View1 in the generated code')),
        `expected a variant clash, got ${JSON.stringify(problems)}`,
    );
    equal(viewEnumName('scr_settings'), 'ScrSettings', 'the variant is the id in CamelCase');
});

test('a stored version 2 design still loads, and stays a one-view design', () => {
    // The shape is additive: `views` and `widget.view` were simply absent, and the code already treats an
    // absent view as the first one -- so nothing has to be rewritten on load.
    const stored = JSON.stringify({
        version: 2,
        boardId: 'sunton-3248s035r',
        panelWidth: 320,
        panelHeight: 480,
        rotation: 0,
        screenId: 'Panel',
        theme: 'dark',
        fonts: [],
        widgets: [widget('title', 'label', { x: 0, y: 0, width: 40, height: 20 })],
    });
    const loaded = loadDocument(stored);
    equal(loaded.error, undefined, 'a version 2 file is migrated, not refused');
    equal(loaded.document.version, DESIGNER_FILE_VERSION, 'and stamped with the current version');
    equal(loaded.document.views, undefined, 'without inventing a view list the user never asked for');
    equal(designViews(loaded.document).length, 1, 'and it reads as one view');
    notOk(loaded.document.widgets[0].view !== undefined, 'nor a view on the widget');
});

test('the markup does not change: every view is emitted, and visibility is the Rust side', () => {
    // The design decision that keeps this cheap. If the markup grew a per-view container, the codegen would have
    // to learn nesting; instead every widget is written as it always was, and `ui.rs` hides what is not on show.
    const single = document([widget('title', 'label', { x: 0, y: 0, width: 120, height: 20 })]);
    const two = twoViewDocument();
    const oneViewMarkup = emitKdl(single);
    notContains(oneViewMarkup, 'visible', 'a one-view design says nothing about visibility');
    notContains(emitKdl(two), 'visible', 'and neither does a two-view one');
    contains(emitKdl(two), 'label id="title"', 'the first view is emitted');
    contains(emitKdl(two), 'button id="open"', 'and so is the second');
});

test('the generated ui.rs is where a view lives', () => {
    const two = twoViewDocument();
    const ui = emitUiRs(two);
    contains(ui, 'pub enum View {', 'the app gets an enum to name');
    contains(ui, '    Main,', 'one variant per view');
    contains(ui, '    Settings,');
    contains(ui, '    view: View,', 'the design remembers which one is on show');
    contains(ui, 'pub fn show_view(&mut self, view: View) {', 'and can switch');
    contains(ui, 'pub fn active_view(&self) -> View {', 'and be asked');
    contains(
        ui,
        'let _ = self.gui_mut().set_visible(id, view == View::Settings);',
        'the runtime is told per widget, which is what a hidden node already understands',
    );
    contains(ui, 'set_visible(id, false)', 'and the other views are out of sight before the first frame');

    // The enum goes above the struct, not inside its documentation. Splice it in lower and the struct loses its
    // own doc line -- and, on a board with no touchscreen, the `#[allow(dead_code)]` that keeps `pointer` and
    // `pump` from warning in a design that raises no event. Found by compiling a two-view DevKitC project.
    const noTouch = emitUiRs(two, false);
    contains(noTouch, '/// The screen, and the pointer state', 'the struct keeps its own doc line');
    contains(noTouch, '#[allow(dead_code)]\npub struct Designer {', 'and the no-touch allowance stays on it');
    notContains(noTouch, 'as a pair.\n/// Which view', 'the enum is not spliced into the struct documentation');

    // A one-view design generates exactly what it generated before views existed: no enum, no field, no method.
    const single = emitUiRs(document([widget('title', 'label', { x: 0, y: 0, width: 120, height: 20 })]));
    notContains(single, 'enum View', 'nothing to switch');
    // Every design carries a generic widget handle, which has set_visible on it; what a single-view
    // design must not have is the view machinery itself.
    notContains(single, 'show_view', 'and nothing to switch');
    notContains(single, 'View::', 'and no view enum at all');
});

test('a view with no widgets still gets its variant, without a dead-code warning', () => {
    // Reported 2026-12-07: a brand-new view with nothing dropped in it compiled with
    //   warning: variant `YRToday` is never constructed
    //   note: `View` has derived impls for the traits `Debug` and `Clone`, but these are intentionally ignored
    // because the only code that constructs a variant is the per-view visibility loop, and an empty view has
    // no loop at all. The variant is still the name the app switches to, so it is API, not dead code: the enum
    // carries the same `#[allow(dead_code)]` every other may-or-may-not-be-called item in the file carries.
    const doc = twoViewDocument();
    doc.views.push({ id: 'log', label: 'Log' });
    const ui = emitUiRs(doc);
    contains(ui, '    Log,', 'the empty view is still a variant the app can name');
    notContains(ui, 'View::Log', 'and nothing in the generated code constructs it -- which is what warned');
    contains(
        ui,
        '#[allow(dead_code)]\n#[derive(Clone, Copy, Debug, PartialEq, Eq)]\npub enum View {',
        'so the enum allows it, on the enum and not on one variant',
    );
});

test('adding, renaming and deleting a view are edits, and each is one undo step', () => {
    const start = initialState(document([widget('title', 'label', { x: 0, y: 0, width: 40, height: 20 })]));
    equal(freeViewId(start.document), 'view2', 'the first free name');

    const added = addView(start);
    equal(viewsOf(added.document).map((view) => view.id), ['main', 'view2'], 'the view is appended');
    equal(freeViewId(added.document), 'view3', 'and the next name moves on');

    const renamed = renameView(added, 'view2', 'settings');
    equal(viewsOf(renamed.document).map((view) => view.id), ['main', 'settings']);
    const labelled = setViewLabel(renamed, 'settings', 'Setup');
    equal(viewsOf(labelled.document)[1].label, 'Setup', 'the caption is free text');

    // Renaming the view a widget is on moves the widget with it, or the design would point at a name nothing has.
    const moved = assignView(labelled, 'title', 'settings');
    equal(moved.document.widgets[0].view, 'settings');
    equal(validateDocument(renameView(moved, 'settings', 'options').document).length, 0, 'still valid after a rename');

    const removed = removeView(moved, 'settings');
    equal(viewsOf(removed.document).length, 1, 'the view goes');
    equal(removed.document.widgets.length, 0, 'and the widgets that were on it go with it');

    // Back up the history: one undo returns the deleted view and its widget.
    const back = undo(removed);
    equal(viewsOf(back.document).length, 2, 'the delete was one step');
    equal(back.document.widgets.length, 1);
});

test('the last view cannot be deleted, and a view cannot be renamed onto another', () => {
    const start = initialState(document());
    equal(removeView(start, 'main'), start, 'deleting the only view is not an edit');
    const two = addView(start, 'settings');
    equal(renameView(two, 'settings', 'main'), two, 'two views cannot share a name');
    equal(renameView(two, 'settings', 'not an id'), two, 'and a name rustc could not use is refused');
});

test('a view is renamed by its caption, and the id follows when it can', () => {
    // Reported 2026-11-22: renaming a view at the top of the designer did not change the tab's label. The
    // field edited the *id*, and only a caption that already was the id followed it -- so a duplicated view,
    // whose caption is "Main copy", looked unrenamable however many times it was tried.
    const doc = twoViewDocument();
    doc.views = [
        { id: 'main', label: 'Main' },
        { id: 'view2', label: 'Main copy' },
    ];
    doc.widgets[1].view = 'view2';
    const start = initialState(doc);

    const renamed = renameViewWithLabel(start, 'view2', 'Screen2');
    const views = viewsOf(renamed.document);
    equal(views[1].label, 'Screen2', 'the caption becomes what was typed');
    equal(views[1].id, 'Screen2', 'and so does the id, so the generated variant reads View::Screen2');

    // One Ctrl+Z puts both halves back, whichever of them the edit moved.
    const back = undo(renamed);
    equal(viewsOf(back.document)[1].label, 'Main copy', 'one undo restores the caption');
    equal(viewsOf(back.document)[1].id, 'view2', 'and the id with it');

    // A caption that cannot be a Rust name renames the tab alone...
    const free = renameViewWithLabel(start, 'view2', 'Main screen');
    equal(viewsOf(free.document)[1].label, 'Main screen');
    equal(viewsOf(free.document)[1].id, 'view2', 'the variant keeps a name rustc can use');
    equal(validateDocument(free.document).length, 0, 'and the design still validates');

    // ...and a name another view already answers to is not taken, by id or by the variant it makes.
    const clash = renameViewWithLabel(start, 'view2', 'main');
    equal(viewsOf(clash.document)[1].id, 'view2', 'an id in use cannot be taken');
    equal(viewsOf(clash.document)[1].label, 'main', 'but the tab still says what was typed');
    const variant = renameViewWithLabel(start, 'view2', 'Main');
    equal(viewsOf(variant.document)[1].id, 'view2', 'nor the id that `main` already turns into View::Main');
    equal(viewsOf(variant.document)[1].label, 'Main');

    // Typing the id itself is how a caption goes back to it.
    const plain = renameViewWithLabel(start, 'view2', 'view2');
    equal(viewsOf(plain.document)[1].label, 'view2', 'the caption follows the id');
    equal(viewsOf(plain.document)[1].id, 'view2', 'and nothing else moves');
});

test('a widget added while a view is open lands on that view', () => {
    // Reported 2026-11-22: dropping a control on a second view put it on the main view, because the canvas
    // drop never named the tab it was showing.
    const state = initialState(twoViewDocument());
    const placed = addWidget(state, 'label', 10, 100, 'settings');
    const added = placed.document.widgets[placed.document.widgets.length - 1];
    equal(added.view, 'settings', 'the control belongs to the view that was open');
    equal(widgetsInView(placed.document, 'settings').length, 2, 'so that view holds it');

    // The first view's id is redundant, exactly as `assignView` treats it.
    const first = addWidget(state, 'label', 10, 100, 'main');
    equal(first.document.widgets[first.document.widgets.length - 1].view, undefined, 'no view field on the first view');
    // An id the design does not have is not a view, so the widget falls back to the first one.
    const nowhere = addWidget(state, 'label', 10, 100, 'nowhere');
    equal(
        nowhere.document.widgets[nowhere.document.widgets.length - 1].view,
        undefined,
        'and an unknown id is ignored',
    );
    // A widget that names nothing is still on the first view, which is what the tab shows.
    equal(widgetViewId(placed.document, added), 'settings');
    equal(widgetViewId(first.document, first.document.widgets[first.document.widgets.length - 1]), 'main');
});

test('renaming a view retargets the navigate clicks that point at it', () => {
    const doc = twoViewDocument();
    doc.widgets[1].events = ['navigate'];
    doc.widgets[1].props.navigate_to = 'main';

    const renamed = renameView(initialState(doc), 'main', 'home');
    equal(renamed.document.widgets[1].props.navigate_to, 'home', 'the click follows the view it goes to');
    equal(validateDocument(renamed.document).length, 0, 'so the design stays valid');
    contains(emitUiRs(renamed.document), 'self.show_view(View::Home);', 'and the generated switch agrees');
    equal(renamed.document.widgets[0].view, undefined, 'a widget of the renamed first view stays implicit');
});

test('the navigate destination is a property of every widget that can raise the event', () => {
    // The Navigate row is offered on whichever event the widget reports, so a keypad borrows `submitted` and a
    // dropdown `valueChanged`. The validator used to call the destination an unknown property on both and refuse
    // the save -- and a refused save writes no markup, so the glass could not change view.
    const doc = twoViewDocument();
    const pad = {
        ...widget('pad', 'keypad', { x: 0, y: 120, width: 160, height: 60 }),
        events: ['navigate'],
        props: { ...defaultProps('keypad'), navigate_to: 'main' },
    };
    const pick = {
        ...widget('pick', 'dropdown', { x: 0, y: 190, width: 120, height: 24 }),
        events: ['navigate'],
        props: { ...defaultProps('dropdown'), navigate_to: 'main' },
    };
    doc.widgets.push(pad, pick);

    equal(unknownProps(pad), [], 'a keypad knows the property the panel writes');
    equal(unknownProps(pick), [], 'and so does a dropdown');
    equal(validateDocument(doc).length, 0, 'so both validate');
    ok(renderDesign(doc).kdl !== undefined, 'and a save produces markup');
});

test('the canvas and the pointer see one view at a time', () => {
    const doc = twoViewDocument();
    // The button is at (10, 50) and belongs to `settings`; the canvas editing `main` must not find it.
    equal(widgetAt(doc, 10, 50)?.id, 'open', 'without a view, the widget is found as before');
    equal(widgetAt(doc, 10, 50, 'main'), undefined, 'and is not found while another view is on show');
    equal(widgetAt(doc, 10, 50, 'settings')?.id, 'open', 'it is found on its own view');
    equal(hitTest(doc, 10, 50, undefined, 'main'), undefined, 'the hit test agrees, which is what a click uses');
    equal(hitTest(doc, 10, 50, undefined, 'settings')?.id, 'open', 'and the other way round');
    equal(widgetsInView(doc, 'settings').map((entry) => entry.id), ['open'], 'the view lists its own widgets');
});

test('the designer writes what it read, and a two-view design validates', () => {
    const rendered = renderDesign(twoViewDocument());
    equal(rendered.problems.length, 0, `expected a valid design, got ${JSON.stringify(rendered.problems)}`);
    ok(rendered.kdl !== undefined, 'and markup to write');
    const stored = JSON.parse(rendered.documentJson);
    equal(stored.views.length, 2, 'the view list is saved with the design');
    equal(stored.widgets[1].view, 'settings', 'and so is the view a widget belongs to');
});

test('a navigate click switches view with no handler at all', () => {
    // The point of the event: a design can move between its views without a line of Rust. It rides on `Clicked`
    // because the crate has no navigation variant, so the generated arm is the switch -- and no `on_..._navigate`
    // stub is written, because there is nothing for one to do.
    const doc = twoViewDocument();
    doc.widgets[1].events = ['navigate'];
    doc.widgets[1].props.navigate_to = 'main';
    equal(validateDocument(doc).length, 0, 'a navigate with a destination is a valid design');

    const ui = emitUiRs(doc);
    contains(ui, 'self.show_view(View::Main);', 'the click switches view');
    contains(ui, 'UiEvent::Clicked(id) if id == self.widgets.open => {', 'on the widget that was clicked');
    notContains(ui, 'ui_handlers::on_open_navigate', 'and calls no handler for it');
    equal(requiredHandlers(doc).length, 0, 'so no stub is needed');
    notContains(emitKdl(doc), 'navigate_to', 'the destination never reaches the markup');

    // Ticking it picks a view that is not the widget's own, and unticking it drops the destination.
    const state = initialState(doc);
    const off = toggleEvent(state, 'open', 'navigate');
    equal(off.document.widgets[1].props.navigate_to, undefined, 'unticking clears the destination');
    const back = toggleEvent(off, 'open', 'navigate');
    equal(back.document.widgets[1].props.navigate_to, 'main', 'ticking picks the other view');
});

test('a navigate that has nowhere to go is refused', () => {
    const doc = twoViewDocument();
    doc.widgets[1].events = ['navigate'];
    doc.widgets[1].props.navigate_to = '';
    ok(
        validateDocument(doc).some((problem) => problem.includes('navigate has no view chosen')),
        'a navigate click with no destination is a problem, not a silent no-op',
    );

    doc.widgets[1].props.navigate_to = 'nowhere';
    ok(
        validateDocument(doc).some((problem) => problem.includes('navigate goes to view "nowhere"')),
        'and a destination the design does not have is named exactly',
    );

    // One view is the same problem: there is nothing to switch to, and no `View` enum to name.
    const single = document([widget('open', 'button', { x: 0, y: 0, width: 40, height: 20 })]);
    single.widgets[0].events = ['navigate'];
    single.widgets[0].props.navigate_to = 'main';
    ok(
        validateDocument(single).some((problem) => problem.includes('navigate needs a second view')),
        'a one-view design has nowhere to navigate to',
    );
});

test('the view the board starts on is a flag, not the first tab', () => {
    // A board boots into one view, and which one is the design's choice: the tabs keep the order the user gave
    // them, so the start view can be the last of them.
    const doc = twoViewDocument();
    equal(startViewId(doc), 'main', 'with no flag it is still the first view, as it always was');

    const marked = setStartView(initialState(doc), 'settings');
    equal(startViewId(marked.document), 'settings', 'the flag decides');
    equal(viewsOf(marked.document)[0].id, 'main', 'and the tab order is untouched');

    // The generated code follows the flag: the design starts on it, and the other view is what is hidden.
    contains(
        emitUiRs(marked.document),
        '(*design).view).write(View::Settings)',
        'new_in_place() starts on it',
    );
    contains(emitUiRs(marked.document), 'for id in [app.widgets.title]', 'and hides the view that is not on show');

    // Setting it back moves the flag rather than adding one.
    const back = setStartView(marked, 'main');
    equal(viewsOf(back.document).filter((view) => view.start === true).map((view) => view.id), ['main']);
    equal(setStartView(back, 'main'), back, 'marking the start view again is not an edit');
});

test('two start views are refused, because new() could only pick one', () => {
    const doc = twoViewDocument();
    doc.views = [
        { id: 'main', label: 'Main', start: true },
        { id: 'settings', label: 'Settings', start: true },
    ];
    ok(
        validateDocument(doc).some((problem) => problem.includes('two views start the board')),
        'a hand-edited file with two flags is reported while the tab is on screen',
    );
});

test('a view can be copied, widgets and all, and the copy is never the start view', () => {
    const doc = twoViewDocument();
    doc.views = [
        { id: 'main', label: 'Main', start: true },
        { id: 'settings', label: 'Settings' },
    ];
    const copied = duplicateView(initialState(doc), 'main');
    const views = viewsOf(copied.document);
    equal(
        views.map((view) => view.id),
        ['main', 'view2', 'settings'],
        'the copy lands right after its original',
    );
    equal(views[1].label, 'Main copy', 'with a caption that says what it is');
    equal(views[1].start, undefined, 'and it is not a second start view');

    const copies = copied.document.widgets.filter((widget) => widgetViewId(copied.document, widget) === 'view2');
    equal(copies.map((widget) => widget.id), ['title_2'], 'the widgets come with it, renamed');
    equal(copies[0].x, doc.widgets[0].x, 'in the same place, unlike a duplicated widget');
    equal(validateDocument(copied.document).length, 0, 'and the design still validates');

    // The copy is a real view: duplicating it again names the next one, not the same one twice.
    const twice = duplicateView(copied, 'view2');
    equal(
        viewsOf(twice.document).map((view) => view.id),
        ['main', 'view2', 'view3', 'settings'],
        'the next free name',
    );
    equal(
        twice.document.widgets.filter((widget) => widgetViewId(twice.document, widget) === 'view3').map((w) => w.id),
        ['title_3'],
        'and its widgets get their own names too',
    );
});

test('a navigate rides on the event its widget actually reports', () => {
    // A button is clicked, a dropdown is changed, a keypad is submitted -- the crate has no navigation variant,
    // so the switch borrows whichever event the widget has. That is what lets the same "no handler" rule work
    // across the toolbox instead of only on the three widgets that raise a click.
    const doc = twoViewDocument();
    doc.views.push({ id: 'scr_log', label: 'Log' });
    const pick = { ...widget('pick', 'dropdown', { x: 0, y: 80, width: 100, height: 24 }), view: 'settings', events: ['navigate'], props: { ...defaultProps('dropdown'), navigate_to: 'scr_log' } };
    const pad = { ...widget('pad', 'keypad', { x: 0, y: 120, width: 100, height: 60 }), view: 'settings', events: ['navigate'], props: { ...defaultProps('keypad'), navigate_to: 'main' } };
    doc.widgets.push(pick, pad);

    equal(navigateTriggerFor('button'), 'clicked', 'a button navigates on its click');
    equal(navigateTriggerFor('dropdown'), 'valueChanged', 'a dropdown on the choice it makes');
    equal(navigateTriggerFor('keypad'), 'submitted', 'and a keypad on Enter');
    equal(navigateTriggerFor('label'), undefined, 'a label raises nothing, so it cannot navigate');
    ok(!widgetRaises('label', 'navigate'), 'and the panel does not offer it one');

    const ui = emitUiRs(doc);
    contains(ui, 'UiEvent::ValueChanged(id) if id == self.widgets.pick => {', 'the dropdown switches on a change');
    contains(ui, 'self.show_view(View::ScrLog);', 'to the view it names');
    contains(ui, 'UiEvent::Submitted(id) if id == self.widgets.pad => {', 'the keypad on Enter');
    notContains(ui, 'on_pick_navigate', 'and neither writes a handler stub');
    equal(requiredHandlers(doc).length, 0, 'so the handlers file stays empty');
});

test('a widget can both navigate and run its own handler on the same click', () => {
    // One arm, not two: two arms matching `Clicked` for one widget would mean the second never ran, so the
    // switch and the handler share the one that does.
    const doc = twoViewDocument();
    doc.widgets[1].events = ['navigate', 'clicked'];
    doc.widgets[1].props.navigate_to = 'main';
    const ui = emitUiRs(doc);
    equal(
        ui.split('UiEvent::Clicked(id) if id == self.widgets.open').length - 1,
        1,
        'the widget contributes exactly one click arm',
    );
    contains(ui, 'self.show_view(View::Main);', 'which switches view');
    contains(ui, 'crate::ui_handlers::on_open_clicked();', 'and then calls the handler that was also ticked');
    equal(requiredHandlers(doc).length, 1, 'the handler still gets its stub');
});
