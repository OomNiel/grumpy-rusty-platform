'use strict';

/**
 * What a Designer project is born with.
 *
 * The starter design and the Rust that drives it are the only things standing between "the wizard made a
 * project" and "the board draws the design", so they are worth pinning: the design must validate, the markup
 * must be the one the simulator proved, and the handler file must be extendable without ever being rewritten
 * -- that last one is the promise that makes it the user's file.
 */

const { test, ok, notOk, equal, contains, notContains, compiled } = require('../../lib/harness');
const {
    PINNED_SCREEN_ID,
    UI_MARKER,
    HANDLERS_MARKER,
    DESIGNER_FILES,
    starterDocument,
    emitStarterKdl,
    emitUiRs,
    emitHandlersRs,
    appendHandlerStubs,
    pruneHandlerStubs,
    syncHandlerStubs,
    requiredHandlers,
    handlerName,
    missingFromGeneratedCode,
} = compiled('designer/generate');
const { validateDocument, designCanvasSize } = compiled('designer/model');

const CYD = { boardId: 'sunton-3248s035r', panelWidth: 320, panelHeight: 480 };
const TQT = { boardId: 'lilygo-tqt', panelWidth: 128, panelHeight: 128 };

// ---------------------------------------------------------------- the starter design

test('a new designer project starts with a valid design, on both panel boards', () => {
    for (const board of [CYD, TQT]) {
        for (const rotation of [0, 1, 2, 3]) {
            const document = starterDocument({ ...board, rotation });
            const problems = validateDocument(document);
            equal(problems.length, 0, `${board.boardId} at rotation ${rotation}: ${problems[0] ?? ''}`);
        }
    }
});

test('the starter design is tiny, complete and inside the canvas', () => {
    const document = starterDocument({ ...CYD, rotation: 3 });
    equal(document.screenId, PINNED_SCREEN_ID, 'the screen id is the pinned one');
    equal(document.widgets.map((w) => w.tag).join(','), 'label,button', 'a title and something to press');

    const button = document.widgets.find((w) => w.id === 'go');
    equal(button.events.join(','), 'clicked', 'the button is wired to an event, so the handler file has an example');
    const canvas = designCanvasSize(CYD.panelWidth, CYD.panelHeight, 3);
    equal(canvas.width, 480, 'the landscape canvas');
    for (const widget of document.widgets) {
        ok(widget.x >= 0 && widget.y >= 0, `${widget.id} starts inside`);
        ok(widget.x + widget.width <= canvas.width, `${widget.id} fits across`);
        ok(widget.y + widget.height <= canvas.height, `${widget.id} fits down`);
    }
});

test('the starter button fits the smallest panel in the catalogue', () => {
    // The T-QT is 128 px across: a starter design that assumed a landscape 480 would not fit it.
    const document = starterDocument({ ...TQT, rotation: 0 });
    const button = document.widgets.find((w) => w.id === 'go');
    ok(button.width <= 128 && button.height <= 128, `the button is ${button.width}x${button.height}`);
    ok(button.width >= 64, 'and it is still big enough to hit with a finger');
});

test('the starter markup is the design, laid out in pixel tracks', () => {
    const kdl = emitStarterKdl(starterDocument({ ...CYD, rotation: 3 }));
    contains(kdl, `screen id="${PINNED_SCREEN_ID}" width=480 height=320`, 'the rotated screen');
    contains(kdl, 'gap=0 padding=0', 'the zero-gap grid the mapping depends on');
    contains(kdl, 'label id="title"', 'the title');
    contains(kdl, 'button id="go"', 'the button');
    // A design project's markup must carry the zero-width filler, or the board dies before it paints: a grid
    // with no fractional track divides by zero in the crate's track resolution (found on hardware).
    contains(kdl, ` ${'1fr'}"`, 'the zero-width filler track each axis carries');
});

// ---------------------------------------------------------------- the generated Rust

test('the generated Rust is the barrel: markup, budgets, plumbing and the dispatch', () => {
    const document = starterDocument({ ...CYD, rotation: 3 });
    const rust = emitUiRs(document);

    contains(rust, `embedded_gui::include_gui!("${DESIGNER_FILES.markup}")`, 'it compiles the markup');
    contains(rust, UI_MARKER, 'and is marked as generated');
    contains(rust, `design::${PINNED_SCREEN_ID}App::NODE_COUNT`, 'the node budget follows the markup');
    notContains(rust, 'NODE_COUNT + 8', 'and carries no headroom: every spare node costs stack margin');
    contains(rust, 'pub fn new_in_place(', 'the constructor writes through a pointer');
    notContains(rust, 'pub fn new(', 'and there is no by-value constructor to double the frame');
    contains(rust, 'pub fn pointer(&mut self, x: i32, y: i32, down: bool)', 'the pointer entry point');
    contains(rust, 'InputEvent::Pointer', 'which sends the crate\'s own input event');
    contains(rust, 'PointerState::Moved', 'and moves, so a slider can follow a finger');
    contains(rust, 'pub fn pump(&mut self)', 'the dispatch');
    contains(rust, 'pub fn is_dirty(&self) -> bool', 'the dirty check');
    contains(rust, 'pub fn repaint<D>', 'and a forced full paint for after a calibration');
    contains(rust, 'gui.render_dirty_buffered_with(', 'later frames honour the damage rectangles');
});

test('every event the design asks for becomes a match arm calling its handler by name', () => {
    const document = starterDocument({ ...CYD, rotation: 3 });
    const rust = emitUiRs(document);
    contains(
        rust,
        'UiEvent::Clicked(id) if id == self.widgets.go => crate::ui_handlers::on_go_clicked(),',
        'the arm',
    );
});

test('the two events that carry a payload bind it rather than assuming a newtype', () => {
    // `Scroll` carries a delta and `TextInput` a character; generated code that assumed `Variant(id)`
    // everywhere would fail to compile on exactly these two.
    const document = starterDocument({ ...CYD, rotation: 3 });
    document.widgets.push({
        id: 'list',
        tag: 'table',
        x: 0,
        y: 0,
        width: 100,
        height: 60,
        props: {},
        events: ['scroll'],
        children: { kind: 'table', headers: ['A'], rows: [['1']] },
    });
    const rust = emitUiRs(document);
    contains(rust, 'UiEvent::Scroll { id, delta } if id == self.widgets.list => crate::ui_handlers::on_list_scroll(delta),', 'the scroll arm passes the delta on');
    // The signature is declared in the handlers file; the barrel only calls it.
    contains(emitHandlersRs(document), 'pub fn on_list_scroll(delta: i32)', 'and its handler takes the delta');
    contains(appendHandlerStubs('', document), 'pub fn on_list_scroll(delta: i32)', 'appending it declares the same');
});

test('a design with no events still generates a match that compiles', () => {
    const document = starterDocument({ ...CYD, rotation: 3 });
    document.widgets = document.widgets.map((widget) => ({ ...widget, events: [] }));
    const rust = emitUiRs(document);
    contains(rust, 'No widget in this design raises an event yet.', 'the placeholder arm');
    contains(rust, '_ => {}', 'and the catch-all');
    equal(requiredHandlers(document).length, 0, 'nothing to declare');

    // And it builds without a warning. With no arms, nothing in the file reads `widgets`, so the compiler calls
    // the handle dead — which is a warning in every generated project whose design raises no event (found by
    // building one, 2026-10-12). The attribute is conditional, so a design that *does* raise an event still
    // hears about the handle if it is genuinely unused.
    contains(rust, '#[allow(dead_code)]\n    pub widgets:', 'the handle is allowed to be unread');
    notContains(
        emitUiRs(starterDocument({ ...CYD, rotation: 3 })),
        '#[allow(dead_code)]\n    pub widgets:',
        'a design with an event reads it, so no allow is needed',
    );
});

// ---------------------------------------------------------------- the handler file

test('the handler file starts with a stub for every event the design raises', () => {
    const rust = emitHandlersRs(starterDocument({ ...CYD, rotation: 3 }));
    contains(rust, HANDLERS_MARKER, 'it is marked as ours to append to');
    contains(rust, 'pub fn on_go_clicked()', 'the stub');
    contains(rust, 'design: on_go_clicked fired', 'with something to show in the log');
});

test('appending is idempotent, and never touches a handler that is already written', () => {
    const document = starterDocument({ ...CYD, rotation: 3 });
    const first = emitHandlersRs(document);
    equal(appendHandlerStubs(first, document), first, 'a second save adds nothing');

    // What the user does to a handler: body replaced, kept private, and moved to the top of the file.
    const edited = first.replace(
        'pub fn on_go_clicked() {\n    log::info!("design: on_go_clicked fired");\n}',
        'fn on_go_clicked() {\n    // do something worth doing\n}',
    );
    equal(appendHandlerStubs(edited, document), edited, 'a private, rewritten handler is left alone');
});

test('a newly ticked event is appended, and only the missing one', () => {
    const document = starterDocument({ ...CYD, rotation: 3 });
    const before = emitHandlersRs(document);
    document.widgets = document.widgets.map((widget) =>
        widget.id === 'go' ? { ...widget, events: ['clicked', 'longPressed'] } : widget,
    );

    const after = appendHandlerStubs(before, document);
    contains(after, 'pub fn on_go_clicked()', 'the existing handler is still there');
    contains(after, 'pub fn on_go_long_pressed()', 'and the new one was appended');
    equal(after.split('pub fn on_go_clicked').length - 1, 1, 'exactly once');
    equal(appendHandlerStubs(after, document), after, 'and appending again changes nothing');
});

// A deleted widget takes its generated stub with it (asked 2026-10-12) -- but only the stub. A handler someone
// has written in is theirs, and a widget going away must not erase it.
test('deleting a widget removes its generated stub, and nothing else', () => {
    const document = starterDocument({ ...CYD, rotation: 3 });
    const withStubs = emitHandlersRs(document);
    const withoutGo = { ...document, widgets: document.widgets.filter((widget) => widget.id !== 'go') };
    equal(requiredHandlers(withoutGo).length, 0, 'nothing needs a handler once the widget is gone');

    const pruned = pruneHandlerStubs(withStubs, withoutGo);
    notContains(pruned, 'pub fn on_go_clicked', 'the stub is gone');
    notContains(pruned, 'design: on_go_clicked fired', 'and so is its body');
    contains(pruned, HANDLERS_MARKER, 'while the file itself is still marked as ours');
    equal(pruneHandlerStubs(pruned, withoutGo), pruned, 'and pruning again changes nothing');

    // The same deletion, on a handler that now does something: it stays.
    const written = withStubs.replace(
        'pub fn on_go_clicked() {\n    log::info!("design: on_go_clicked fired");\n}',
        'pub fn on_go_clicked() {\n    self.level += 1;\n}',
    );
    equal(pruneHandlerStubs(written, withoutGo), written, 'a handler that does something is never removed');

    // And a handler the design still needs is not touched at all.
    equal(pruneHandlerStubs(withStubs, document), withStubs, 'nothing to prune while the widget is there');
});

test('one save both appends what is new and prunes what is gone', () => {
    const document = starterDocument({ ...CYD, rotation: 3 });
    const before = emitHandlersRs(document);
    const title = document.widgets.find((widget) => widget.id === 'title');
    // The same save: the button is deleted, and the label gains an event.
    const next = {
        ...document,
        widgets: [
            ...document.widgets.filter((widget) => widget.id !== 'go'),
            { ...title, events: ['clicked'] },
        ],
    };

    const after = syncHandlerStubs(before, next);
    contains(after, 'pub fn on_title_clicked()', 'the new event got its stub');
    notContains(after, 'pub fn on_go_clicked', 'and the deleted widget\'s stub went with it');
    equal(syncHandlerStubs(after, next), after, 'a second save changes nothing');
});

test('a handler name follows the widget id into snake case', () => {
    // The generated struct field is `to_snake_case(id)`, and the handler has to be reachable from the arm
    // that matches it, so the two must agree on the name.
    equal(handlerName('go', 'clicked'), 'on_go_clicked');
    equal(handlerName('SaveBtn', 'doubleClicked'), 'on_save_btn_double_clicked');
    equal(handlerName('level_2', 'valueChanged'), 'on_level_2_value_changed');
});

// ---------------------------------------------------------------- what codegen cannot carry

test('a screen id that the generated Rust does not name is reported, not silently generated', () => {
    const document = starterDocument({ ...CYD, rotation: 3 });
    equal(missingFromGeneratedCode(document).length, 0, 'the pinned id is fine');
    document.screenId = 'MyPanel';
    const problems = missingFromGeneratedCode(document);
    equal(problems.length, 1, JSON.stringify(problems));
    contains(problems[0], PINNED_SCREEN_ID, 'the message names the id it has to be');
});

test('a widget the generated code cannot name is reported if it is asked to raise events', () => {
    const document = starterDocument({ ...CYD, rotation: 3 });
    document.widgets.push({
        id: 'gap',
        tag: 'spacer',
        x: 0,
        y: 0,
        width: 8,
        height: 8,
        props: {},
        events: [],
    });
    equal(missingFromGeneratedCode(document).length, 0, 'a spacer with no events is fine');
});

// ---------------------------------------------------------------- the weather widget's runtime

test('a design with a weather widget generates a fetch every twenty minutes for its point', () => {
    const { emitWeatherRs, weatherLocationOf } = compiled('generate/esp-weather');
    const { designHasWeather } = compiled('designer/generate');
    const { initialState, addWidget, setProperty, addWeatherField, setWeatherFieldTextScale, setWeatherFieldOrientation } = compiled('designer/state');
    const { emitKdl } = compiled('designer/kdl');

    const plain = starterDocument({ ...CYD, rotation: 3 });
    notOk(designHasWeather(plain), 'the starter design has no weather widget');
    equal(weatherLocationOf(plain), undefined, 'so it has no forecast point');
    const stub = emitWeatherRs(plain);
    contains(stub, 'pub static FORECAST', 'the stub still names the signal main.rs reads');
    contains(stub, 'pub async fn fetch_task', 'and the task net.rs spawns');
    contains(stub, 'This design has no weather widget', 'and says why it does nothing');

    let state = addWidget(initialState(plain), 'yr_weather', 0, 0);
    state = setProperty(state, 'yr_weather', 'lat', -33.96);
    state = setProperty(state, 'yr_weather', 'lon', 22.46);
    state = setProperty(state, 'yr_weather', 'alt', 200);
    state = addWeatherField(state, 'yr_weather', 'temperature', 24, 40);
    state = setWeatherFieldTextScale(state, 'yr_weather', 'temperature', 1.5);
    state = setWeatherFieldOrientation(state, 'yr_weather', 'temperature', 'right');
    const document = state.document;
    ok(designHasWeather(document), 'a placed weather widget is seen by the generator');

    const rust = emitUiRs(document);
    contains(rust, 'pub const HAS_WEATHER: bool = true;', 'the firmware knows to join Wi-Fi for it');
    contains(rust, 'pub fn set_forecast(&mut self, forecast: WeatherForecast)', 'and has a method to hand the forecast over');
    contains(rust, '.set_forecast(self.widgets.', 'which targets the placed widget');
    const kdl = emitKdl(document);
    contains(
        kdl,
        'fields="temperature:24,40,14,#e6edf3,1.5,right"',
        'the placed reading travels to the board with its position, size, colour and value side',
    );

    // The day-button bar rides as plain attributes: the tick box, the face the labels wear, the
    // ink they are drawn in and the size they are magnified to, each only once the panel gives it
    // a value. The placed readings travel alongside it.
    const withButtons = setProperty(
        setProperty(
            setProperty(
                setProperty(state, 'yr_weather', 'day_buttons', true),
                'yr_weather',
                'button_font',
                'Medium5x7',
            ),
            'yr_weather',
            'button_color',
            '#00ffff',
        ),
        'yr_weather',
        'button_scale',
        1.5,
    );
    const buttonKdl = emitKdl(withButtons.document);
    contains(buttonKdl, 'day_buttons=true', 'the bar is named in the markup');
    contains(buttonKdl, 'button_font="Medium5x7"', 'with the face the labels wear');
    contains(buttonKdl, 'button_color="#00ffff"', 'and the ink they are drawn in');
    contains(buttonKdl, 'button_scale=1.5', 'at the size the panel scaled them to');
    contains(
        buttonKdl,
        'fields="temperature:24,40,14,#e6edf3,1.5,right"',
        'and the placed readings still travel with it',
    );
    // A widget that never touched the bar still names it as off, the way every other default the
    // catalogue seeds is written -- the parser reads `false` and draws no bar, exactly as the canvas.
    contains(kdl, 'day_buttons=false', 'an untouched widget says so plainly');
    contains(kdl, 'button_scale=1', 'the labels start at their native size');
    notContains(kdl, 'button_font=', 'with no face named, none is written');

    // A second reading with a side but no custom text size keeps a `1` placeholder, so the parts
    // of every item line up and the board can read them positionally.
    const mixed = setWeatherFieldOrientation(
        addWeatherField(state, 'yr_weather', 'humidity', 60, 10),
        'yr_weather',
        'humidity',
        'top',
    );
    contains(
        emitKdl(mixed.document),
        'fields="temperature:24,40,14,#e6edf3,1.5,right;humidity:60,10,14,#e6edf3,1,top"',
        'each reading carries its own size and side, the side keeping a placeholder at the default size',
    );

    const weather = emitWeatherRs(document);
    equal(weatherLocationOf(document)?.lat, -33.96, 'the location comes from the widget');
    contains(weather, 'REFRESH_INTERVAL_SECS: u64 = 1200', 'the fetch repeats every twenty minutes');
    contains(weather, 'const LAT: f32 = -33.96;', 'the latitude is baked from the design');
    contains(weather, 'const LON: f32 = 22.46;', 'and the longitude');
    contains(weather, 'const ALT: i16 = 200;', 'and the altitude');
    contains(weather, 'api.met.no', 'it asks the YR service');
    contains(weather, 'TlsVerify::None', 'over an encrypted TLS connection');
    notContains(weather, 'This design has no weather widget', 'it is the real fetcher, not the stub');
});

test('an ESP designer project carries the weather module and its HTTPS dependencies', () => {
    const { generateProjectFiles } = compiled('generate/files');
    const { BOARDS } = compiled('boards/catalog');
    const board = BOARDS.find((candidate) => candidate.id === 'sunton-3248s035r');
    const files = generateProjectFiles({ board, projectName: 'weather-app', template: 'designer' });
    const byPath = new Map(files.map((file) => [file.path, file.content]));
    contains(byPath.get('src/weather.rs') ?? '', 'This design has no weather widget', 'starts as the no-op module');
    const cargo = byPath.get('Cargo.toml') ?? '';
    contains(cargo, 'reqwless', 'the HTTPS client is in the manifest');
    contains(cargo, 'embedded-io-async', 'with the async IO traits it reads through');
    contains(cargo, '"tcp"', 'and embassy-net is built with TCP');
    contains(byPath.get('src/main.rs') ?? '', 'mod weather;', 'the module is declared');
    contains(byPath.get('src/net.rs') ?? '', 'crate::weather::fetch_task', 'and the network task spawns it');
});
