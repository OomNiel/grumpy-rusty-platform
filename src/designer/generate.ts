/**
 * What a Designer project is born with: the starter design, the Rust that drives it, and the code-behind.
 *
 * Three artifacts with three different lifetimes, which is the whole reason this module exists:
 *
 * - **`src/ui.kdl`** is regenerated whenever the designer saves. It is the compiled form of the design.
 * - **`src/ui.rs`** is generated too, and contains no user code: the `include_gui!` call, the node budgets,
 *   the pointer plumbing and the match that turns a `UiEvent` into a call. It has to be regenerated, because
 *   the match and the budgets both depend on what the design contains.
 * - **`src/ui_handlers.rs`** is the user's. The designer only ever *appends* a stub for an event that has
 *   none, and never rewrites a function that exists -- so renaming a handler body, moving it into a module
 *   and calling it, or deleting the log line all survive the next save.
 *
 * `main.rs` is not touched at all after the wizard writes it: it calls `ui::Designer`, and every change
 * arrives through the two files above.
 */

import { EVENT_SPECS, type DesignerEvent, navigateTriggerFor, widgetSpec } from './catalog';
import {
    type DesignerDocument,
    type DesignerView,
    type DesignerWidget,
    createDocument,
    designCanvasSize,
    designViews,
    defaultChildren,
    defaultProps,
    startViewId,
    viewEnumName,
    widgetsInView,
    widgetViewId,
} from './model';
import { emitKdl } from './kdl';
import { rustFieldName } from './model';
import type { LcdRotation } from '../display/rotation';

/**
 * The screen id every designer project pins.
 *
 * The generated `ui.rs` has to name the app type the code generator produces, and that name comes from the
 * screen id -- so an editable id would be a way to break the build from a text field. The designer still
 * shows the field; changing it is reported as a problem rather than silently regenerating a file nobody
 * expects to change.
 */
export const PINNED_SCREEN_ID = 'RustyPanel';

/** Markers so the extension can tell its own generated files from a user's. */
export const UI_MARKER = 'rusty-designer-ui';
export const HANDLERS_MARKER = 'rusty-designer-handlers';

/** The logging macro an ESP project's stubs call. `log` is what esp-hal's ecosystem uses. */
export const ESP_LOG_MACRO = 'log::info!';

/** The logging macro a Pico project's stubs call: defmt is that family's logging route. */
export const RP_LOG_MACRO = 'defmt::info!';

/** The files a designer project carries, relative to the project root. */
export const DESIGNER_FILES = {
    markup: 'src/ui.kdl',
    rust: 'src/ui.rs',
    handlers: 'src/ui_handlers.rs',
    document: 'designer/panel.ui.json',
    /** The screen manifest, which is also what anchors asset paths to the project root. */
    manifest: 'project.kdl',
} as const;

/**
 * The project manifest.
 *
 * It exists for two reasons and both matter. `embedded-gui`'s macros resolve an asset path -- an image, a font
 * -- relative to the directory of the *screen* file, unless they find a `project.kdl` above it, in which case
 * that directory is the asset root. So without this file, `src="assets/logo.bmp"` in `src/ui.kdl` would be
 * read as `src/assets/logo.bmp`: a path nobody would guess, and one the designer's own asset check would
 * disagree with (found by building the harness with a font in it). And declaring the screen here means
 * `include_project!` would accept this project as it stands, should a design ever grow into several screens.
 */
export function emitProjectKdl(document: DesignerDocument): string {
    return `// Grumpy's Rusty Platform -- the project's screen manifest.
//
// Asset paths in ${DESIGNER_FILES.markup} are relative to the project root because this file is here:
// embedded-gui looks for a project.kdl above a screen and treats its directory as the asset root. Deleting it
// does not break the build, but it silently moves the root to src/ and every asset path with it.

project {
    screen id="${document.screenId}" file="${DESIGNER_FILES.markup}"
}
`;
}

/**
 * The design a new Designer project starts with.
 *
 * Deliberately tiny and deliberately complete: a title and one button that raises `clicked`, so the first
 * flash shows something that proves the whole chain -- markup, code generator, budgets, paint -- and the
 * handler file has an example in it.
 */
export function starterDocument(options: {
    boardId: string;
    panelWidth: number;
    panelHeight: number;
    rotation: LcdRotation;
}): DesignerDocument {
    const document = createDocument({
        boardId: options.boardId,
        panelWidth: options.panelWidth,
        panelHeight: options.panelHeight,
        rotation: options.rotation,
        screenId: PINNED_SCREEN_ID,
    });
    const canvas = designCanvasSize(options.panelWidth, options.panelHeight, options.rotation);
    const margin = 8;
    const inset = Math.min(16, Math.floor(canvas.width / 8));
    // A button that a finger can hit, and that still fits the smallest panel in the catalogue: the T-QT is
    // 128 px across, so nothing here may assume a landscape 480.
    const buttonWidth = Math.min(140, canvas.width - inset * 2);
    const buttonHeight = Math.min(44, Math.max(24, Math.floor(canvas.height / 6)));

    document.widgets = [
        {
            id: 'title',
            tag: 'label',
            x: inset,
            y: margin,
            width: canvas.width - inset * 2,
            height: 26,
            props: { ...defaultProps('label'), text: 'Rusty Platform' },
            events: [],
        },
        {
            id: 'go',
            tag: 'button',
            x: Math.floor((canvas.width - buttonWidth) / 2),
            y: Math.floor((canvas.height - buttonHeight) / 2),
            width: buttonWidth,
            height: buttonHeight,
            props: { ...defaultProps('button'), text: 'Press me' },
            events: ['clicked'],
        },
    ];
    return document;
}

/** The markup for a design, which is what `include_gui!` compiles. */
export function emitStarterKdl(document: DesignerDocument): string {
    return emitKdl(document);
}

/** The Rust function name for one event of one widget, e.g. `on_go_clicked`. */
export function handlerName(id: string, event: DesignerEvent): string {
    return `on_${rustFieldName(id)}_${EVENT_SPECS[event].suffix}`;
}

/** The parameter the handler takes, if the event carries anything beyond its widget. */
function handlerParameters(event: DesignerEvent): string {
    const spec = EVENT_SPECS[event];
    const parameter = spec.parameter;
    if (parameter !== undefined) {
        return `${parameter.name}: ${parameter.type}`;
    }
    // An argument fetched from the GUI rather than bound from the event (a keypad's submitted
    // line) still has to be named in the signature the generated arm calls.
    return spec.argumentType === undefined ? '' : `text: ${spec.argumentType}`;
}

/** Every handler a design needs, in document order, without duplicates. */
export function requiredHandlers(document: DesignerDocument): string[] {
    const names: string[] = [];
    for (const widget of document.widgets) {
        for (const event of widget.events) {
            // An event the generated code answers itself (`navigate`) has no handler to write, and a stub for
            // it would be a function nothing calls.
            if (EVENT_SPECS[event].action !== undefined) {
                continue;
            }
            const name = handlerName(widget.id, event);
            if (!names.includes(name)) {
                names.push(name);
            }
        }
    }
    return names;
}

/**
 * The methods a project calls to write a text panel.
 *
 * One set per panel, named after its id, because the crate's mutators take a WidgetId the app has no business
 * holding: design.console_push_line("booting") is the whole story. The _owned variant copies the string into
 * the widget, which is how a line built at runtime reaches it on a board with no heap.
 *
 * No backticks anywhere in this text: it lives inside a JavaScript template literal.
 */
function textPanelMethodsFor(panels: readonly DesignerWidget[]): string {
    return panels
        .map((widget) => {
            const field = rustFieldName(widget.id);
            return `
    /// Replaces every entry of ${widget.id}. The entries are borrowed, so a static table costs no RAM.
    #[allow(dead_code)]
    pub fn ${field}_set_lines(&mut self, lines: &[&'static str]) {
        let _ = self.gui.borrow_mut().set_text_lines(self.widgets.${field}, lines);
    }

    /// Appends one entry to ${widget.id}.
    ///
    /// Answers false when the panel has no room left -- its storage is full, or the entry would not fit
    /// on the glass at the panel's own font -- and leaves it untouched, so a log answers "drop the oldest"
    /// with: if !design.${field}_push_line(text) { design.${field}_remove_line(0); }
    #[allow(dead_code)]
    pub fn ${field}_push_line(&mut self, line: &'static str) -> bool {
        self.gui.borrow_mut().push_text_line(self.widgets.${field}, line).is_ok()
    }

    /// Appends a line built at runtime: it is copied into the panel, so no heap is involved.
    #[allow(dead_code)]
    pub fn ${field}_push_line_owned(&mut self, line: &str) -> bool {
        self.gui.borrow_mut().push_text_line_owned(self.widgets.${field}, line).is_ok()
    }

    /// Removes one entry by index, oldest first: 0 is the oldest.
    #[allow(dead_code)]
    pub fn ${field}_remove_line(&mut self, index: usize) {
        let _ = self.gui.borrow_mut().remove_text_line(self.widgets.${field}, index);
    }

    /// How many entries the panel holds, whether or not they are all on the glass.
    #[allow(dead_code)]
    pub fn ${field}_line_count(&self) -> usize {
        self.gui.borrow().text_line_count(self.widgets.${field}).unwrap_or(0)
    }

    /// The face and the ink of ${widget.id}, for a design that changes them at runtime. The rect does not
    /// move: the text re-folds against the new font and re-stacks against its line height.
    #[allow(dead_code)]
    pub fn ${field}_set_text_style(&mut self, font: FontId, colour: Rgb565) {
        let mut gui = self.gui.borrow_mut();
        let _ = gui.set_widget_font(self.widgets.${field}, font);
        let _ = gui.set_widget_text_color(self.widgets.${field}, colour);
    }
`;
        })
        .join('');
}

/**
 * How a widget handle is reached from the design: the names a handle may not take.
 *
 * A widget called `render` would otherwise generate a method that hides `Designer::render`, and the failure
 * would be a confusing one (`render` called with no arguments). A clash falls back to `<id>_widget()`, which
 * the validator and the docs both name, so the app is never left guessing.
 */
const RESERVED_ACCESSOR_NAMES = new Set([
    'new',
    'gui',
    'gui_mut',
    'pointer',
    'pump',
    'is_dirty',
    'repaint',
    'render',
    'widgets',
    'show_view',
    'active_view',
    'set_wall_clock',
    'wall_clock',
    'has_wall_clock',
]);

/** One line of text copied out of a widget. Emitted only when a design can produce one. */
const WIDGET_TEXT_TYPE = `
/// One line of a widget's text, copied so it can outlive the borrow that read it.
///
/// Text is read through the design's RefCell, and a borrow guard is a temporary: a &str taken from a widget
/// dies with the statement that read it, so handing one to another widget is not possible. This is the same
/// fixed TEXT_LINE_BYTES the text panel stores, which also means copying a line around never needs a heap.
#[derive(Clone, Copy)]
pub struct WidgetText {
    bytes: [u8; TEXT_LINE_BYTES],
    len: u8,
}

#[allow(dead_code)]
impl WidgetText {
    pub const fn empty() -> Self {
        Self {
            bytes: [0; TEXT_LINE_BYTES],
            len: 0,
        }
    }

    /// Copies text, cut at the panel's own limit and never inside a character.
    pub fn of(text: &str) -> Self {
        let mut len = text.len().min(TEXT_LINE_BYTES);
        while len > 0 && !text.is_char_boundary(len) {
            len -= 1;
        }
        let mut bytes = [0u8; TEXT_LINE_BYTES];
        bytes[..len].copy_from_slice(&text.as_bytes()[..len]);
        Self {
            bytes,
            len: len as u8,
        }
    }

    pub fn as_str(&self) -> &str {
        core::str::from_utf8(&self.bytes[..self.len as usize]).unwrap_or("")
    }

    pub fn is_empty(&self) -> bool {
        self.len == 0
    }
}

impl core::ops::Deref for WidgetText {
    type Target = str;

    fn deref(&self) -> &str {
        self.as_str()
    }
}
`;

/** A handle to any widget: the setters the crate offers by id. */
const WIDGET_HANDLE = `
/// Any widget, by the name the design gave it.
///
/// A handle borrows the design, not the GUI, so several can be alive at once and the app never holds a
/// WidgetId of its own: design.title().set_text("Ready"), design.panel().set_background(Some(Rgb565::new(2, 4, 2))).
#[allow(dead_code)]
pub struct WidgetHandle<'a> {
    design: &'a Designer,
    id: WidgetId,
}

#[allow(dead_code)]
impl WidgetHandle<'_> {
    pub fn id(&self) -> WidgetId {
        self.id
    }

    /// The text of a label, button, toggle or checkbox. Borrowed for the life of the program, so nothing is
    /// copied: a line put together at runtime needs a text panel, not a label.
    pub fn set_text(&self, text: &'static str) {
        let _ = self.design.gui.borrow_mut().set_text(self.id, text);
    }

    /// Whether it is drawn, and whether it can be pointed at.
    pub fn set_visible(&self, visible: bool) {
        let _ = self.design.gui.borrow_mut().set_visible(self.id, visible);
    }

    /// Whether it answers the pointer at all -- a disabled button still draws, and does nothing.
    pub fn set_enabled(&self, enabled: bool) {
        let _ = self.design.gui.borrow_mut().set_enabled(self.id, enabled);
    }

    /// Moves and resizes it in one go, in the design's own pixels.
    pub fn set_rect(&self, rect: Rect) {
        let _ = self.design.gui.borrow_mut().set_widget_rect(self.id, rect);
    }

    pub fn set_position(&self, x: i32, y: i32) {
        let mut gui = self.design.gui.borrow_mut();
        let _ = gui.set_widget_x(self.id, x);
        let _ = gui.set_widget_y(self.id, y);
    }

    pub fn set_size(&self, width: u32, height: u32) {
        let mut gui = self.design.gui.borrow_mut();
        let _ = gui.set_widget_width(self.id, width);
        let _ = gui.set_widget_height(self.id, height);
    }

    pub fn set_opacity(&self, opacity: u8) {
        let _ = self.design.gui.borrow_mut().set_widget_opacity(self.id, opacity);
    }

    pub fn set_corner_radius(&self, radius: u8) {
        let _ = self.design.gui.borrow_mut().set_widget_corner_radius(self.id, radius);
    }

    pub fn set_accent(&self, colour: Rgb565) {
        let _ = self.design.gui.borrow_mut().set_widget_accent(self.id, colour);
    }

    pub fn set_text_colour(&self, colour: Rgb565) {
        let _ = self.design.gui.borrow_mut().set_widget_text_color(self.id, colour);
    }

    /// None makes it transparent again.
    pub fn set_background(&self, colour: Option<Rgb565>) {
        let _ = self.design.gui.borrow_mut().set_widget_background(self.id, colour);
    }

    /// The level the battery gauge shows, 0-100, and whether it is charging.
    ///
    /// A status bar is the widget this is meant for; the crate refuses any other. Feed it from the ADC
    /// reading at BATTERY_PIN, or from any source the app already has.
    pub fn set_battery(&self, percent: u8, charging: bool) {
        let _ = self
            .design
            .gui
            .borrow_mut()
            .set_status_bar_battery(self.id, percent, charging);
    }

    /// The free-text label on a status bar's left edge, replaced at run time.
    ///
    /// A status bar is the widget this is meant for; the crate refuses any other. The design's own label is
    /// what the bar shows until this is called, and the clock beside it is untouched: design.status_bar().set_status_bar_label("WiFi")
    /// works whether or not the bar draws a time. A line built at run time costs nothing on the heap and needs
    /// no lifetime: the crate copies it into the bar's own field. It is ASCII, truncated to what the field holds.
    pub fn set_status_bar_label(&self, label: &str) {
        let _ = self
            .design
            .gui
            .borrow_mut()
            .set_status_bar_label(self.id, label);
    }
}
`;

/** A handle to a text panel: the whole set of mutators the crate has for it. */
const TEXT_LINES_HANDLE = `
/// A text panel, by the name the design gave it.
///
/// The entries are folded and stacked by the widget, so nothing here has to know the font: design.log().add_line(line)
/// appends one, and the line under it moves down by the rows it took.
#[allow(dead_code)]
pub struct TextLinesHandle<'a> {
    design: &'a Designer,
    id: WidgetId,
}

#[allow(dead_code)]
impl TextLinesHandle<'_> {
    pub fn id(&self) -> WidgetId {
        self.id
    }

    /// Replaces every entry, from strings the program owns for its whole life: nothing is copied.
    pub fn set_lines(&self, lines: &[&'static str]) {
        let _ = self.design.gui.borrow_mut().set_text_lines(self.id, lines);
    }

    /// Adds one entry from such a string.
    pub fn add_line_static(&self, line: &'static str) -> bool {
        self.design
            .gui
            .borrow_mut()
            .push_text_line(self.id, line)
            .is_ok()
    }

    /// Adds one entry built while the program runs, copied into the panel so no heap is involved:
    /// design.log().add_line(design.keypad().text). False when the panel has no room for it.
    pub fn add_line(&self, line: WidgetText) -> bool {
        self.design
            .gui
            .borrow_mut()
            .push_text_line_owned(self.id, line.as_str())
            .is_ok()
    }

    /// Replaces one entry, by index.
    pub fn set_line_static(&self, index: usize, line: &'static str) {
        let _ = self
            .design
            .gui
            .borrow_mut()
            .set_text_line(self.id, index, line);
    }

    pub fn set_line(&self, index: usize, line: WidgetText) {
        let _ = self
            .design
            .gui
            .borrow_mut()
            .set_text_line_owned(self.id, index, line.as_str());
    }

    /// Inserts one entry at an index, moving the rest down. False when there is no room.
    pub fn insert_line(&self, index: usize, line: WidgetText) -> bool {
        self.design
            .gui
            .borrow_mut()
            .insert_text_line_owned(self.id, index, line.as_str())
            .is_ok()
    }

    /// Removes one entry by index, oldest first: remove_line(0) drops the oldest, keep the newest.
    pub fn remove_line(&self, index: usize) {
        let _ = self
            .design
            .gui
            .borrow_mut()
            .remove_text_line(self.id, index);
    }

    /// Empties the panel.
    pub fn clear(&self) {
        let _ = self.design.gui.borrow_mut().clear_text_lines(self.id);
    }

    /// One entry, copied out.
    pub fn line(&self, index: usize) -> Option<WidgetText> {
        let gui = self.design.gui.borrow();
        gui.text_line(self.id, index).map(WidgetText::of)
    }

    /// How many entries the panel holds, whether or not they are all on the glass.
    pub fn len(&self) -> usize {
        self.design
            .gui
            .borrow()
            .text_line_count(self.id)
            .unwrap_or(0)
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// The face and the ink. The rect does not move: the text re-folds against the new font and re-stacks
    /// against its line height.
    pub fn set_text_style(&self, font: FontId, colour: Rgb565) {
        let mut gui = self.design.gui.borrow_mut();
        let _ = gui.set_widget_font(self.id, font);
        let _ = gui.set_widget_text_color(self.id, colour);
    }
}
`;

/** A handle to a keypad, whose `text` is the line it last submitted. */
const KEYPAD_HANDLE = `
/// A keypad, by the name the design gave it.
///
/// text is a copy taken when the handle was made -- the line it last submitted, empty when nothing has been
/// submitted yet. The live line being typed belongs to the widget and is not readable while it is editable.
#[allow(dead_code)]
pub struct KeypadHandle<'a> {
    design: &'a Designer,
    id: WidgetId,
    pub text: WidgetText,
}

#[allow(dead_code)]
impl KeypadHandle<'_> {
    pub fn id(&self) -> WidgetId {
        self.id
    }

    /// Text, digits or symbols.
    pub fn mode(&self) -> Option<KeypadMode> {
        self.design.gui.borrow().keypad_mode(self.id)
    }

    /// Takes the line again: the field is a snapshot, and a design that reads it in two places should see
    /// the same one.
    pub fn refresh(&mut self) {
        let gui = self.design.gui.borrow();
        self.text = gui
            .keypad_submitted(self.id)
            .map(WidgetText::of)
            .unwrap_or_else(WidgetText::empty);
    }
}
`;

/** The accessor name for a widget, avoiding the methods the design already has. */
function accessorName(id: string): string {
    const name = rustFieldName(id);
    return RESERVED_ACCESSOR_NAMES.has(name) ? `${name}_widget` : name;
}

/**
 * The handles a design exposes, and the accessors that make them.
 *
 * Only the kinds a design actually contains are emitted, so a design added before this existed generates
 * byte for byte the file it generated before -- which is what keeps the goldens still.
 */
function handlesFor(document: DesignerDocument): { types: string; accessors: string } {
    const panels = document.widgets.filter((widget) => widget.tag === 'text_lines');
    const keypads = document.widgets.filter((widget) => widget.tag === 'keypad');
    const generic = document.widgets.filter((widget) => {
        if (widget.tag === 'text_lines' || widget.tag === 'keypad') {
            return false;
        }
        const spec = widgetSpec(widget.tag);
        // A shape the designer draws itself never reaches the markup, and a spacer has no id at all.
        return spec !== undefined && spec.native !== true && spec.addressable !== false;
    });

    let types = '';
    if (panels.length > 0 || keypads.length > 0) {
        types += WIDGET_TEXT_TYPE;
    }
    if (generic.length > 0) {
        types += WIDGET_HANDLE;
    }
    if (panels.length > 0) {
        types += TEXT_LINES_HANDLE;
    }
    if (keypads.length > 0) {
        types += KEYPAD_HANDLE;
    }

    const accessors: string[] = [];
    for (const widget of document.widgets) {
        const name = accessorName(widget.id);
        const field = rustFieldName(widget.id);
        if (widget.tag === 'text_lines') {
            accessors.push(`
    /// The text panel named ${widget.id}: design.${name}().add_line(text) appends an entry.
    #[allow(dead_code)]
    pub fn ${name}(&self) -> TextLinesHandle<'_> {
        TextLinesHandle {
            design: self,
            id: self.widgets.${field},
        }
    }
`);
        } else if (widget.tag === 'keypad') {
            accessors.push(`
    /// The keypad named ${widget.id}. Its text is the line it last submitted.
    #[allow(dead_code)]
    pub fn ${name}(&self) -> KeypadHandle<'_> {
        KeypadHandle {
            design: self,
            id: self.widgets.${field},
            text: self
                .gui
                .borrow()
                .keypad_submitted(self.widgets.${field})
                .map(WidgetText::of)
                .unwrap_or_else(WidgetText::empty),
        }
    }
`);
        } else {
            const spec = widgetSpec(widget.tag);
            if (spec === undefined || spec.native === true || spec.addressable === false) {
                continue;
            }
            accessors.push(`
    /// The ${widget.tag} named ${widget.id}.
    #[allow(dead_code)]
    pub fn ${name}(&self) -> WidgetHandle<'_> {
        WidgetHandle {
            design: self,
            id: self.widgets.${field},
        }
    }
`);
        }
    }

    return { types, accessors: accessors.join('') };
}

/**
 * The movement the code-behind attaches to a clock: one second on every attached face. *
 * The crate's clock holds a *time*, not a running clock, so the engine is here rather than in the
 * widget: it reads embassy's clock when the app paints, advances the widget by however many seconds
 * have passed, and the damage the widget reports is its own cell -- one hand moving is not a reason
 * to repaint a 480x320 panel.
 *
 * There is no `Timer` to await: `render` is called from the app's synchronous paint path, and the
 * project's main loop already asks `is_dirty()` every pass. Answering "yes" once a second is what
 * makes an untouched panel keep up with the time.
 */
function movementMethodsFor(
    document: DesignerDocument,
    clocks: readonly DesignerWidget[],
    statusBars: readonly DesignerWidget[],
): string {
    // A clock on another view is not on the glass, and moving it still damages its own rectangle -- which the
    // renderer then clears to the background and does not paint over, because the widget is hidden. That showed
    // up as black blocks appearing on the visible view once a second (bench, 2026-10-24), so the movement only
    // runs for a clock whose view is the one on show. A one-view design emits no guard at all, which is why the
    // goldens of a single-view project do not move.
    const guard = (widget: DesignerWidget, body: string, indent: string): string => {
        const views = designViews(document);
        if (views.length <= 1) {
            return body;
        }
        const variant = viewEnumName(widgetViewId(document, widget));
        return `${indent}if self.view == View::${variant} {\n${indent}    ${body.trim()}\n${indent}}`;
    };
    const advances = clocks
        .map((widget) =>
            guard(widget, `let _ = self.gui.borrow_mut().advance_clock(self.widgets.${rustFieldName(widget.id)});`, '            '),
        )
        .join('\n');
    // The same clocks, told the time a wall clock says rather than stepped by a count of ticks.
    const showsDated = clocks
        .map((widget) =>
            guard(
                widget,
                `let _ = self.gui.borrow_mut().set_clock_datetime(self.widgets.${rustFieldName(widget.id)}, year, month, day, hour, minute, second);`,
                '                    ',
            ),
        )
        .join('\n');
    const showsTime = clocks
        .map((widget) =>
            guard(
                widget,
                `let _ = self.gui.borrow_mut().set_clock_time(self.widgets.${rustFieldName(widget.id)}, hour, minute, second);`,
                '                    ',
            ),
        )
        .join('\n');
    // A status bar's clock is text, not hands: it takes the hour and minute the wall clock reports. A
    // bar is told the time in both hand-overs, because it has no calendar to show.
    const showsBarTime = statusBars
        .map((widget) =>
            guard(
                widget,
                `let _ = self.gui.borrow_mut().set_status_bar_time(self.widgets.${rustFieldName(widget.id)}, hour, minute);`,
                '            ',
            ),
        )
        .join('\n');
    return `
    /// The wall clock the movement follows: the local seconds of day, and the calendar day when
    /// the hand-over carried one. A legacy time-only hand-over has no day, and the clocks keep the
    /// date their design gave them.
    pub fn wall_clock(&self) -> Option<(Option<i64>, u8, u8, u8)> {
        let (anchor, days, start) = self.wall_base?;
        let seconds = start + anchor.elapsed().as_secs() as u32;
        let extra = i64::from(seconds / 86_400);
        let of_day = seconds % 86_400;
        Some((
            days.map(|days| days + extra),
            (of_day / 3600) as u8,
            ((of_day / 60) % 60) as u8,
            (of_day % 60) as u8,
        ))
    }

    /// Whether a wall clock has been handed over -- what a board with no RTC (or one that has not
    /// been told yet) answers \`false\` to. The app's to use; the movement asks wall_clock.
    #[allow(dead_code)]
    pub fn has_wall_clock(&self) -> bool {
        self.wall_base.is_some()
    }

    /// Whether a whole second has passed since the clocks were last advanced.
    ///
    /// A design nobody is touching only paints when something says it changed, so this is what keeps
    /// the panel awake: once a second, and not once a frame.
    fn clock_due(&self) -> bool {
        match self.last_tick {
            None => true,
            Some(last) => Instant::now().duration_since(last).as_secs() > 0,
        }
    }

    /// The movement: the wall clock when the board has one, the one-second timer otherwise.
    ///
    /// With a wall clock the hands are *set* to what it says, so nothing accumulates and nothing
    /// drifts; without one, a frame that took two seconds advances the hands by two, so a slow
    /// panel does not make the design's own time lose seconds either.
    fn tick_clocks(&mut self) {
        let shown = self.wall_clock();
        if let Some((days, hour, minute, second)) = shown {
            self.last_tick = Some(Instant::now());
            match days {
                Some(days) => {
                    let (year, month, day) = embedded_gui::widgets::clock::civil_from_days(days);
${showsDated}
                }
                None => {
${showsTime}
                }
            }
${showsBarTime}
            return;
        }
        let now = Instant::now();
        let last = match self.last_tick {
            None => {
                self.last_tick = Some(now);
                return;
            }
            Some(last) => last,
        };
        let elapsed = now.duration_since(last).as_secs();
        if elapsed == 0 {
            return;
        }
        self.last_tick = Some(last + Duration::from_secs(elapsed));
        for _ in 0..elapsed {
${advances}
        }
    }
`;
}

/**
 * The wall clock, emitted for every design whether or not one of its widgets shows the time.
 *
 * `main.rs` calls it whenever the console hands a time over, so it has to exist even in a design
 * with no clock: the hand-over is the firmware's, not any widget's.
 */
function wallMethodsFor(movement: boolean): string {
    const resume = movement ? '        self.last_tick = Some(now);\n' : '';
    return `
    /// Tells the design the local date and time. This is what the generated firmware calls when its
    /// RTC, a network answer or the host hands a full wall clock over.
    ///
    /// The anchor is kept rather than the time being counted, so a frame that took two seconds -- or
    /// a loop that was asleep -- cannot make the hands lose a second. Out-of-range fields are clamped
    /// rather than wrapped, the same rule the clock itself follows.
    pub fn set_wall_datetime(&mut self, year: u16, month: u8, day: u8, hour: u8, minute: u8, second: u8) {
        let now = Instant::now();
        let year = year.clamp(2000, 9999);
        let month = month.clamp(1, 12);
        let day = day.clamp(1, embedded_gui::widgets::clock::days_in_month(year, month));
        let days = embedded_gui::widgets::clock::days_from_civil(year as i64, month, day);
        let start = hour.min(23) as u32 * 3600 + minute.min(59) as u32 * 60 + second.min(59) as u32;
        self.wall_base = Some((now, Some(days), start % 86_400));
${resume}
    }

    /// The time-only hand-over an older project's main.rs still calls. The clocks keep the date
    /// their design gave them, because a time alone cannot say which day it belongs to.
    #[allow(dead_code)]
    pub fn set_wall_clock(&mut self, hour: u8, minute: u8, second: u8) {
        let now = Instant::now();
        let start = hour.min(23) as u32 * 3600 + minute.min(59) as u32 * 60 + second.min(59) as u32;
        self.wall_base = Some((now, None, start % 86_400));
${resume}
    }
`;
}

/**
 * The `match` arms one widget contributes to `pump`.
 *
 * Almost always one arm per event, calling the handler of that name. `navigate` is the exception: it borrows the
 * event the widget reports -- `Clicked` for a button, `ValueChanged` for a dropdown, `Submitted` for a keypad --
 * answers it with `show_view` instead of a handler call, and folds that event's own handler into the same arm, so
 * a widget can both switch view and run its own code. Two arms matching one variant would mean the second never
 * ran, which is why the borrowed one is left out of the loop below.
 */
function armsFor(widget: DesignerWidget, multiView: boolean): string[] {
    const field = rustFieldName(widget.id);
    const navigate = widget.events.find((event) => EVENT_SPECS[event].action !== undefined);
    // The event the switch is fired by: the crate has no navigation variant, so a navigate is the widget's own
    // event, answered by the generated code. Only when the widget navigates at all -- otherwise this would name
    // the event of an ordinary arm and then skip it.
    const trigger = navigate === undefined ? undefined : navigateTriggerFor(widget.tag);
    const arms: string[] = [];
    for (const event of widget.events) {
        const spec = EVENT_SPECS[event];
        if (spec.action !== undefined) {
            continue;
        }
        // The event the switch borrows is the arm below, not a second one on the same pattern.
        if (trigger !== undefined && event === trigger) {
            continue;
        }
        // An arm whose argument is read out of the GUI cannot be a one-liner any more: the borrow of the
        // cell has to outlive the handler call, so it gets a statement and a block of its own.
        if (spec.argument !== undefined) {
            // The argument expression is written against `self.gui` (`keypad_submitted(id)`); inside this
            // arm it reads through the borrow instead, which is why the receiver is renamed here.
            const call = handlerCall(widget, event).replaceAll('self.gui.', 'pad.');
            arms.push(
                `                UiEvent::${spec.pattern} if id == self.widgets.${field} => {\n` +
                '                    let pad = self.gui.borrow();\n' +
                `                    crate::ui_handlers::${call};\n` +
                '                },',
            );
            continue;
        }
        arms.push(
            `                UiEvent::${spec.pattern} if id == self.widgets.${field} => crate::ui_handlers::${handlerCall(widget, event)},`,
        );
    }
    const spec = navigate === undefined ? undefined : EVENT_SPECS[navigate];
    const target = widget.props[spec?.action?.targetProperty ?? ''];
    // No enum to name, or no destination chosen: the validator says so in the panel, and a project is not
    // left with code that could not compile.
    if (spec !== undefined && trigger !== undefined && multiView && typeof target === 'string' && target !== '') {
        // A widget can ask for both: the switch, and a handler of its own on the same event.
        const thenClick = widget.events.includes(trigger)
            ? `\n                    crate::ui_handlers::${handlerCall(widget, trigger)};`
            : '';
        arms.unshift(
            `                UiEvent::${EVENT_SPECS[trigger].pattern} if id == self.widgets.${field} => {\n` +
            `                    self.show_view(View::${viewEnumName(target)});${thenClick}\n` +
            '                }',
        );
    }
    return arms;
}

/** The call an event makes, with whatever the variant carries. */
function handlerCall(widget: DesignerWidget, event: DesignerEvent): string {
    const name = handlerName(widget.id, event);
    const spec = EVENT_SPECS[event];
    // `Scroll { id, delta }` binds `delta`, `TextInput { id, ch }` binds `ch`.
    if (spec.parameter !== undefined) {
        return `${name}(${spec.parameter.name})`;
    }
    // A keypad's Enter carries only the id, so the line is read back from the widget: submitting
    // clears the live line, which leaves the copy the widget keeps for exactly this call.
    if (spec.argument !== undefined) {
        return `${name}(${spec.argument})`;
    }
    return `${name}()`;
}

/**
 * Whether the design draws a clock.
 *
 * The main loop asks this before doing anything with time at all: a project whose design has no clock
 * has no face to set, so it should not spend a console receiver and an RTC on one. The answer travels
 * into the generated `ui.rs` as `HAS_CLOCK`, which is a `const` and therefore folded away at build time.
 */
export function designHasClock(document: DesignerDocument): boolean {
    return document.widgets.some(
        (widget) =>
            widget.tag === 'clock' ||
            (widget.tag === 'status_bar' && widget.props.show_clock !== false),
    );
}

/**
 * Whether the design draws a weather widget.
 *
 * The answer travels into the generated `ui.rs` as `HAS_WEATHER`, which is a `const` and folded away
 * at build time, so a design without one never joins the network again on its behalf.
 */
export function designHasWeather(document: DesignerDocument): boolean {
    return document.widgets.some((widget) => widget.tag === 'yr_weather');
}

/**
 * Whether the design reads a battery through an ADC pin.
 *
 * A status bar only asks the firmware for a battery reading when its gauge is shown *and* a pin was
 * chosen: a hidden gauge or an unset pin leaves the project with no ADC input at all.
 */
export function designHasBattery(document: DesignerDocument): boolean {
    return document.widgets.some(
        (widget) =>
            widget.tag === 'status_bar' &&
            widget.props.show_battery !== false &&
            String(widget.props.battery_pin ?? '') !== '',
    );
}

/**
 * The `View` enum a multi-view design gets.
 *
 * Variants come from the view ids (`viewEnumName`), because the app calls this from its own code and the file
 * it reads the name in should not teach a second naming scheme. No backticks in this text: it lives inside a
 * JavaScript template literal.
 */
function viewEnumOf(views: readonly DesignerView[], start: string): string {
    const variants = views.map((view) => `    ${viewEnumName(view.id)},`).join('\n');
    return `/// Which view the design is showing.
///
/// A view is a layer of this one screen, not a second screen: every widget is in the markup, and the ones
/// that are not on show are hidden. So a switch is a handful of flag writes -- no rebuild, no re-layout, and
/// no second node budget. The design starts on "${start}", and show_view changes it.
///
/// Every variant is public API the app names from its own code, so none of them is dead: a view with no
/// widgets yet has no generated switch that constructs it, and without this allow the compiler answers a new
/// empty view with "variant is never constructed".
#[allow(dead_code)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum View {
${variants}
}

`;
}

/**
 * `show_view` and `active_view` for a multi-view design.
 *
 * Each view's widgets are named in a loop of their own, so the runtime is told, per widget, whether it is on
 * show -- there is no table to keep in step with the design, and an empty view simply has no loop.
 */
function viewMethodsOf(document: DesignerDocument, views: readonly DesignerView[]): string {
    const loops = views
        .filter((view) => widgetsInView(document, view.id).length > 0)
        .map((view) => {
            const ids = widgetsInView(document, view.id)
                .map((widget) => `self.widgets.${rustFieldName(widget.id)}`)
                .join(', ');
            return `        for id in [${ids}] {
            let _ = self.gui_mut().set_visible(id, view == View::${viewEnumName(view.id)});
        }`;
        })
        .join('\n');
    return `
    /// Shows one view and hides every other.
    ///
    /// A view is a layer of the one screen: every widget is in the markup, and switching tells each of them
    /// whether it is on show. The runtime skips a hidden widget when it draws and when it looks for the widget
    /// under a finger, so nothing is rebuilt and the node budget does not double.
    #[allow(dead_code)]
    pub fn show_view(&mut self, view: View) {
${loops}
        self.view = view;
    }

    /// The view on show.
    #[allow(dead_code)]
    pub fn active_view(&self) -> View {
        self.view
    }
`;
}

/**
 * The battery curve the generated gauge reads: **measured cell voltage in millivolts against charge in
 * percent**, ascending in both columns.
 *
 * This is the table a single Li-ion cell was measured on: 2.75 V at empty and 4.20 V at full, with the flat
 * middle of the discharge curve (3.6-3.9 V holds nearly half the charge) where a straight line from empty to
 * full is most wrong. It replaces a linear 3.3-4.2 V guess, which read a full-looking gauge on a cell that
 * was already most of the way down.
 *
 * Kept here rather than in the emitted file's own literal so the data has one home: the emitter writes it into
 * `ui.rs` as `BATTERY_CURVE`, and the tests read this constant to pin both.
 */
export const BATTERY_CURVE: readonly (readonly [number, number])[] = [
    [2750, 0], [2900, 2], [3000, 4], [3100, 7], [3200, 10], [3300, 14],
    [3350, 17], [3400, 20], [3450, 24], [3500, 28], [3550, 32], [3600, 37],
    [3650, 42], [3700, 47], [3750, 52], [3800, 58], [3850, 64], [3900, 70],
    [3950, 76], [4000, 82], [4050, 87], [4100, 92], [4150, 97], [4200, 100],
];

/**
 * The `ui.rs` table for {@link BATTERY_CURVE}: six pairs to a line, so the curve reads as a curve rather than
 * as one very long literal.
 */
function batteryCurveRows(): string {
    const rows: string[] = [];
    for (let index = 0; index < BATTERY_CURVE.length; index += 6) {
        rows.push(
            `    ${BATTERY_CURVE.slice(index, index + 6)
                .map(([mv, percent]) => `(${mv}, ${percent})`)
                .join(', ')},`,
        );
    }
    return rows.join('\n');
}

/**
 * The generated Rust side: the markup's `include_gui!`, the budgets, and the plumbing `main.rs` drives.
 *
 * Two details are load-bearing. The node budget is the markup's own `NODE_COUNT` exactly -- every spare
 * slot costs 1,086 B in the static cell *and* 1,086 B in the constructor's frame, so headroom is margin
 * thrown away on a board whose main stack is only what RWDATA has left. And the first frame is a full render
 * while later frames are `render_dirty`: over a 24 MHz SPI link a full 480x320 repaint is a quarter of a
 * second, and honouring the damage rectangles is what makes dragging a finger affordable.
 */
export function emitUiRs(document: DesignerDocument, touch = true): string {
    // ---- views ---------------------------------------------------------------------------------
    // A design with one view emits none of this: a project made before views existed generates exactly the
    // file it generated before, which is also why the goldens do not move.
    const views = designViews(document);
    const multiView = views.length > 1;
    const arms = document.widgets.flatMap((widget) => armsFor(widget, multiView));
    const armText = arms.length === 0 ? '                // No widget in this design raises an event yet.' : arms.join('\n');
    // The `widgets` field is the app's handle to its own widgets, and a design that raises no event has
    // nothing in this file reading it — so the compiler calls it dead and a generated project builds with a
    // warning it did not ask for. Allowed only when there are no arms, so a design that does raise events
    // still hears about the handle if it really is unused (found by building a real project whose design had
    // no events at all, 2026-10-12).
    // The clocks whose movement is attached, in design order: a checkbox in the clock's properties
    // panel decides, and the design says so with a property the markup never carries (`designerOnly`
    // in the catalogue), because it is about the generated code rather than about the drawn face.
    const movingClocks = document.widgets.filter(
        (widget) => widget.tag === 'clock' && widget.props.movement === true,
    );
    // A status bar with a clock is updated from the same wall clock, so it starts the movement too.
    const statusBars = document.widgets.filter(
        (widget) => widget.tag === 'status_bar' && widget.props.show_clock !== false,
    );
    const batteryBars = document.widgets.filter(
        (widget) => widget.tag === 'status_bar' && widget.props.show_battery !== false,
    );
    const weatherWidgets = document.widgets.filter((widget) => widget.tag === 'yr_weather');
    // The main loop hands the forecast over as soon as the fetch task publishes one. Like set_battery,
    // the method exists even in a design without the widget, so main.rs keeps one shape.
    const weatherMethod = `    /// The forecast the weather widget shows, handed over by the fetch task.
${
    weatherWidgets.length === 0
        ? '    ///\n    /// This design has no weather widget, so it does nothing.\n'
        : ''
}    pub fn set_forecast(&mut self, forecast: WeatherForecast) {
${
    weatherWidgets.length === 0
        ? '        let _ = forecast;'
        : weatherWidgets
            .map(
                (widget) =>
                    `        let _ = self.gui.borrow_mut().set_forecast(self.widgets.${rustFieldName(widget.id)}, forecast);`,
            )
            .join('\n')
}
    }

`;
    // The firmware calls this once a second with the ADC result. It always exists -- like the wall clock's
    // setters -- so main.rs can be written once and a design that later gains a battery gauge needs no
    // hand edit. A design with no gauge has nothing to update.
    const batteryMethod = `    /// The level the battery gauge shows, 0-100, and whether it is charging.
${
    batteryBars.length === 0
        ? '    ///\n    /// This design has no battery gauge, so it does nothing.\n'
        : ''
}    pub fn set_battery(&mut self, percent: u8, charging: bool) {
${
    batteryBars.length === 0
        ? '        let _ = (percent, charging);'
        : batteryBars
            .map(
                (bar) =>
                    `        let _ = self.gui.borrow_mut().set_status_bar_battery(self.widgets.${rustFieldName(bar.id)}, percent, charging);`,
            )
            .join('\n')
}
    }

`;
    const movement = movingClocks.length > 0 || statusBars.length > 0;
    // `Instant` is always needed: the wall clock's anchor is one, whether or not the design shows a
    // clock. `Duration` is the stepping fallback's business alone.
    const movementImport = movement
        ? 'use embassy_time::{Duration, Instant};\n'
        : 'use embassy_time::Instant;\n';
    // The wall clock is a field of every design: `main.rs` hands the time over as soon as the board
    // is running, and a design with no clock in it still stores it (the app may add one later).
    const wallField =
        '    /// The wall clock the hands and the date block follow once the board has been told the\n' +
        '    /// time: the local seconds of day it was told, the calendar day when the hand-over\n' +
        '    /// carried one, and the instant it was told. `None` until then.\n' +
        '    #[allow(dead_code)]\n' +
        '    wall_base: Option<(Instant, Option<i64>, u32)>,\n';
    // The in-place constructor writes each field through a pointer instead of listing it in a `Self { … }`;
    // the three optional fields need the same conditionals as their field consts above, or a
    // single-view or clock-less design would not compile.
    const wallWrite = '            core::ptr::addr_of_mut!((*design).wall_base).write(None);\n';
    const movementField = movement
        ? '    /// When the clocks were last advanced. `None` until the first frame sets it.\n' +
        '    last_tick: Option<Instant>,\n'
        : '';
    const movementWrite = movement ? '            core::ptr::addr_of_mut!((*design).last_tick).write(None);\n' : '';
    // The extra sentence on `is_dirty` is there only in a design that has a movement: a project with
    // no clock generates exactly the file it generated before this existed.
    const isDirtyDoc = movement
        ? '    ///\n' +
        '    /// A clock whose movement is attached is due once a second has passed, which is what\n' +
        '    /// makes the hands move on a panel nobody is touching.\n'
        : '';
    const movementTick = movement ? '        self.tick_clocks();\n' : '';
    const isDirty = movement
        ? '        !self.gui.borrow().dirty_regions().is_empty() || self.clock_due()'
        : '        !self.gui.borrow().dirty_regions().is_empty()';
    const movementMethods = movement
        ? movementMethodsFor(document, movingClocks, statusBars)
        : '';
    // A design with a text panel gains the methods that write it: without them the app would have to reach
    // into the GUI context with a WidgetId of its own, which is exactly the plumbing this file exists to hide.
    const textPanels = document.widgets.filter((widget) => widget.tag === 'text_lines');
    const textPanelMethods = textPanels.length > 0 ? textPanelMethodsFor(textPanels) : '';
    // The handles behind design.log().add_line(design.keypad().text): one accessor per widget the design can
    // name, and a type per kind it actually contains.
    const handles = handlesFor(document);
    const wallMethods = wallMethodsFor(movement);

    const widgetsField =
        arms.length > 0
            ? '    pub widgets: '
            : '    // Nothing in this file reads it, because the design below raises no event — and the app\'s own\n' +
            '    // code may still drive the widgets by the names the design gave them.\n' +
            '    #[allow(dead_code)]\n' +
            '    pub widgets: ';

    // ---- views ---------------------------------------------------------------------------------
    const viewEnum = multiView ? viewEnumOf(views, startViewId(document)) : '';
    // The partial-repaint scratch buffer: a few rows of the widest canvas, so a dirty region is composed
    // in RAM and written in bands instead of being cleared on the glass and drawn again (which is what
    // made a clock's hands flicker over the date block). 4096 pixels is 8 KB; a wider damage rect simply
    // takes more bands.
    const damageScratch = Math.min(
        4096,
        Math.max(256, designCanvasSize(document.panelWidth, document.panelHeight, document.rotation).width * 4),
    );
    const viewField = multiView
        ? '    /// The view on show. `show_view` is what changes it.\n    view: View,\n'
        : '';
    const viewWrite = multiView
        ? `            core::ptr::addr_of_mut!((*design).view).write(View::${viewEnumName(startViewId(document))});\n`
        : '';
    // Hidden before the first frame, not after it: `new` builds the design, so this is the one moment a widget
    // of another view could paint itself. The ids are copied out of the widget struct as an array, which keeps
    // the borrow of `app.widgets` over before `gui` is borrowed mutably.
    const viewStartHide = views
        .filter((view) => view.id !== startViewId(document))
        .map((view) => {
            const ids = widgetsInView(document, view.id);
            if (ids.length === 0) {
                return '';
            }
            const list = ids.map((widget) => `app.widgets.${rustFieldName(widget.id)}`).join(', ');
            return `        for id in [${list}] {\n            let _ = gui.set_visible(id, false);\n        }\n`;
        })
        .join('');
    const viewMethods = multiView ? viewMethodsOf(document, views) : '';
    // The battery input, when the design's status bar names one. Constants rather than a field: the app has
    // to configure the ADC before the design exists, so the pin has to be readable at that moment.
    const batteryBar = designHasBattery(document)
        ? document.widgets.find(
            (widget) =>
                widget.tag === 'status_bar' &&
                widget.props.show_battery !== false &&
                String(widget.props.battery_pin ?? '') !== '',
        )
        : undefined;
    const batteryPin = batteryBar === undefined ? undefined : Number(batteryBar.props.battery_pin);
    const batteryScale = batteryBar === undefined ? 2 : Number(batteryBar.props.battery_scale ?? 2);

    return `// Grumpy's Rusty Platform -- the design's Rust side.
//
// Generated. The markup it compiles (${DESIGNER_FILES.markup}) is what the designer rewrites on every save,
// and the handlers it calls are declared in ${DESIGNER_FILES.handlers}, which is yours. There is nothing to
// edit here that the designer would not put back.
//
// ${UI_MARKER}

// Through embedded_graphics, not embedded_graphics_core: the project declares the former, which re-exports
// the latter's types, and naming the core crate directly does not resolve (found by building a generated
// project).
use core::cell::{Ref, RefCell, RefMut};
use embedded_graphics::draw_target::DrawTarget;
use embedded_graphics::pixelcolor::Rgb565;
use embedded_gui::prelude::*;
${movementImport}
/// The screen, compiled from the markup the designer writes.
mod design {
    use embedded_gui::prelude::*;
    embedded_gui::include_gui!("${DESIGNER_FILES.markup}");
}

pub use design::${PINNED_SCREEN_ID}Widgets;

/// Node budget: the markup's own widget count, exactly. A spare slot is not free -- it is 1,086 B in
/// DESIGNER_CELL (.bss, taken from the main task's stack) and 1,086 B in the constructor's frame.
pub const NODES: usize = design::${PINNED_SCREEN_ID}App::NODE_COUNT;
/// Whether the design draws a clock -- what decides whether the firmware keeps a time at all.
pub const HAS_CLOCK: bool = ${designHasClock(document)};
/// Whether the design draws a weather widget -- what decides whether the firmware joins Wi-Fi for it.
pub const HAS_WEATHER: bool = ${designHasWeather(document)};
/// The ADC input the status bar's battery gauge reads, when the design named one.
#[allow(dead_code)]
pub const BATTERY_PIN: Option<u8> = ${batteryPin === undefined ? 'None' : `Some(${batteryPin})`};
/// What multiplies the pin's voltage to give the battery's: 2 for a divider that halves it.
#[allow(dead_code)]
pub const BATTERY_SCALE: f32 = ${batteryScale.toFixed(2)};

/// The cell this gauge was calibrated on, as (voltage in millivolts, charge in percent), ascending.
///
/// A single Li-ion cell: 2.75 V is empty and 4.20 V is full, and between the measured points the gauge
/// interpolates rather than assuming a straight line from empty to full -- the middle of a Li-ion discharge
/// curve is nearly flat, so a straight line reads half full on a cell that is almost flat.
const BATTERY_CURVE: [(u16, u8); ${BATTERY_CURVE.length}] = [
${batteryCurveRows()}
];

/// A raw ADC sample as a battery percentage.
///
/// The sample is the pin's voltage on the ADC's 0-4095 scale, and BATTERY_SCALE turns it into the battery's
/// voltage (2 for a divider that halves it). The percentage is read off BATTERY_CURVE, interpolated between
/// the two measured points either side of it and clamped at the ends, so a cell below 2.75 V reads 0% rather
/// than a negative number. A different chemistry needs this curve changed rather than the gauge.
#[allow(dead_code)]
pub fn battery_percent(raw: u16) -> u8 {
    let pin_mv = f32::from(raw) * 3300.0 / 4095.0;
    battery_percent_at((pin_mv * BATTERY_SCALE) as i32)
}

/// BATTERY_CURVE's answer for a cell voltage in millivolts: linear between the measured points, clamped to
/// the first and last of them.
fn battery_percent_at(battery_mv: i32) -> u8 {
    if battery_mv <= i32::from(BATTERY_CURVE[0].0) {
        return BATTERY_CURVE[0].1;
    }
    for pair in BATTERY_CURVE.windows(2) {
        let (lo_mv, lo_percent) = pair[0];
        let (hi_mv, hi_percent) = pair[1];
        if battery_mv > i32::from(hi_mv) {
            continue;
        }
        let span_mv = i32::from(hi_mv) - i32::from(lo_mv);
        let span_percent = i32::from(hi_percent) - i32::from(lo_percent);
        let above = battery_mv - i32::from(lo_mv);
        // Half a step rounds up, in whole percent: the gauge has no digits to spend on a fraction.
        return (i32::from(lo_percent) + (above * span_percent + span_mv / 2) / span_mv) as u8;
    }
    BATTERY_CURVE[BATTERY_CURVE.len() - 1].1
}
/// Queued events and damage rectangles: what a finger produces between two frames.
///
/// Sixteen, not eight: a moving hand is damaged as four narrow pieces (hand_damage_regions), and the
/// second and minute hands can move in the same frame -- plus the date block on a midnight.
pub const EVENTS: usize = 16;
pub const DIRTY: usize = 16;

/// The pixels a partial repaint is composed in before it is flushed, in one band or several.
///
/// The damaged regions are rendered here (cleared to SCREEN_BACKGROUND first) and then written
/// contiguously, so the panel never shows the cleared region before its contents. That is what stops a
/// moving clock hand from making the date text blink as it crosses.
pub const DAMAGE_SCRATCH: usize = ${damageScratch};

/// What the panel is cleared to before the design is first painted.
///
/// The sketch does that clear (it owns the display), and a partial repaint has to agree with it:
/// the damaged regions are cleared to this same colour first, so a widget with no face of its own
/// -- a clock's hands are drawn straight onto the panel -- cannot leave its previous drawing behind
/// where nothing else repaints those pixels. Changing this means changing the clear in main.rs
/// to match. Spelled out as a raw value rather than Rgb565::BLACK: that constant comes from the
/// RgbColor trait, which this file does not pull in.
pub const SCREEN_BACKGROUND: Rgb565 = Rgb565::new(0, 0, 0);

${viewEnum}${handles.types}/// The screen, and the pointer state the widgets need to see a press and a release as a pair.
${touch ? '' : `///
/// A board with no touch controller cannot raise an event, so the pointer plumbing below is never called --
/// kept so that the same design compiles for both kinds of board rather than two shapes of this file.
#[allow(dead_code)]
`}pub struct Designer {
    /// The design's context, in a RefCell so a widget handle can hold the design rather than the GUI.
    ///
    /// That is what makes design.log().add_line(design.keypad().text) possible at all: two handles hold
    /// shared borrows of the design, and the mutation goes through this cell. What it cannot do is panic on
    /// a nested borrow -- the outer borrow checker refuses to hold a handle across anything taking the
    /// design mutably (render, pump), so the only borrows that can overlap are our own, and they do not.
    gui: RefCell<GuiContext<'static, NODES, EVENTS, DIRTY>>,
    /// The widget ids, named the way the design names them.
${widgetsField}${PINNED_SCREEN_ID}Widgets,
    down: bool,
    painted: bool,
    /// Where a partial repaint is composed before it is flushed (see DAMAGE_SCRATCH).
    damage_scratch: [Rgb565; DAMAGE_SCRATCH],
${wallField}${movementField}${viewField}}

${touch ? '' : '#[allow(dead_code)]\n'}impl Designer {
    /// Builds the screen straight into \`slot\` and hands back a reference to it.
    ///
    /// The design is tens of kilobytes -- a GuiContext of NODES-sized vectors plus the damage scratch.
    /// A constructor that *returns* it costs the caller a second copy of that on the stack, and on the
    /// ESP32 the main task's stack is only what RWDATA has left: at 29 widgets the two copies (72 KB)
    /// no longer fitted in 56 KB and the board panicked in esp_hal::init ("stack pointer out of range")
    /// before the backlight was on. Written through a pointer, only the GuiContext is on the stack.
    pub fn new_in_place(
        slot: &mut core::mem::MaybeUninit<Designer>,
        width: u32,
        height: u32,
    ) -> &mut Designer {
        let mut gui = GuiContext::new(Rect::new(0, 0, width, height));
        let app = design::${PINNED_SCREEN_ID}App::build(&mut gui).expect("the design fits its node budget");
${viewStartHide}        // SAFETY: \`slot\` is borrowed for the returned reference's lifetime and every field is
        // written exactly once below, before a reference to the Designer exists.
        let design = slot.as_mut_ptr();
        unsafe {
            core::ptr::addr_of_mut!((*design).gui).write(RefCell::new(gui));
            core::ptr::addr_of_mut!((*design).widgets).write(app.widgets);
            core::ptr::addr_of_mut!((*design).down).write(false);
            core::ptr::addr_of_mut!((*design).painted).write(false);
            core::ptr::addr_of_mut!((*design).damage_scratch).write([Rgb565::new(0, 0, 0); DAMAGE_SCRATCH]);
${wallWrite}${movementWrite}${viewWrite}            &mut *design
        }
    }

    /// The design's own context, for an app that drives a widget itself.
    ///
    /// Every named set_* method the crate has is reached through this, and so is the generic
    /// set_widget_property(id, key, value) -- addressed by the ids in widgets, for example
    /// gui_mut().set_widget_property(widgets.my_scale, PropertyKey::Value, PropertyValue::Float(8.4)).
    /// Without it a screen could be touched and painted but never told anything, which is what an app that
    /// animates a needle or a gauge needs.
    //
    // allow(dead_code) for the same reason as the widgets field: whether an app drives a widget itself is
    // the app's business, and the warning would otherwise appear in every project that does not. (No
    // backticks in this file's Rust template: they would end the JavaScript string it lives in.)
    #[allow(dead_code)]
    pub fn gui(&self) -> Ref<'_, GuiContext<'static, NODES, EVENTS, DIRTY>> {
        self.gui.borrow()
    }

    /// The same, mutably: the setters all take &mut self.
    ///
    /// A borrow, not a reference: the design keeps its context behind a RefCell so the widget handles below
    /// can hold the design and still write to it. The guard behaves like the reference it replaces -- it
    /// derefs to the context and is dropped at the end of the statement.
    #[allow(dead_code)]
    pub fn gui_mut(&mut self) -> RefMut<'_, GuiContext<'static, NODES, EVENTS, DIRTY>> {
        self.gui.borrow_mut()
    }

    /// A touch sample.
    ///
    /// Only the press and the release are sent as such: a widget acts on those, and a stream of presses would
    /// restart a press on every frame. While the finger stays down the moves are what let a slider follow it.
    pub fn pointer(&mut self, x: i32, y: i32, down: bool) {
        let event = if down != self.down {
            self.down = down;
            InputEvent::Pointer {
                x,
                y,
                state: if down { PointerState::Pressed } else { PointerState::Released },
                button: PointerButton::Primary,
            }
        } else if down {
            InputEvent::Pointer {
                x,
                y,
                state: PointerState::Moved,
                button: PointerButton::Primary,
            }
        } else {
            return;
        };
        let _ = self.gui.borrow_mut().handle_input(event);
    }

    /// Hands whatever the widgets raised to the code-behind.
    pub fn pump(&mut self) {
        loop {
            // Out of the loop condition and into a block of its own: a temporary borrow of the cell lives
            // until the end of the statement it is written in, so asking for the next event inside while-let
            // would keep the design borrowed for the whole body -- and the arms below borrow it again.
            let next = { self.gui.borrow_mut().pop_event() };
            let Some(event) = next else { break };
            match event {
${armText}
                _ => {}
            }
        }
    }
${viewMethods}
${batteryMethod}${weatherMethod}    /// True when something changed and the panel needs repainting.
${isDirtyDoc}    pub fn is_dirty(&self) -> bool {
${isDirty}
    }

    /// Paints the whole screen whatever the damage says.
    ///
    /// For the first frame and for anything that clears the panel underneath the design -- a completed
    /// calibration, or coming back from the calibration screen -- where honouring the damage rectangles would
    /// leave stale pixels behind.
    pub fn repaint<D>(&mut self, target: &mut D) -> Result<(), D::Error>
    where
        D: DrawTarget<Color = Rgb565>,
    {
        self.painted = false;
        self.render(target)
    }

    /// Paints what changed. The first frame is whole -- there is no damage to honour yet -- and every frame
    /// after it is only the regions that changed.
    pub fn render<D>(&mut self, target: &mut D) -> Result<(), D::Error>
    where
        D: DrawTarget<Color = Rgb565>,
    {
${movementTick}        let mut gui = self.gui.borrow_mut();
        let result = if self.painted {
            // A partial repaint is composed in the scratch buffer -- cleared to the colour the panel
            // started as -- and written once per band. Painting the damaged region on the glass in two
            // passes (clear, then draw) is what made a clock's date text blink as a hand crossed it
            // (bench, 2026-11-25); the old hand is still erased because the scratch starts from the
            // background, but the panel never shows the blank in between.
            gui.render_dirty_buffered_with(
                target,
                &mut self.damage_scratch,
                SCREEN_BACKGROUND,
            )
        } else {
            gui.render(target)
        };
        self.painted = true;
        gui.clear_dirty();
        result
    }
${wallMethods}${movementMethods}${textPanelMethods}${handles.accessors}}
`;
}

/**
 * The code-behind, written only if it is not there.
 *
 * A handler the user has already written is never touched. `pump` may therefore call a function whose body
 * the user has emptied or renamed *and* re-declared -- if they rename it, it is theirs to fix, and the
 * compile error names it exactly.
 */
export function emitHandlersRs(document: DesignerDocument, touch = true, log = ESP_LOG_MACRO): string {
    const names = requiredHandlers(document);
    const stubs = names.map((name) => {
        const event = document.widgets
            .flatMap((widget) => widget.events.map((candidate) => ({ widget, candidate })))
            .find((entry) => handlerName(entry.widget.id, entry.candidate) === name);
        const parameters = event === undefined ? '' : handlerParameters(event.candidate);
        // On a board with no touch controller nothing in the generated code can call these; the user still can,
        // from a timer or a sensor, so they are declared and the allowance says why they look unused.
        // A stub has to *use* its argument or a freshly generated project builds with an
        // `unused_variables` warning, which reads as broken: a submitted line is the one an
        // argument is ever handed over for.
        const usesArgument =
            EVENT_SPECS[event?.candidate ?? 'clicked'].argumentType !== undefined;
        const message = `\"design: ${name} fired${usesArgument ? ': {}' : ''}\"`;
        const forwarded = usesArgument ? ', text' : '';
        return `${touch ? '' : '#[allow(dead_code)]\n'}/// Raised by the design. Called from \`ui::Designer::pump\`.
pub fn ${name}(${parameters}) {
    ${log}(${message}${forwarded});
}`;
    });

    return `// The code behind your design's events -- yours to keep.
//
// The designer appends a stub here for each event it is asked for, and never rewrites what is already
// written. Rename the bodies, move them into modules, call them from anywhere: the only thing that has to
// stay is the name and the signature, because \`src/ui.rs\` calls them by name.
//
// ${HANDLERS_MARKER}

${stubs.join('\n\n')}
`;
}

/**
 * Adds a stub for every handler the design needs and the file does not declare.
 *
 * Appending rather than regenerating is what makes the file the user's: a handler they have already filled in
 * is found by name and left completely alone, and only the missing ones appear -- at the end, where they are
 * easy to find and out of the way of the code above them.
 */
export function appendHandlerStubs(
    existing: string,
    document: DesignerDocument,
    touch = true,
    log = ESP_LOG_MACRO,
): string {
    const missing: string[] = [];
    for (const name of requiredHandlers(document)) {
        // `pub fn name(` and `fn name(` both count: a user may have made a handler private on purpose.
        if (!new RegExp(`\\bfn\\s+${name}\\s*[(<]`).test(existing)) {
            missing.push(name);
        }
    }
    if (missing.length === 0) {
        return existing;
    }

    const stubs = missing.map((name) => {
        const entry = document.widgets
            .flatMap((widget) => widget.events.map((event) => ({ widget, event })))
            .find((candidate) => handlerName(candidate.widget.id, candidate.event) === name);
        const parameters = entry === undefined ? '' : handlerParameters(entry.event);
        return `${touch ? '' : '#[allow(dead_code)]\n'}/// Appended by the designer when the design asked for this event.
pub fn ${name}(${parameters}) {
    ${log}("design: ${name} fired");
}`;
    });
    const trimmed = existing.endsWith('\n') ? existing : `${existing}\n`;
    return `${trimmed}\n${stubs.join('\n\n')}\n`;
}

/**
 * The one line a stub body holds, which is what makes a block the designer's to remove.
 *
 * Written as a test rather than an equality on the whole block because the block also carries the doc comment
 * and, on a board with no touch controller, an `#[allow(dead_code)]`.
 */
function isUntouchedStub(body: string, name: string, log = ESP_LOG_MACRO): boolean {
    const lines = body
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '');
    return lines.length === 1 && lines[0] === `${log}("design: ${name} fired");`;
}

/**
 * Removes the stub of every handler the design no longer needs -- a widget that was deleted, an event that was
 * unticked.
 *
 * Only what the designer itself wrote is removed: a block whose body is still exactly the `log::info!` line
 * above. A handler that has been filled in, renamed, or moved into a module is the user's code, and deleting a
 * widget must not delete someone's work -- so those stay, and the compiler says what to do about them.
 */
export function pruneHandlerStubs(
    existing: string,
    document: DesignerDocument,
    log = ESP_LOG_MACRO,
): string {
    const wanted = new Set(requiredHandlers(document));
    // One block per handler: an optional `#[allow(dead_code)]`, the doc comment, the signature, and a body with
    // no braces of its own. A function whose body does have braces is one the user wrote, and it is returned
    // untouched -- the match stops early, which is why the body is non-greedy rather than counted.
    const block = /(?:#\[allow\(dead_code\)\]\n)?(?:\/\/\/[^\n]*\n)*pub fn (\w+)\s*\([^)]*\)\s*\{\n([\s\S]*?)\n\}\n?/g;
    return existing.replace(block, (matched, name: string, body: string) =>
        wanted.has(name) || !isUntouchedStub(body, name, log) ? matched : '',
    );
}

/**
 * The code-behind for a design: the stubs it needs, minus the ones it no longer does.
 *
 * One call so a caller cannot add without pruning -- which is what left a deleted widget's handler behind for
 * ever, and what made "the designer appends a stub for an event that has none" true of this module and false
 * of the extension, since nothing called it between the wizard and the next save.
 */
export function syncHandlerStubs(
    existing: string,
    document: DesignerDocument,
    touch = true,
    log = ESP_LOG_MACRO,
): string {
    return pruneHandlerStubs(appendHandlerStubs(existing, document, touch, log), document, log);
}

/**
 * Every widget the design places must be one the generated code can name.
 *
 * The spacer is the exception, and it raises no events, so nothing is dispatched to it. This exists because
 * the alternative -- a design that validates in the panel and fails in rustc -- is the kind of feedback loop
 * the designer is meant to remove.
 */
export function missingFromGeneratedCode(document: DesignerDocument): string[] {
    const problems: string[] = [];
    if (document.screenId !== PINNED_SCREEN_ID) {
        problems.push(
            `the screen id must stay "${PINNED_SCREEN_ID}" in a generated project: src/ui.rs names the ` +
            `generated types after it`,
        );
    }
    for (const widget of document.widgets) {
        const spec = widgetSpec(widget.tag);
        if (spec !== undefined && spec.addressable === false && widget.events.length > 0) {
            problems.push(`"${widget.id}": a ${spec.label.toLowerCase()} has no id in the generated code, so it cannot raise events`);
        }
        if (spec?.children !== undefined && widget.children === undefined) {
            problems.push(`"${widget.id}": a ${spec.label.toLowerCase()} needs a body`);
        }
    }
    return problems;
}

/** The starter design's children, so a hand-built document is never missing one. */
export function withStarterChildren(document: DesignerDocument): DesignerDocument {
    return {
        ...document,
        widgets: document.widgets.map((widget) => ({
            ...widget,
            children: widget.children ?? defaultChildren(widget.tag),
        })),
    };
}
