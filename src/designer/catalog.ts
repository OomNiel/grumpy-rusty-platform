/**
 * The widget catalogue the designer's Toolbox and property panel are built from.
 *
 * Where this comes from: `embedded-gui` 0.2.7 draws the panels, and `embedded-gui-codegen` 0.2.7 parses the
 * KDL the designer emits. This table was read off the parser, not off documentation -- the tag list is the
 * match arms of `parse_widget` in `embedded-gui-codegen-0.2.7/src/parser.rs`, every property name is a
 * `get_*_prop(node, "...")` call inside those arms, and every `defaultValue` is that call's own `unwrap_or`.
 * Getting them from the source matters more here than usual: a default that disagrees with the parser is not
 * a cosmetic difference, it is markup that builds to different pixels than the canvas showed.
 *
 * The tags that read child nodes (`dropdown`, `roller`, `carousel`, `table`, `icon`) carry a `children`
 * grammar. Two of them are not optional in practice: an `icon` with no `part` child fails codegen outright
 * (`parser.rs` returns `MissingAttribute`), and an `image` or `mesh` with no `src` does too, which is why
 * those properties are marked `required`.
 *
 * The aliases matter even though the designer always emits the canonical tag: the crate's serializer writes
 * whichever spelling it parsed, so a hand-edited `.kdl` may use either, and anything reading markup back has
 * to accept both.
 *
 * No `vscode` import and no `fs` import, so the t1 layer can test the catalogue as plain data.
 */

import { adcPinsForBoard, type AdcPinOption } from '../boards/adcPins';
import type { BoardProfile } from '../boards/types';
import { NAMED_STYLES, type StyleField } from './appearance';
import type { FontSupport } from './fonts';
import type { DesignerActionId } from './protocol';

/**
 * The date a freshly dropped Clock starts from: the day the designer was opened.
 *
 * The face is a design-time snapshot, exactly like `hour`, `minute` and `second` -- the board's RTC or
 * the host takes over at run time. Reading the machine's own date here means a new clock looks like
 * today's page rather than 1 January 2000, and it costs one `Date` built when the module loads.
 */
const TODAY = new Date();

/**
 * The kinds a property can take, which is what decides the editor the property panel shows.
 *
 * `font` is its own kind rather than a `text` or an `asset` field because a widget does not name a font
 * *file*: it names either a font the screen declared or one the crate ships. The panel therefore offers the
 * declared names and the built-ins together, and the emitter picks the route each one needs -- see
 * `src/designer/fonts.ts` for why they are not the same attribute.
 */
export type KdlPropertyKind =
    | 'text'
    | 'int'
    | 'float'
    | 'bool'
    | 'color'
    | 'enum'
    | 'asset'
    | 'font'
    | 'style';

export interface KdlProperty {
    /**
     * The `Style` field this property is written into, when the value does not travel as its own attribute but
     * is folded into the widget's `style` expression.
     *
     * A widget whose markup has no colour attribute of its own -- a label's text colour, a toggle's accent --
     * can still be given one, because the crate paints from the resolved `Style`: `style.text`, `style.accent`,
     * `style.background`, `style.border` and `style.corner_radius` are all `pub`. They have to be written into
     * the same expression that carries the base style and the font, since a widget can only have one `style`.
     *
     * The value is the field rather than a flag because the field is what the emitter has to name, and because
     * the canvas has to resolve the same overrides to stay WYSIWYG (see `src/designer/appearance.ts`).
     */
    viaStyle?: StyleField;
    /** The KDL attribute name, exactly as the parser reads it. */
    name: string;
    /**
     * The markup attribute, when it is not the property's own name.
     *
     * The panel calls the clock's date sizes *Weekday size*, *Month size* and *Day size*, and their design
     * fields are `weekday_size`, `month_size` and `day_size` -- but the crate's parser reads
     * `weekday_scale`, `month_scale` and `day_scale`, the same `_scale` spelling its hour numerals use. A
     * property's name is what the design JSON stores, so renaming these would drop the values of every
     * design already made; this map writes the name the parser knows without touching the stored shape.
     *
     * Found on the bench 2026-11-25: the canvas scaled the date text and the glass did not, because the
     * markup said `weekday_size=1.5` and the parser, meeting an attribute it does not know, kept its own 1.
     */
    attribute?: string;
    kind: KdlPropertyKind;
    /** What the property panel calls it. */
    label: string;
    /**
     * Properties that belong together, under one small heading in the Properties panel.
     *
     * The triangle's six vertex offsets are the reason this exists: they are one idea -- where the shape's
     * three points sit -- and six loose fields in a row would read as six unrelated numbers. The canvas
     * handles are the usual way to set them; the numbers are there to be exact, and to be editable without a
     * pointer.
     */
    group?: string;
    /** What a freshly dropped widget gets, so the markup is always complete enough to build. */
    defaultValue: string | number | boolean;
    min?: number;
    max?: number;
    options?: readonly string[];
    /**
     * Enumerated choices that depend on the project's board, such as a board's ADC pins.
     *
     * Kept separate from `options` because the value and the words on screen differ: a pin's value is its
     * number, while its label also says which ADC channel it is and what the board already uses it for.
     */
    boardOptions?: (boardId: string) => readonly AdcPinOption[];
    /** True when the parser errors without it, e.g. an image's `src`. */
    required?: boolean;
    /**
     * True when the value may be absent from a document, because the crate applies the same default.
     *
     * A triangle's six vertex offsets are the case: a design written before they existed -- or one hand-edited
     * to name only some of them -- is not an incomplete design, it is one using the crate's own default
     * triangle. The panel still writes them when the user drags a point, and `defaultProps` fills them in for
     * a widget dropped from the Toolbox, so a design the designer made always names all six.
     */
    optional?: boolean;
    /**
     * True when the property is the designer's own business and has no markup attribute at all.
     *
     * The clock's `movement` is the first: it decides whether the generated code-behind attaches a
     * one-second engine to the widget, which is a statement about the project rather than about the
     * face the crate draws. Writing it into the markup would put an attribute in `ui.kdl` that the
     * crate's parser ignores -- a silent lie about what the build depends on -- so the emitter skips
     * these properties and the generated `ui.rs` reads them from the design instead.
     */
    designerOnly?: boolean;
    /**
     * True when the property is still read but no longer offered.
     *
     * The checkbox's single `box_size` is the case: the box has a width and a height of its own now, and a
     * design written before that names `box_size`. Dropping it from the catalogue would turn every such design
     * into one with a property the validator does not know, so it stays -- accepted, emitted when it is
     * present, and left out of the panel and out of a newly dropped widget's defaults.
     */
    legacy?: boolean;
    /**
     * True when the parser reads the property but the generator throws it away.
     *
     * The shapes are why this exists. `embedded-gui-codegen` emits
     * `gui.add_panel(cells[i], Style::panel())` for a `rect` or a `circle` and mentions the shape's own
     * radius and stroke width only in a trailing comment, and a `line` becomes a `spacer`. So the canvas
     * must not paint a fill the board will not paint: a designer that shows a red rectangle over a
     * theme-coloured panel is lying about the one thing it exists to show.
     */
    ignoredByCodegen?: boolean;
}

/**
 * Which child grammar a widget's body uses, if any.
 *
 * `options` covers the `option "text"` children that dropdown, roller and carousel share; `table` is the
 * `headers "a" "b"` plus `row "1" "2"` pair; `parts` is the composite icon's `part src="..."`.
 */
export type ChildGrammar = 'options' | 'table' | 'parts' | 'lines';

/**
 * The events a widget can raise.
 *
 * These are the designer's names; `variant` in `EVENT_SPECS` is the `UiEvent` variant from
 * `embedded-gui-0.2.7/src/input.rs` that carries the same thing, so the dispatch loop the extension
 * generates cannot drift from the list the property panel offers.
 */
export type DesignerEvent =
    | 'clicked'
    | 'pressed'
    | 'released'
    | 'doubleClicked'
    | 'longPressed'
    | 'valueChanged'
    | 'scroll'
    | 'opened'
    | 'closed'
    | 'textInput'
    | 'submitted'
    | 'navigate';

export interface DesignerEventSpec {
    /** The `UiEvent` variant that carries it. */
    variant: string;
    /**
     * How the handler's argument is fetched from the GUI, when the event does not carry it.
     *
     * A keypad's Enter raises `Submitted(id)` and nothing else: the line it submitted is kept by
     * the widget (the live line is cleared), so the arm reads it back by id rather than binding a
     * payload the event does not have.
     */
    argument?: string;
    /** The type the argument has, for the handler's signature. */
    argumentType?: string;
    /**
     * How the variant is matched, with the widget id bound to `id`.
     *
     * Two variants are not newtypes: `Scroll` carries a delta and `TextInput` a character, so the match
     * pattern has fields rather than a single binding. Generated code that assumed `Variant(id)` everywhere
     * would fail to compile on exactly those two, which is the sort of thing worth writing down once.
     */
    pattern: string;
    /** Anything the variant carries besides the widget id. */
    parameter?: { name: string; type: string };
    /** What the handler is called, appended to `on_<widget>_`. */
    suffix: string;
    /**
     * An event the generated code handles itself, rather than handing it to the user's code-behind.
     *
     * `navigate` is the only one so far, and it is the reason views are usable without writing Rust: a widget
     * that switches to another view is a property of the design, so the extension writes the switch into
     * `Designer::pump` and no handler stub is created for it. `targetProperty` names the widget property that
     * carries where the switch goes -- `designerOnly`, because the crate has no attribute for it.
     *
     * `triggers` is what the action rides on, most natural first: a button is clicked, a dropdown is changed, a
     * keypad is submitted. Whichever of them the widget reports is the one that switches view -- the crate has
     * no navigation event of its own, so a navigate *is* the event it borrows. A widget that reports two of them
     * (a toggle is clicked *and* changed) uses the first listed, which is the one that matches the tap.
     */
    action?: { targetProperty: string; triggers: DesignerEvent[] };
}

/**
 * The event vocabulary, taken from `UiEvent` rather than invented.
 *
 * Only the variants naming a single widget are here: `FocusChanged` carries two ids and no widget of its
 * own, `Activate`/`Back` are navigation rather than a widget event, and `PointerPressed`/`PointerReleased`
 * are the raw touch phases whose `Pressed`/`Released` counterparts are what a widget reports.
 */
export const EVENT_SPECS: Record<DesignerEvent, DesignerEventSpec> = {
    clicked: { variant: 'Clicked', pattern: 'Clicked(id)', suffix: 'clicked' },
    pressed: { variant: 'Pressed', pattern: 'Pressed(id)', suffix: 'pressed' },
    released: { variant: 'Released', pattern: 'Released(id)', suffix: 'released' },
    doubleClicked: { variant: 'DoubleClicked', pattern: 'DoubleClicked(id)', suffix: 'double_clicked' },
    longPressed: { variant: 'LongPressed', pattern: 'LongPressed(id)', suffix: 'long_pressed' },
    valueChanged: { variant: 'ValueChanged', pattern: 'ValueChanged(id)', suffix: 'value_changed' },
    submitted: {
        variant: 'Submitted',
        pattern: 'Submitted(id)',
        suffix: 'submitted',
        // The line the keypad handed over, which is what a handler wants to act on.
        // An empty line rather than a panic: the arm only fires for a keypad, and a keypad with
        // nothing submitted has nothing to hand over.
        argument: 'self.gui.keypad_submitted(id).unwrap_or("")',
        argumentType: '&str',
    },
    scroll: {
        variant: 'Scroll',
        pattern: 'Scroll { id, delta }',
        suffix: 'scroll',
        parameter: { name: 'delta', type: 'i32' },
    },
    opened: { variant: 'Opened', pattern: 'Opened(id)', suffix: 'opened' },
    closed: { variant: 'Closed', pattern: 'Closed(id)', suffix: 'closed' },
    textInput: {
        variant: 'TextInput',
        pattern: 'TextInput { id, ch }',
        suffix: 'text_input',
        parameter: { name: 'ch', type: 'char' },
    },
    // A click that switches to another view of the same screen. It borrows the event the widget already reports --
    // `Clicked` for a button, `ValueChanged` for a dropdown, `Submitted` for a keypad -- because the crate has no
    // navigation variant of its own, and the emitter turns it into `self.show_view(...)` instead of a call into
    // `ui_handlers.rs`, so a design can move between views with no code at all.
    navigate: {
        variant: 'Clicked',
        pattern: 'Clicked(id)',
        suffix: 'navigate',
        action: { targetProperty: 'navigate_to', triggers: ['clicked', 'valueChanged', 'submitted'] },
    },
};

/** The order events are offered in, so the property panel and the golden markup stay stable. */
export const DESIGNER_EVENTS: DesignerEvent[] = [
    'clicked',
    'pressed',
    'released',
    'doubleClicked',
    'longPressed',
    'valueChanged',
    'scroll',
    'textInput',
    'opened',
    'closed',
    // A keypad's Enter. The line it submitted comes with the event rather than from a payload the
    // crate does not carry (see `EVENT_SPECS.submitted`).
    'submitted',
    // A click that switches view. Last because it is the only one that is about the design rather than about
    // what the widget reports, and it needs a second view to point at.
    'navigate',
];

/** Toolbox grouping. Purely presentational, but it keeps thirty tags navigable. */
export type KdlCategory = 'text' | 'input' | 'value' | 'container' | 'media' | 'shape';

export const CATEGORY_LABELS: Record<KdlCategory, string> = {
    text: 'Text',
    input: 'Input',
    value: 'Values and gauges',
    container: 'Containers',
    media: 'Media and 3D',
    shape: 'Shapes',
};

export interface KdlWidgetSpec {
    /** The tag the designer emits. */
    tag: string;
    /** Spellings the parser accepts for the same widget. */
    aliases: readonly string[];
    label: string;
    category: KdlCategory;
    /** What a dropped widget measures before the user resizes it. */
    defaultSize: { width: number; height: number };
    /** The child grammar, when the parser reads one. */
    children?: ChildGrammar;
    /** True when the parser rejects the widget with no children, which only the composite icon does. */
    requiresChildren?: boolean;
    /**
     * True when the widget survives codegen with an id, so firmware can name it.
     *
     * Only the spacer is not addressable: `parse_widget` builds `WidgetDef::Spacer` with no id at all, so
     * the generated `Widgets` struct has no field for it and `absolute_rect` can never be asked about it.
     * It still occupies its cells and still draws nothing, which is what a spacer is for -- but anything
     * expecting to look it up by id, events included, has to know it cannot be found.
     */
    addressable?: boolean;
    /**
     * What the widget actually draws on the board, which is not always what its properties suggest.
     *
     * `widget` is the honest case: the parser's properties reach the emitted widget. `panel` means the
     * generator emits a theme-styled panel regardless of the shape's own colours. `nothing` means the tag
     * reserves its space and paints none of it. `circle`/`rectangle`/`line`/`triangle`/`path` mean the
     * designer paints the shape on the canvas for editing *and* the board renders the same primitive from the
     * cell rect (the designer prop names are mapped onto the codegen's attributes, and a path becomes a
     * `rusty-gui-widgets::VectorPath`). Measured from `emitter.rs`, not assumed.
     */
    draws?: 'widget' | 'panel' | 'nothing' | 'circle' | 'rectangle' | 'line' | 'triangle' | 'path';
    /**
     * True when this is a designer-native widget: the canvas paints it, but it is not emitted as KDL for the
     * crate, because there is no crate builder for it yet. The generated project still builds; the widget
     * simply does not reach the board until a widgets crate provides one.
     *
     * A `circle`, `rectangle`, `line` and `triangle` are no longer native: the `rusty-gui-widgets` crate
     * renders them from the cell rect, so the designer both paints them for editing and emits markup the
     * board draws. The flag now covers widgets that genuinely have no crate rendering at all.
     */
    native?: boolean;
    /** A caveat the properties panel shows, for tags whose behaviour is not obvious from their properties. */
    note?: string;
    /**
     * How this widget can be given a font, when it can: the crate reads a declared `font="name"` for labels
     * and carousels, and a `style` expression for labels, buttons, tables and carousels. Omitted when the
     * widget is drawn wholly from the theme and neither route reaches it, which the properties panel then
     * simply does not offer.
     */
    fontSupport?: FontSupport;
    /**
     * Why this tag cannot be used at all, when it cannot.
     *
     * Not a caveat about its looks -- that is `note` -- but a defect that makes the widget's generated code fail
     * to build. The catalogue still documents these tags, because they are part of the crate, but the Toolbox
     * does not offer them and validation refuses a design that contains one: a designer whose canvas promises
     * something the toolchain cannot produce is worse than one with fewer controls.
     *
     * The text is the reason, and it is shown to the user. See `NOTES.md` §100 for the evidence.
     */
    unavailable?: string;
    /**
     * The board kinds this widget is offered on; absent means every board.
     *
     * The weather widget fetches its forecast over HTTPS on the board, which needs the Wi-Fi radio and the
     * heap allocator the TLS client runs on. The ESP32 family has both; the RP boards carry the radio but no
     * allocator, so the widget is ESP-only. On any other board the Toolbox lists it greyed out with the
     * reason -- the same treatment `unavailable` gets -- and validation refuses a design that contains one,
     * so a board switched after the widget was placed cannot strand it.
     */
    boardKinds?: readonly BoardProfile['kind'][];
    props: readonly KdlProperty[];
    events: readonly DesignerEvent[];
    /**
     * Buttons the properties panel offers below the properties, for a widget that has something to *do*
     * rather than something to set.
     *
     * A widget's panes are its properties, so an action has to be declared here or the panel has no way
     * to know it exists; the panel draws one button per entry and sends the id to the extension, which
     * is where the work happens. Only the clock has one so far: it is the widget whose subject -- the
     * time -- lives on the board rather than in the design.
     */
    actions?: readonly WidgetAction[];
}

/** One button in a widget's pane: a label, the id the extension acts on, and why it is there. */
export interface WidgetAction {
    id: DesignerActionId;
    label: string;
    /** Shown as the button's tooltip, which is where the "only works with a board attached" caveat goes. */
    help?: string;
}

/**
 * The defect that makes a tag's generated code fail to build, quoted from the compiler.
 *
 * `embedded-gui-codegen` 0.2.7 and `embedded-gui` 0.2.7 do not agree with one another for ten of the tags it
 * parses: the emitter calls builder methods the runtime does not have, passes the wrong number or type of
 * arguments, or names types it never brings into scope. Each of those is a `cargo build` failure inside the
 * `include_gui!` macro, with no markup that can avoid it -- the call is written by the crate, not by us.
 *
 * Written once here because the ten vary only in which method and which error, and because the day the crate is
 * fixed all ten are deleted together.
 */
/**
 * The crate's named base styles, for the widgets whose emitter honours one.
 *
 * A closed set rather than a text box, because the resolver passes an unknown name through **verbatim as Rust**:
 * a typo would not be ignored, it would be compiled. See `./appearance` for what each name resolves to.
 */
const STYLE_PROPERTY: KdlProperty = {
    name: 'style',
    kind: 'style',
    label: 'Style',
    defaultValue: '',
    options: NAMED_STYLES.map((style) => style.id),
};

/**
 * The colour of a widget's text, for a widget the markup gives no colour attribute.
 *
 * Only offered where a style expression reaches the widget: the crate reads no colour property for a label, so
 * this is the one route to it, and it is the same route the font and base style take.
 */
const TEXT_COLOUR_PROPERTY: KdlProperty = {
    name: 'text_color',
    kind: 'color',
    label: 'Text colour',
    defaultValue: '',
    viaStyle: 'text',
};

/**
 * The surface a widget is painted on: its background, its border and its corners.
 *
 * These are `style.background`, `style.border` and `style.corner_radius`, which the crate's `Block` paints for
 * every widget it draws a block for -- so they reach the board for a tag whose markup has no colour attribute
 * of its own. A border *colour* is what asks for a border: the plain base style has a width of zero, so a
 * design that picked only a width would see nothing (see `resolveStyleValues`).
 */
const APPEARANCE_BLOCK: KdlProperty[] = [
    { name: 'bg', kind: 'color', label: 'Background', defaultValue: '', viaStyle: 'background' },
    { name: 'border_color', kind: 'color', label: 'Border colour', defaultValue: '', viaStyle: 'border' },
    {
        name: 'border_width',
        kind: 'int',
        label: 'Border width',
        defaultValue: 0,
        min: 0,
        max: 16,
        viaStyle: 'borderWidth',
    },
    {
        name: 'corner_radius',
        kind: 'int',
        label: 'Corner radius',
        defaultValue: 0,
        min: 0,
        max: 64,
        viaStyle: 'radius',
    },
];

/** The colour the widget's own contents are drawn in: a progress bar's fill, a slider's knob. */
const APPEARANCE_FILL: KdlProperty = {
    name: 'fg',
    kind: 'color',
    label: 'Fill',
    defaultValue: '',
    viaStyle: 'foreground',
};

/** The colour the crate calls the accent: a toggle that is on, a checkbox that is ticked, a chosen row. */
const APPEARANCE_ACCENT: KdlProperty = {
    name: 'accent',
    kind: 'color',
    label: 'Accent',
    defaultValue: '',
    viaStyle: 'accent',
};

/**
 * The colour pairs a clickable widget carries, with the parser's own defaults where it has none.
 *
 * The label has a colour per state as well as the block: `text_color` is the label at rest, and the three
 * `*_text` fields are what the parser's `pressed_text`/`disabled_text`/`focused_text` attributes set. Their
 * defaults are the faces the crate draws when the attribute is absent -- white for pressed and focused, and
 * the dim `Rgb565::new(12, 18, 18)` the disabled state is built with (`#604890` reduced to 5/6/5) -- so a
 * design that never touches them renders exactly what it did before they existed.
 *
 * The three are **optional** for the same reason: a design written before they existed names none of them,
 * and a required property would refuse every such design instead of letting the crate's default stand.
 */
const CLICKABLE_COLOURS: KdlProperty[] = [
    { name: 'bg', kind: 'color', label: 'Background', defaultValue: '#3a6ea5' },
    { name: 'fg', kind: 'color', label: 'Foreground', defaultValue: '#f0f0f0' },
    { name: 'text_color', kind: 'color', label: 'Label colour', defaultValue: '#ffffff' },
    { name: 'pressed_bg', kind: 'color', label: 'Pressed background', defaultValue: '#2a5a8a' },
    { name: 'pressed_fg', kind: 'color', label: 'Pressed foreground', defaultValue: '#ffffff' },
    {
        name: 'pressed_text',
        kind: 'color',
        label: 'Pressed label colour',
        defaultValue: '#ffffff',
        optional: true,
    },
    { name: 'disabled_bg', kind: 'color', label: 'Disabled background', defaultValue: '#303030' },
    { name: 'disabled_fg', kind: 'color', label: 'Disabled foreground', defaultValue: '#808080' },
    {
        name: 'disabled_text',
        kind: 'color',
        label: 'Disabled label colour',
        defaultValue: '#604890',
        optional: true,
    },
    { name: 'focused_bg', kind: 'color', label: 'Focused background', defaultValue: '#4a7eb5' },
    { name: 'focused_fg', kind: 'color', label: 'Focused foreground', defaultValue: '#ffffff' },
    {
        name: 'focused_text',
        kind: 'color',
        label: 'Focused label colour',
        defaultValue: '#ffffff',
        optional: true,
    },
    { name: 'border_color', kind: 'color', label: 'Border', defaultValue: '#101010' },
    { name: 'corner_radius', kind: 'int', label: 'Corner radius', defaultValue: 4, min: 0, max: 64 },
];

/**
 * Where a click sends the design, for a widget that raises `navigate`.
 *
 * The designer's own property, never a markup attribute: the crate has nothing that switches views, so the
 * extension writes the switch into the generated `pump` (see `EVENT_SPECS.navigate`). A text value rather than
 * a closed list because the legal answers are the design's own view ids, which change as views are added --
 * and both the panel and the validator read them from the document rather than from this catalogue.
 */
const NAVIGATE_PROPERTY: KdlProperty = {
    name: 'navigate_to',
    kind: 'text',
    label: 'Goes to view',
    defaultValue: '',
    designerOnly: true,
    optional: true,
};

/** The option list a dropdown, roller or carousel starts with. */
export const DEFAULT_OPTIONS: readonly string[] = ['One', 'Two', 'Three'];

/** The entries a dropped text panel starts with. */
export const DEFAULT_TEXT_LINES: readonly string[] = ['First entry', 'Second entry'];

/**
 * How many entries a text panel can hold.
 *
 * Mirrors `TEXT_LINES_CAPACITY` in the crate (`crates/embedded-gui/src/widgets/mod.rs`), which is a compile-time
 * bound on an inline array -- there is no heap to grow into, so an entry past this one would be dropped in
 * silence by the builder. The validator refuses it here instead, while the design is on screen, and a test
 * keeps the two numbers equal. A log is not limited by this: it deletes the oldest entry as it adds a new one.
 */
export const TEXT_LINES_MAX = 8;

/** The table a dropped table starts as. */
export const DEFAULT_TABLE_HEADERS: readonly string[] = ['Name', 'Value'];
export const DEFAULT_TABLE_ROWS: readonly (readonly string[])[] = [['A', '1'],
['B', '2'],
];

/**
 * The thirty tags the parser accepts, with the properties and defaults it reads for each.
 *
 * Ordered by category and then by how likely a hand reaches for it, because that is the order the Toolbox
 * lists them in.
 */
/**
 * The heading the triangle's six vertex offsets share in the Properties panel.
 *
 * The unit is in the heading rather than in each of six labels, so the numbers read as a set of coordinates
 * ("Point 1 X" out of 1000) instead of as six magic values that happen to stop at a thousand.
 */
const TRIANGLE_POINTS_LABEL = 'Points (of 1000 across its box)';

export const KDL_WIDGETS: readonly KdlWidgetSpec[] = [
    {
        tag: 'label',
        aliases: ['banner'],
        label: 'Label',
        category: 'text',
        defaultSize: { width: 96, height: 24 },
        props: [
            { name: 'text', kind: 'text', label: 'Text', defaultValue: 'Label' },
            { name: 'font', kind: 'font', label: 'Font', defaultValue: '' },
            STYLE_PROPERTY,
            TEXT_COLOUR_PROPERTY,
        ],
        fontSupport: 'both',
        events: [],
    },
    {
        tag: 'text_lines',
        aliases: [],
        label: 'Text panel',
        category: 'text',
        defaultSize: { width: 160, height: 96 },
        children: 'lines',
        note:
            'A read-only panel whose entries fold to its width: an entry too long for a row continues on '
            + 'the next, and the entry under it moves down by the rows it took. Code addresses the entries '
            + 'by index, so a log drops its oldest with remove_text_line(id, 0) rather than rewriting the '
            + 'whole panel. The entries here are what the design starts with; a project with no code that '
            + 'writes them shows exactly these.',
        props: [
            { name: 'gap', kind: 'int', label: 'Gap between entries', defaultValue: 2, min: 0, max: 32 },
            { name: 'font', kind: 'font', label: 'Font', defaultValue: '' },
            STYLE_PROPERTY,
            TEXT_COLOUR_PROPERTY,
        ],
        fontSupport: 'both',
        events: [],
    },
    {
        tag: 'button',
        aliases: [],
        label: 'Button',
        category: 'input',
        defaultSize: { width: 96, height: 32 },
        note:
            'The background colours reach the widget but are painted over: the crate\'s default button ' +
            'style carries a vertical gradient that no markup attribute can clear, so the visible fill ' +
            'comes from the theme. Measured in the simulator, not assumed.',
        props: [
            { name: 'text', kind: 'text', label: 'Text', defaultValue: 'Button' },
            { name: 'font', kind: 'font', label: 'Font', defaultValue: '' },
            STYLE_PROPERTY,
            ...CLICKABLE_COLOURS,
            NAVIGATE_PROPERTY,
        ],
        fontSupport: 'style',
        events: ['clicked', 'pressed', 'released', 'doubleClicked', 'longPressed'],
    },
    {
        tag: 'toggle',
        aliases: [],
        label: 'Toggle',
        category: 'input',
        defaultSize: { width: 64, height: 28 },
        note:
            'A switch, drawn from its own colours. Its border is the widget\'s frame; the track itself has no ' +
            'outline in the crate.',
        props: [
            { name: 'label', kind: 'text', label: 'Label', defaultValue: 'Toggle' },
            { name: 'font', kind: 'font', label: 'Font', defaultValue: '' },
            { name: 'checked', kind: 'bool', label: 'Checked', defaultValue: false },
            APPEARANCE_ACCENT,
            // The track's colour while the switch is off. The crate hard-coded a near-black literal here, which
            // is why an off toggle is hard to see on a dark panel; the runtime fork reads this instead.
            // `#392852` is the crate's own off-track literal (`Rgb565::new(7, 10, 10)`) written as the
            // `#rrggbb` this field takes: the 5/6/5 reduction of it is exactly (7, 10, 10) again, so a design
            // that never touches this field renders the colour the crate always used.
            { name: 'off_color', kind: 'color', label: 'Off track', defaultValue: '#392852' },
            // The switch itself, as opposed to the frame `border_color` draws. A width of one by default, so
            // naming a colour is enough to see it; the runtime draws nothing while the colour is unset.
            { name: 'track_border', kind: 'color', label: 'Track outline', defaultValue: '' },
            {
                name: 'track_border_width',
                kind: 'int',
                label: 'Track outline width',
                defaultValue: 1,
                min: 0,
                max: 8,
            },
            ...APPEARANCE_BLOCK,
            TEXT_COLOUR_PROPERTY,
            NAVIGATE_PROPERTY,
        ],
        fontSupport: 'style',
        events: ['valueChanged', 'clicked'],
    },
    {
        tag: 'checkbox',
        aliases: [],
        label: 'Checkbox',
        category: 'input',
        defaultSize: { width: 96, height: 24 },
        fontSupport: 'style',
        note:
            'A tick box and a label, and the label can go on any of the box\'s four sides. The box is eight '
            + 'pixels unless a size is named here -- the crate capped it at the row height, which is why it '
            + 'looked lost in anything taller. The tick scales with the box.',
        props: [
            { name: 'label', kind: 'text', label: 'Label', defaultValue: 'Checkbox' },
            { name: 'checked', kind: 'bool', label: 'Checked', defaultValue: false },
            // Both zero means the crate's own rule rather than a size, exactly as the single `box_size` did.
            { name: 'box_width', kind: 'int', label: 'Box width', defaultValue: 0, min: 0, max: 64 },
            { name: 'box_height', kind: 'int', label: 'Box height', defaultValue: 0, min: 0, max: 64 },
            {
                name: 'label_position',
                kind: 'enum',
                label: 'Label side',
                defaultValue: 'right',
                options: ['left', 'right', 'top', 'bottom'],
            },
            // Only the crate's own fonts reach a checkbox: it is not a label or a carousel, so the `font`
            // attribute is not read for it. That is what `fontSupport: 'style'` says, and the validator uses it
            // to refuse a declared font rather than let the emitter drop it in silence.
            { name: 'font', kind: 'font', label: 'Label font', defaultValue: '' },
            { name: 'box_color', kind: 'color', label: 'Box colour', defaultValue: '' },
            // Superseded by the two sizes above: a design written before the box had a width and a height of
            // its own names this, and it still sets both. Kept, not offered.
            {
                name: 'box_size',
                kind: 'int',
                label: 'Box size (superseded)',
                defaultValue: 0,
                min: 0,
                max: 64,
                legacy: true,
                // The crate defaults it, so a design that does not name it -- every design dropped after this
                // change -- is complete rather than missing a property.
                optional: true,
            },
            APPEARANCE_ACCENT,
            ...APPEARANCE_BLOCK,
            TEXT_COLOUR_PROPERTY,
            NAVIGATE_PROPERTY,
        ],
        events: ['valueChanged', 'clicked'],
    },
    {
        tag: 'slider',
        aliases: [],
        label: 'Slider',
        category: 'input',
        note:
            'A track with a grip. The track is the widget\'s text colour and the grip its accent. The grip fills ' +
            'the height between the borders and is `Grip width` pixels wide, so it can be a thin bar or a ' +
            'handle that can be seen from across the room.',
        defaultSize: { width: 160, height: 28 },
        props: [
            // Floats, because the crate's slider is a float widget and its value is what it reports back:
            // whole numbers only was a limit of the markup, not of the widget.
            { name: 'min', kind: 'float', label: 'Minimum', defaultValue: 0 },
            { name: 'max', kind: 'float', label: 'Maximum', defaultValue: 100 },
            { name: 'value', kind: 'float', label: 'Value', defaultValue: 0 },
            // The grip's height is not a property: it is the block's inner height, so the grip always fills the
            // space between the top and bottom borders. Only the width needed a field -- the crate drew a fixed
            // three-pixel block, which is why the grip was a speck in anything taller than a line of text.
            { name: 'knob_width', kind: 'int', label: 'Grip width', defaultValue: 8, min: 1, max: 64 },
            TEXT_COLOUR_PROPERTY,
            APPEARANCE_ACCENT,
            ...APPEARANCE_BLOCK,
        ],
        events: ['valueChanged', 'pressed', 'released'],
    },
    {
        tag: 'dropdown',
        aliases: [],
        label: 'Dropdown',
        category: 'input',
        defaultSize: { width: 120, height: 28 },
        children: 'options',
        props: [
            { name: 'selected', kind: 'int', label: 'Selected index', defaultValue: 0, min: 0 },
            { name: 'font', kind: 'font', label: 'Font', defaultValue: '' },
            // The selected item and the popup rows share one alignment. Upstream left-aligned both, which is
            // what a design that names nothing keeps.
            {
                name: 'align',
                kind: 'enum',
                label: 'Text alignment',
                defaultValue: 'left',
                options: ['left', 'middle', 'right'],
            },
        ],
        // The dropdown's style used to be dropped by the emitter, which hard-coded `Style::panel()` and
        // discarded the one the markup carried -- so there was no route to a font at all. It is carried now.
        fontSupport: 'style',
        events: ['valueChanged'],
    },
    {
        tag: 'roller',
        aliases: [],
        label: 'Roller',
        category: 'input',
        defaultSize: { width: 80, height: 80 },
        children: 'options',
        props: [
            { name: 'selected', kind: 'int', label: 'Selected index', defaultValue: 0, min: 0 },
            // Both gestures exist in the crate; which one this roller uses is the design's choice. `flick` is
            // the default, so a design written before this property existed keeps the behaviour it had.
            {
                name: 'selection',
                kind: 'enum',
                label: 'Selection',
                defaultValue: 'flick',
                options: ['flick', 'touch'],
            },
            { name: 'font', kind: 'font', label: 'Font', defaultValue: '' },
            APPEARANCE_ACCENT,
            ...APPEARANCE_BLOCK,
            TEXT_COLOUR_PROPERTY,
        ],
        fontSupport: 'style',
        // `valueChanged` only: a `scroll` entry here was dead code — only a ScrollView ancestor raises
        // `UiEvent::Scroll`, and it carries the *view's* id, so a generated arm for a roller could
        // never fire. The finger raises the same `valueChanged` the arrow keys do, whichever gesture the
        // design picked: a flick turns the roller one item per gesture, and a touch selects the bar it lands
        // on (`drag_step_selection` and `select_touched_roller_bar` in the crate).
        events: ['valueChanged'],
    },
    {
        tag: 'plotter',
        aliases: [],
        label: 'Plotter',
        category: 'value',
        note:
            'A scrolling trace: the newest value goes in at `head` and the older ones wrap around behind it. ' +
            'The crate gives it a head index of its own, which is why it is not the same widget as a chart.',
        defaultSize: { width: 160, height: 96 },
        props: [
            { name: 'values', kind: 'text', label: 'Values', defaultValue: '1,2,3,4,5,6' },
            { name: 'head', kind: 'int', label: 'Head index', defaultValue: 0, min: 0, max: 255 },
            { name: 'min', kind: 'float', label: 'Minimum', defaultValue: 0 },
            { name: 'max', kind: 'float', label: 'Maximum', defaultValue: 10 },
            APPEARANCE_ACCENT,
            ...APPEARANCE_BLOCK,
        ],
        events: [],
    },
    {
        tag: 'spinbox',
        aliases: [],
        label: 'Spinbox',
        category: 'input',
        defaultSize: { width: 96, height: 28 },
        props: [
            { name: 'min', kind: 'int', label: 'Minimum', defaultValue: 0 },
            { name: 'max', kind: 'int', label: 'Maximum', defaultValue: 9999 },
            { name: 'value', kind: 'int', label: 'Value', defaultValue: 0 },
            { name: 'digits', kind: 'int', label: 'Digits', defaultValue: 4, min: 1, max: 10 },
            { name: 'decimals', kind: 'int', label: 'Decimals', defaultValue: 0, min: 0, max: 6 },
            { name: 'font', kind: 'font', label: 'Font', defaultValue: '' },
            // The two colours inside the crate's own spinbox are literals in its renderer, so they are fields
            // here rather than style expressions; the runtime fork reads them.
            { name: 'accent_color', kind: 'color', label: 'Focused digit', defaultValue: '#00ffff' },
            { name: 'chevron_color', kind: 'color', label: 'Chevron outline', defaultValue: '#808080' },
            ...APPEARANCE_BLOCK,
            TEXT_COLOUR_PROPERTY,
        ],
        fontSupport: 'style',
        events: ['valueChanged'],
    },
    {
        tag: 'number_picker',
        aliases: [],
        label: 'Number picker',
        category: 'input',
        note:
            'A number with a unit beside it. The crate\'s picker paints its own rounded card and reads no ' +
            'colours at all, so this one offers none: a colour field here would change nothing on the glass.',
        defaultSize: { width: 96, height: 28 },
        props: [
            { name: 'min', kind: 'int', label: 'Minimum', defaultValue: 0 },
            { name: 'max', kind: 'int', label: 'Maximum', defaultValue: 100 },
            { name: 'value', kind: 'int', label: 'Value', defaultValue: 0 },
            { name: 'unit', kind: 'text', label: 'Unit', defaultValue: '' },
            { name: 'font', kind: 'font', label: 'Font', defaultValue: '' },
        ],
        fontSupport: 'style',
        events: ['valueChanged'],
    },
    {
        tag: 'time_picker',
        aliases: [],
        label: 'Time picker',
        category: 'input',
        note: 'A clock face showing an hour and a minute, on either a 12- or 24-hour dial.',
        defaultSize: { width: 120, height: 32 },
        props: [
            { name: 'hour', kind: 'int', label: 'Hour', defaultValue: 12, min: 0, max: 23 },
            { name: 'minute', kind: 'int', label: 'Minute', defaultValue: 0, min: 0, max: 59 },
            { name: 'is_12h', kind: 'bool', label: '12-hour clock', defaultValue: true },
            { name: 'is_pm', kind: 'bool', label: 'PM', defaultValue: false },
            { name: 'font', kind: 'font', label: 'Font', defaultValue: '' },
            // The crate's clock paints the field being edited in its accent, which is the one colour of its
            // own that its renderer reads from the style.
            APPEARANCE_ACCENT,
            TEXT_COLOUR_PROPERTY,
            ...APPEARANCE_BLOCK,
        ],
        fontSupport: 'style',
        events: ['valueChanged'],
    },
    {
        tag: 'progress',
        aliases: ['progress_bar'],
        label: 'Progress bar',
        category: 'value',
        defaultSize: { width: 160, height: 20 },
        note: 'A bar that fills from the left. The track is its background and the fill its own colour.',
        props: [
            { name: 'value', kind: 'float', label: 'Value', defaultValue: 0 },
            APPEARANCE_FILL,
            ...APPEARANCE_BLOCK,
        ],
        events: [],
    },
    {
        tag: 'scale',
        aliases: ['gauge'],
        label: 'Gauge',
        category: 'value',
        defaultSize: { width: 96, height: 96 },
        props: [
            {
                name: 'mode',
                kind: 'enum',
                label: 'Mode',
                defaultValue: 'radial',
                options: ['radial', 'linear_vertical', 'linear_horizontal'],
            },
            { name: 'min', kind: 'float', label: 'Minimum', defaultValue: 0 },
            { name: 'max', kind: 'float', label: 'Maximum', defaultValue: 100 },
            { name: 'value', kind: 'float', label: 'Value', defaultValue: 0 },
            { name: 'major_ticks', kind: 'int', label: 'Major ticks', defaultValue: 5, min: 1, max: 255 },
            { name: 'minor_ticks', kind: 'int', label: 'Minor ticks', defaultValue: 2, min: 1, max: 255 },
            {
                name: 'start_angle',
                kind: 'int',
                label: 'Start angle',
                defaultValue: 135,
                min: -360,
                max: 360,
            },
            { name: 'end_angle', kind: 'int', label: 'End angle', defaultValue: 45, min: -360, max: 360 },
            { name: 'show_labels', kind: 'bool', label: 'Tick labels', defaultValue: true },
            { name: 'show_needle', kind: 'bool', label: 'Needle', defaultValue: true },
            // The gauge's own colours are fields on the widget the crate already carried but never let a
            // builder set: `add_scale` hard-coded grey ticks and a red needle.
            { name: 'tick_color', kind: 'color', label: 'Tick colour', defaultValue: '#808080' },
            { name: 'needle_color', kind: 'color', label: 'Needle colour', defaultValue: '#ff0000' },
            { name: 'font', kind: 'font', label: 'Font', defaultValue: '' },
            ...APPEARANCE_BLOCK,
            TEXT_COLOUR_PROPERTY,
        ],
        fontSupport: 'style',
        events: ['valueChanged'],
    },
    {
        tag: 'clock',
        aliases: [],
        label: 'Clock',
        category: 'value',
        note:
            'A clock face drawn the way the gauge draws its dial: hour ticks, minute ticks, the hour numerals, ' +
            'three hands, and a date block under the pivot (weekday, month and year, and the day in its own ' +
            'box). The widget holds a date and a time, not a running clock -- the application sets them as it ' +
            'ticks, and the board\'s RTC is what the generated code reads at run time.',
        defaultSize: { width: 96, height: 96 },
        props: [
            { name: 'hour', kind: 'int', label: 'Hour', defaultValue: 10, min: 0, max: 23 },
            { name: 'minute', kind: 'int', label: 'Minute', defaultValue: 10, min: 0, max: 59 },
            { name: 'second', kind: 'int', label: 'Second', defaultValue: 0, min: 0, max: 59 },
            // One colour per hand: they cross each other, so telling them apart matters more than
            // matching a palette.
            { name: 'hour_color', kind: 'color', label: 'Hour hand', defaultValue: '#ffffff' },
            { name: 'minute_color', kind: 'color', label: 'Minute hand', defaultValue: '#ffffff' },
            { name: 'second_color', kind: 'color', label: 'Second hand', defaultValue: '#ff0000' },
            // The hands' widths in pixels -- the crate draws 3, 2 and 1. Optional, so a design
            // drawn before they existed keeps its look and the crate's defaults stand.
            { name: 'hour_width', kind: 'int', label: 'Hour width', defaultValue: 3, min: 1, max: 8, optional: true },
            { name: 'minute_width', kind: 'int', label: 'Minute width', defaultValue: 2, min: 1, max: 8, optional: true },
            { name: 'second_width', kind: 'int', label: 'Second width', defaultValue: 1, min: 1, max: 8, optional: true },
            { name: 'hour_tick_color', kind: 'color', label: 'Hour ticks', defaultValue: '#808080' },
            { name: 'minute_tick_color', kind: 'color', label: 'Minute ticks', defaultValue: '#525252' },
            { name: 'label_color', kind: 'color', label: 'Number colour', defaultValue: '#ffffff' },
            // The face comes from the Font field (the style's own font); the size is a magnification,
            // because the built-in faces are fixed bitmaps.
            { name: 'font', kind: 'font', label: 'Number font', defaultValue: '' },
            { name: 'label_scale', kind: 'float', label: 'Number size', defaultValue: 1, min: 1, max: 4 },
            // How far the hour numbers sit inside the tick ring, in character widths of the number face.
            // A float property, so the panel steps it by 0.1; 0.5 is the shipping look.
            { name: 'label_inset', kind: 'float', label: 'Number inset', defaultValue: 0.5, min: 0, max: 2 },
            { name: 'show_labels', kind: 'bool', label: 'Hour numbers', defaultValue: true },
            // The date block, under the pivot and above the six. One shared face and one colour, three
            // relative sizes and a switch per line; the day number lives in its own rounded box.
            {
                name: 'year',
                kind: 'int',
                label: 'Year',
                group: 'Date',
                defaultValue: TODAY.getFullYear(),
                min: 2000,
                max: 9999,
                optional: true,
            },
            // The date props are all optional: the crate's parser defaults every one of them, and a
            // design drawn before the date block existed simply does not name them. They are written
            // as soon as the panel gives them a value.
            { name: 'month', kind: 'int', label: 'Month', group: 'Date', defaultValue: TODAY.getMonth() + 1, min: 1, max: 12, optional: true },
            { name: 'day', kind: 'int', label: 'Day', group: 'Date', defaultValue: TODAY.getDate(), min: 1, max: 31, optional: true },
            { name: 'date_font', kind: 'font', label: 'Date font', group: 'Date', defaultValue: '', optional: true },
            { name: 'date_color', kind: 'color', label: 'Date colour', group: 'Date', defaultValue: '#ffffff', optional: true },
            { name: 'weekday_size', attribute: 'weekday_scale', kind: 'float', label: 'Weekday size', group: 'Date', defaultValue: 1, min: 1, max: 4, optional: true },
            { name: 'month_size', attribute: 'month_scale', kind: 'float', label: 'Month size', group: 'Date', defaultValue: 1, min: 1, max: 4, optional: true },
            { name: 'day_size', attribute: 'day_scale', kind: 'float', label: 'Day size', group: 'Date', defaultValue: 1, min: 1, max: 4, optional: true },
            // The block's own counterpart to `label_inset`: whole pixels, positive up.
            { name: 'date_offset', kind: 'int', label: 'Date offset (up)', group: 'Date', defaultValue: 0, min: -200, max: 200, optional: true },
            { name: 'show_weekday', kind: 'bool', label: 'Weekday', group: 'Date', defaultValue: true, optional: true },
            { name: 'show_month', kind: 'bool', label: 'Month and year', group: 'Date', defaultValue: true, optional: true },
            { name: 'show_date', kind: 'bool', label: 'Day box', group: 'Date', defaultValue: true, optional: true },
            { name: 'date_box_fill', kind: 'color', label: 'Box fill', group: 'Date box', defaultValue: '#000000', optional: true },
            { name: 'date_box_border', kind: 'color', label: 'Box border', group: 'Date box', defaultValue: '#ffffff', optional: true },
            {
                name: 'date_box_border_width',
                kind: 'int',
                label: 'Border thickness',
                group: 'Date box',
                defaultValue: 1,
                min: 0,
                max: 8,
                optional: true,
            },
            { name: 'date_box_radius', kind: 'int', label: 'Corner radius', group: 'Date box', defaultValue: 4, min: 0, max: 32, optional: true },
            {
                name: 'date_box_opacity',
                kind: 'int',
                label: 'Fill opacity %',
                group: 'Date box',
                defaultValue: 100,
                min: 0,
                max: 100,
                optional: true,
            },
            // The code-behind: the generated `ui.rs` attaches a one-second movement to the widget and
            // pushes the time into it, so the hands move on their own. Nothing in the markup changes --
            // the crate draws whatever time the design says until an app tells it another.
            { name: 'movement', kind: 'bool', label: 'Run (movement)', defaultValue: true, designerOnly: true },
            ...APPEARANCE_BLOCK,
        ],
        fontSupport: 'style',
        events: [],
        // The clock is the one widget whose subject lives on the board: the time. This sets the
        // module's RTC to the PC's clock without a rebuild, and says so plainly when there is no board
        // to set (see `../flash/clockSync`).
        actions: [
            {
                id: 'updateClockTime',
                label: 'Update Time',
                help:
                    'Sets the module\'s clock to this computer\'s time, over its serial port. Needs the board ' +
                    'connected and running, and Monitor closed -- Monitor holds the port.',
            },
            {
                id: 'serveClockTime',
                label: 'Answer Time Requests',
                help:
                    'Keeps the serial port open and answers the board when it asks for the time -- what a ' +
                    'board whose RTC has never been set does, once a USB host is visible. The board may ' +
                    'restart once while the port is opened. It closes itself as soon as the board has the ' +
                    'time, so the port is free again; Monitor cannot share it meanwhile.',
            },
        ],
    },
    {
        tag: 'yr_weather',
        aliases: ['yr-weather', 'weather'],
        label: 'Weather (YR)',
        category: 'value',
        // The fetch happens on the board over Wi-Fi, which needs the ESP32's radio and heap allocator; the
        // RP boards have the radio but no allocator, so the widget is offered on ESP32 boards only.
        boardKinds: ['esp'],
        note:
            'A weather forecast the board fetches from the YR (api.met.no locationforecast) service over ' +
            'Wi-Fi at boot and every twenty minutes, and keeps as data. Place up to nine readings -- ' +
            'condition, precipitation, wind, temperature, feels-like, humidity, pressure, sunrise and ' +
            'sunset -- on the widget\'s face as individually drawn items; "Fetch Forecast" shows today\'s ' +
            'readings here from this PC before anything is flashed. The location is the design\'s: latitude, ' +
            'longitude and altitude are read at run time by the generated weather module, which asks for ' +
            'that exact point.',
        defaultSize: { width: 140, height: 90 },
        props: [
            // The fetch location. South is negative latitude, east is positive longitude; George,
            // Western Cape is about -33.96, 22.46 at roughly 200 m. The generated weather module reads
            // these at run time, so they are the design's to set.
            { name: 'lat', kind: 'float', label: 'Latitude', defaultValue: -33.96, min: -90, max: 90 },
            { name: 'lon', kind: 'float', label: 'Longitude', defaultValue: 22.46, min: -180, max: 180 },
            { name: 'alt', kind: 'int', label: 'Altitude (m)', defaultValue: 200, min: -400, max: 9000 },
            // The face of the card's text. Optional so a weather widget placed before this field
            // existed keeps validating and the crate's own default stands until one is chosen.
            { name: 'font', kind: 'font', label: 'Font', defaultValue: '', optional: true },
            // The Day 0/Day 1 bar docked along the widget's bottom: a touch selects which day's
            // readings the face shows. The bar itself is optional; its face, ink and size are written
            // only once the panel gives them a value, so the widget's own defaults stand meanwhile.
            { name: 'day_buttons', kind: 'bool', label: 'Day buttons', group: 'Day buttons', defaultValue: false, optional: true },
            { name: 'button_font', kind: 'font', label: 'Button font', group: 'Day buttons', defaultValue: '', optional: true },
            { name: 'button_color', kind: 'color', label: 'Button colour', group: 'Day buttons', defaultValue: '#ffffff', optional: true },
            // A float property, so the panel steps it by 0.1; the crate clamps it to the same
            // 0.5..4.0 a placed reading's text scale keeps to, and the bar grows with it.
            { name: 'button_scale', kind: 'float', label: 'Button size', group: 'Day buttons', defaultValue: 1, min: 0.5, max: 4, optional: true },
            ...APPEARANCE_BLOCK,
        ],
        fontSupport: 'style',
        // The canvas draws a themed panel and the design's placed forecast items beside it; the board
        // paints its own card face from the forecast its weather module fetches.
        draws: 'panel',
        events: [],
        // The design-time preview: fetch the forecast for this location from this PC, once, so a
        // location can be checked before a flash. The board does its own fetch over Wi-Fi; this is the
        // PC's half (see `fetchYrForecast` in `editor.ts`).
        actions: [
            {
                id: 'fetchYrForecast',
                label: 'Fetch Forecast',
                help:
                    'Asks the YR service (api.met.no) for the forecast at this widget\'s location from this ' +
                    'computer and reports what came back. Needs an internet connection, not a board.',
            },
        ],
    },
    {
        tag: 'keypad',
        aliases: [],
        label: 'Touch keypad',
        category: 'input',
        note:
            'A whole keypad in one widget: a one-line entry box on its top edge and the keys beneath it. ' +
            'The letters page carries a row of digits above QWERTY and its mode key leads to the symbols; ' +
            'Shift capitalises one character and the Caps key locks capitals on (digits are unaffected), ' +
            'and Backspace, Clear and Enter act on the ' +
            'line. The keypad always fills the bottom of the panel -- a third of it ' +
            'in portrait, half in landscape -- so its box is pinned there rather than dragged.',
        // The pinned box is what the designer writes; the fraction follows the panel's shape.
        defaultSize: { width: 320, height: 158 },
        props: [
            {
                name: 'mode',
                kind: 'enum',
                label: 'Starting mode',
                defaultValue: 'text',
                options: ['text', 'numeric', 'symbol'],
            },
            { name: 'shift', kind: 'bool', label: 'Start in caps lock', defaultValue: false },
            // Six surfaces a design has to be able to tell apart: the line, the key faces, their
            // legends, the key under a finger, the keys that act, and the entry box (face and edge).
            { name: 'text_color', kind: 'color', label: 'Typed text', defaultValue: '#ffffff' },
            { name: 'key_color', kind: 'color', label: 'Key face', defaultValue: '#0c1820' },
            { name: 'legend_color', kind: 'color', label: 'Key legend', defaultValue: '#ffffff' },
            { name: 'pressed_key_color', kind: 'color', label: 'Pressed key', defaultValue: '#183031' },
            { name: 'accent_color', kind: 'color', label: 'Shift / Caps / mode / Enter', defaultValue: '#021018' },
            { name: 'entry_face', kind: 'color', label: 'Entry box', defaultValue: '#010508' },
            { name: 'entry_border', kind: 'color', label: 'Entry border', defaultValue: '#808080' },
            { name: 'font', kind: 'font', label: 'Font', defaultValue: '' },
            ...APPEARANCE_BLOCK,
        ],
        // The legends and the line are drawn in the style's font, which is what the geometry is
        // measured from: one face, one measurement.
        fontSupport: 'style',
        events: ['submitted'],
    },
    {
        tag: 'arc',
        aliases: ['sweeping_arc'],
        label: 'Sweeping arc',
        category: 'value',
        note:
            'A pie sweep around an opaque card: the card is what the value would be drawn on, and the arc shows ' +
            'in the ring the card leaves. It is not anchored to angles -- the sweep starts at twelve o\'clock ' +
            'and covers `Progress` of the circle -- so `Arc radius` and `Frame inset` are what decide how much ' +
            'of it is visible.',
        defaultSize: { width: 96, height: 96 },
        props: [
            // The widget takes these eight values and has no builder that defaults any of them, so every one is
            // a property with a sensible default rather than something the markup can leave out.
            { name: 'progress', kind: 'float', label: 'Progress', defaultValue: 0.5, min: 0, max: 1 },
            { name: 'clockwise', kind: 'bool', label: 'Clockwise', defaultValue: true },
            {
                name: 'arc_radius',
                kind: 'int',
                label: 'Arc radius',
                defaultValue: 0,
                min: 0,
                max: 480,
            },
            // The frame is an opaque rounded card in the *middle* of the widget and it is painted after the
            // sweep, so the ring the design sees is whatever the card does not cover. At an inset of four the
            // card hides the sweep almost entirely; fourteen leaves a visible ring at the default radius.
            { name: 'frame_inset', kind: 'int', label: 'Frame inset', defaultValue: 14, min: 0, max: 64 },
            { name: 'corner_radius', kind: 'int', label: 'Corner radius', defaultValue: 4, min: 0, max: 64 },
            { name: 'bg_color', kind: 'color', label: 'Background', defaultValue: '#101010' },
            { name: 'arc_color', kind: 'color', label: 'Arc colour', defaultValue: '#00a0ff' },
            { name: 'frame_color', kind: 'color', label: 'Frame colour', defaultValue: '#404040' },
            ...APPEARANCE_BLOCK,
        ],
        events: [],
    },
    {
        tag: 'busy_wheel',
        aliases: ['spinner'],
        label: 'Busy wheel',
        category: 'value',
        note: 'A turning wheel. Turn it by feeding its phase from the animation clock: 0 to 1 is one turn.',
        defaultSize: { width: 48, height: 48 },
        props: [
            // The crate's spinner is a `phase`, not an on/off switch: it draws where you tell it to, and the
            // application is what moves it. A boolean could not express a quarter turn.
            { name: 'phase', kind: 'float', label: 'Phase', defaultValue: 0, min: 0, max: 1 },
            APPEARANCE_ACCENT,
            ...APPEARANCE_BLOCK,
        ],
        events: [],
    },
    {
        tag: 'chart',
        aliases: [],
        label: 'Chart',
        category: 'value',
        note:
            'A filled graph of a series. The design carries the values it starts with, and the application can ' +
            'replace them as they change.',
        defaultSize: { width: 160, height: 96 },
        props: [
            { name: 'values', kind: 'text', label: 'Values', defaultValue: '2,5,3,8,6' },
            { name: 'min', kind: 'float', label: 'Minimum', defaultValue: 0 },
            { name: 'max', kind: 'float', label: 'Maximum', defaultValue: 10 },
            // The crate draws the series with the resolved style's accent, so this is the series colour.
            APPEARANCE_ACCENT,
            ...APPEARANCE_BLOCK,
        ],
        events: [],
    },
    {
        tag: 'status_bar',
        aliases: [],
        label: 'Status bar',
        category: 'value',
        note:
            'A strip with an optional label, clock and battery. Each feature can sit in the centre or at ' +
            'the right, right-aligned features stack, and the whole strip scales from one font size.',
        defaultSize: { width: 240, height: 24 },
        props: [
            { name: 'label', kind: 'text', label: 'Label', defaultValue: '', optional: true },
            { name: 'time', kind: 'text', label: 'Time', defaultValue: '12:00' },
            { name: 'show_clock', kind: 'bool', label: 'Show clock', defaultValue: true, optional: true },
            {
                name: 'clock_align',
                kind: 'enum',
                label: 'Clock position',
                defaultValue: 'center',
                options: ['center', 'right'],
                optional: true,
            },
            { name: 'show_battery', kind: 'bool', label: 'Show battery', defaultValue: true, optional: true },
            {
                name: 'battery_align',
                kind: 'enum',
                label: 'Battery position',
                defaultValue: 'right',
                options: ['center', 'right'],
                optional: true,
            },
            {
                name: 'font_scale',
                kind: 'float',
                label: 'Font scale',
                defaultValue: 1,
                min: 1,
                max: 4,
                optional: true,
            },
            { name: 'label_color', kind: 'color', label: 'Label colour', defaultValue: '', optional: true },
            { name: 'clock_color', kind: 'color', label: 'Clock colour', defaultValue: '', optional: true },
            { name: 'battery_color', kind: 'color', label: 'Battery colour', defaultValue: '', optional: true },
            {
                name: 'battery_pin',
                kind: 'enum',
                label: 'Battery pin',
                defaultValue: '',
                optional: true,
                boardOptions: (boardId) => adcPinsForBoard(boardId),
            },
            {
                name: 'battery_scale',
                kind: 'float',
                label: 'Battery scale (x)',
                defaultValue: 2,
                min: 0.1,
                max: 100,
                optional: true,
            },
            { name: 'font', kind: 'font', label: 'Font', defaultValue: '' },
            ...APPEARANCE_BLOCK,
        ],
        fontSupport: 'style',
        events: [],
    },
    {
        tag: 'content_indicator',
        aliases: [],
        label: 'Content indicator',
        category: 'value',
        note:
            'A chevron rather than dots: the crate draws one arrow, up or down, and which way it points comes ' +
            'from whether the active item is the last of the count. `Crumbs` is the widget that draws dots.',
        defaultSize: { width: 72, height: 16 },
        props: [
            { name: 'count', kind: 'int', label: 'Count', defaultValue: 3, min: 1, max: 255 },
            { name: 'active', kind: 'int', label: 'Active index', defaultValue: 0, min: 0, max: 255 },
            APPEARANCE_ACCENT,
            ...APPEARANCE_BLOCK,
        ],
        events: [],
    },
    {
        tag: 'crumbs',
        aliases: ['crumbs_indicator'],
        label: 'Crumbs indicator',
        category: 'value',
        note:
            'A row of dots, one per item, with the active one larger and in the accent. The inactive dots use a ' +
            'colour of the crate\'s own, so they are not part of the design.',
        defaultSize: { width: 72, height: 16 },
        props: [
            { name: 'count', kind: 'int', label: 'Count', defaultValue: 3, min: 1, max: 255 },
            { name: 'active', kind: 'int', label: 'Active index', defaultValue: 0, min: 0, max: 255 },
            APPEARANCE_ACCENT,
            ...APPEARANCE_BLOCK,
        ],
        events: [],
    },
    {
        tag: 'panel',
        aliases: ['card'],
        label: 'Panel',
        category: 'container',
        defaultSize: { width: 160, height: 96 },
        // A panel's whole appearance comes from its style, and its emitter reads one -- so this is the only
        // appearance property it has, and the reason the base styles are worth offering at all.
        props: [STYLE_PROPERTY],
        events: [],
    },
    {
        tag: 'dialog',
        aliases: [],
        label: 'Dialog',
        category: 'container',
        defaultSize: { width: 240, height: 120 },
        props: [
            { name: 'title', kind: 'text', label: 'Title', defaultValue: 'Alert' },
            { name: 'message', kind: 'text', label: 'Message', defaultValue: '' },
            {
                name: 'type',
                kind: 'enum',
                label: 'Type',
                defaultValue: 'info',
                // The parser keeps any string; the palette maps the warning spellings to yellow.
                options: ['info', 'warning', 'error'],
            },
            { name: 'font', kind: 'font', label: 'Font', defaultValue: '' },
        ],
        // The dialog's style used to be dropped by the emitter; it is carried now, so its title and body can
        // be drawn in a font the design chose.
        fontSupport: 'style',
        events: ['opened', 'closed'],
    },
    {
        tag: 'table',
        aliases: [],
        label: 'Table',
        category: 'container',
        defaultSize: { width: 240, height: 120 },
        children: 'table',
        note:
            'A table is drawn with the panel style and its own cells; its headers and cells are drawn in the ' +
            'font chosen here.',
        props: [{ name: 'font', kind: 'font', label: 'Font', defaultValue: '' }],
        // The table's emitter arm used to hard-code `Style::panel()` and drop any `style` the markup carried,
        // which is why this catalogue had no font field for it. The style is carried through now.
        fontSupport: 'style',
        // No events at all: a table is not focusable and cannot be touched, so a `scroll` entry (which
        // only a ScrollView ancestor can raise) was an offer nothing could keep.
        events: [],
    },
    {
        tag: 'carousel',
        aliases: [],
        label: 'Carousel',
        category: 'container',
        defaultSize: { width: 200, height: 80 },
        children: 'options',
        props: [
            { name: 'selected', kind: 'int', label: 'Selected index', defaultValue: 0, min: 0 },
            { name: 'item_step', kind: 'int', label: 'Item step', defaultValue: 16, min: 1, max: 255 },
            { name: 'visible', kind: 'int', label: 'Visible items', defaultValue: 7, min: 1, max: 31 },
            { name: 'shift', kind: 'int', label: 'Shift', defaultValue: 0, min: -4096, max: 4096 },
            { name: 'mask_top', kind: 'int', label: 'Top mask', defaultValue: 0, min: 0, max: 4096 },
            { name: 'mask_bottom', kind: 'int', label: 'Bottom mask', defaultValue: 0, min: 0, max: 4096 },
            { name: 'fade', kind: 'bool', label: 'Fade edges', defaultValue: true },
            { name: 'indicator', kind: 'bool', label: 'Show indicator', defaultValue: false },
            { name: 'pulse', kind: 'int', label: 'Pulse', defaultValue: 255, min: 0, max: 255 },
            { name: 'font', kind: 'font', label: 'Font', defaultValue: '' },
            STYLE_PROPERTY,
            TEXT_COLOUR_PROPERTY,
        ],
        fontSupport: 'both',
        // `valueChanged` only, and that one is real: the carousel gained the drag (and the arrow-key arm
        // that goes with it) in 0.0.90, while its `scroll` entry was the same dead offer the roller had.
        events: ['valueChanged'],
    },
    {
        tag: 'image',
        aliases: ['bitmap'],
        label: 'Image',
        category: 'media',
        note:
            'A bitmap. A file in the project is embedded in the flash at build time; a `sd:` name such as ' +
            '`sd:PIC1.BMP` is read from the card the firmware mounts, a row at a time as it draws, so a ' +
            'full-screen image costs a row of RAM rather than a copy of the file.',
        defaultSize: { width: 96, height: 96 },
        props: [
            {
                name: 'src',
                kind: 'asset',
                label: 'Asset',
                defaultValue: '',
                required: true,
            },
            {
                name: 'fit',
                kind: 'enum',
                label: 'Fit',
                // The palette knows exactly two: "center" or anything else, which is Stretch.
                defaultValue: 'stretch',
                options: ['stretch', 'center'],
            },
            // `mode` and `tint` were offered here until 2026-11-02. They are build-time options of
            // `include_gui!` (a mask decode and its ink colour), not properties of the widget: the canvas
            // could not show them and the runtime never reads them, so they were two controls with no
            // visible effect. The markup still accepts them for hand-written KDL.
            // The surface around the picture (asked for 2026-11-02: "add Border (Colour, Width) and
            // Rounded corners properties to the Image widget"). They ride in the style expression,
            // which the codegen hands to `add_image`, and the runtime *masks* the picture to the
            // rounded inner rect: an image is opaque, so its corners have to be not drawn rather
            // than painted over with a colour the design may not have.
            { name: 'border_color', kind: 'color', label: 'Border colour', defaultValue: '', viaStyle: 'border' },
            {
                name: 'border_width',
                kind: 'int',
                label: 'Border width',
                defaultValue: 0,
                min: 0,
                max: 16,
                viaStyle: 'borderWidth',
            },
            {
                name: 'corner_radius',
                kind: 'int',
                label: 'Corner radius',
                defaultValue: 0,
                min: 0,
                max: 64,
                viaStyle: 'radius',
            },
        ],
        events: [],
    },
    {
        tag: 'icon',
        aliases: ['composite_icon'],
        label: 'Composite icon',
        category: 'media',
        defaultSize: { width: 48, height: 48 },
        children: 'parts',
        requiresChildren: true,
        props: [
            { name: 'scale', kind: 'int', label: 'Scale', defaultValue: 1, min: 1, max: 16 },
            {
                name: 'align',
                kind: 'enum',
                label: 'Align',
                // Only two exist in the palette: "top_left" or anything else, which is Center.
                defaultValue: 'center',
                options: ['center', 'top_left'],
            },
            { name: 'tint', kind: 'color', label: 'Tint', defaultValue: '' },
            { name: 'threshold', kind: 'int', label: 'Threshold', defaultValue: 128, min: 0, max: 255 },
            { name: 'invert', kind: 'bool', label: 'Invert', defaultValue: false },
        ],
        events: [],
    },
    {
        tag: 'mesh',
        aliases: ['mesh3d'],
        label: '3D mesh',
        category: 'media',
        defaultSize: { width: 160, height: 120 },
        note: 'Reserves its rect and builds a mesh panel, but the app has to draw it with render_mesh_panel.',
        props: [
            { name: 'src', kind: 'asset', label: 'Asset', defaultValue: '', required: true },
            {
                name: 'shading',
                kind: 'enum',
                label: 'Shading',
                defaultValue: 'solid',
                options: ['solid', 'points', 'lines', 'lit'],
            },
            { name: 'color', kind: 'color', label: 'Colour', defaultValue: '#c0c0c0' },
            { name: 'scale', kind: 'float', label: 'Scale', defaultValue: 1 },
            { name: 'roll', kind: 'float', label: 'Roll', defaultValue: 0 },
            { name: 'pitch', kind: 'float', label: 'Pitch', defaultValue: 0 },
            { name: 'yaw', kind: 'float', label: 'Yaw', defaultValue: 0 },
            { name: 'camera_distance', kind: 'float', label: 'Camera distance', defaultValue: 4 },
            { name: 'fov', kind: 'float', label: 'Field of view', defaultValue: 60 },
        ],
        events: [],
    },
    {
        tag: 'spacer',
        aliases: [],
        label: 'Spacer',
        category: 'shape',
        defaultSize: { width: 32, height: 32 },
        // The one tag whose id the parser drops on the floor; see `addressable`.
        addressable: false,
        draws: 'nothing',
        note: 'Reserves its space and draws nothing, and has no id in the generated code.',
        props: [],
        events: [],
    },
    {
        tag: 'rect',
        aliases: ['rectangle'],
        label: 'Rectangle',
        category: 'shape',
        defaultSize: { width: 96, height: 48 },
        // Board-side now: `rusty-gui-widgets` renders a filled/stroked rectangle from the cell rect, so the
        // shape's own colours and corners reach the board the same way they do on the canvas.
        draws: 'rectangle',
        note: 'Drawn as a rectangle from its own fill, stroke and corner radius -- the same on the canvas and on the board.',
        props: [
            { name: 'radius', kind: 'int', label: 'Corner radius', defaultValue: 0, min: 0, max: 64 },
            { name: 'stroke_width', kind: 'int', label: 'Stroke width', defaultValue: 0, min: 0, max: 32 },
            { name: 'fill', kind: 'color', label: 'Fill', defaultValue: '#3a6ea5' },
            { name: 'stroke', kind: 'color', label: 'Stroke', defaultValue: '#ffffff' },
        ],
        events: [],
    },
    {
        tag: 'line',
        aliases: [],
        label: 'Line',
        category: 'shape',
        defaultSize: { width: 96, height: 8 },
        // Board-side now: the codegen fork emits `add_custom_widget(rusty_gui_widgets::Line)`, which the
        // board orients along the cell's longer axis -- so the line is painted, not a spacer.
        draws: 'line',
        note: 'Drawn as a line along the longer axis of its cell, in its own colour and thickness.',
        props: [
            { name: 'stroke_width', kind: 'int', label: 'Stroke width', defaultValue: 1, min: 1, max: 32 },
            { name: 'color', kind: 'color', label: 'Colour', defaultValue: '#ffffff' },
        ],
        events: [],
    },
    {
        tag: 'circle',
        aliases: [],
        label: 'Circle',
        category: 'shape',
        defaultSize: { width: 64, height: 64 },
        // Designer-native: embedded-gui-codegen 0.2.7 has no circle builder -- it emits add_panel, which is a
        // rectangle -- so a markup circle would be a square on the board. The canvas paints the arc itself
        // from the bounding rect, and `native` keeps it out of the emitted KDL until a widgets crate renders
        // it on the board. The shape's own colours reach the canvas, not the (panel-painting) generator.
        draws: 'circle',
        // Board-side now: `rusty-gui-widgets` renders a real arc from the cell rect, so the circle is written
        // into the markup like every other shape. The canvas still paints its own arc for editing, but it no
        // longer has to hide behind `native` to keep a design building.
        note:
            'Drawn by the designer as a circle; the board renders a real arc from the same rect, once a ' +
            'widgets crate provides one. Its outline and fill colours reach the board through stroke/fill.',
        props: [
            { name: 'line_color', kind: 'color', label: 'Line colour', defaultValue: '#ffffff' },
            { name: 'line_thickness', kind: 'int', label: 'Line thickness', defaultValue: 1, min: 0, max: 32 },
            { name: 'fill', kind: 'bool', label: 'Fill', defaultValue: true },
            { name: 'fill_color', kind: 'color', label: 'Fill colour', defaultValue: '#3a6ea5' },
        ],
        events: [],
    },
    {
        tag: 'triangle',
        aliases: [],
        label: 'Triangle',
        category: 'shape',
        defaultSize: { width: 64, height: 56 },
        // Board-side: `rusty-gui-widgets` renders a triangle from its cell rect and the six vertex offsets
        // below; the canvas paints the same vertices. A freshly dropped one is isosceles -- apex on the top
        // edge centre, base along the bottom edge -- and the three points can then be dragged anywhere.
        draws: 'triangle',
        note:
            'Drawn as a triangle. Drag any of the three points on the canvas to move it; the box follows a ' +
            'point, so a vertex can go anywhere on the glass.',
        props: [
            { name: 'stroke_width', kind: 'int', label: 'Stroke width', defaultValue: 1, min: 0, max: 32 },
            { name: 'fill', kind: 'color', label: 'Fill', defaultValue: '#3a6ea5' },
            { name: 'stroke', kind: 'color', label: 'Stroke', defaultValue: '#ffffff' },
            // Per-mille of the box, which is how the crate's `Triangle` reads them (`parser.rs` clamps to
            // 0..=1000 and falls back to this same default). Six properties rather than one packed string so
            // each is a plain attribute the parser already accepts -- no new child grammar -- and so a
            // document written before they existed keeps the isosceles shape on both sides.
            { name: 'p1x', kind: 'int', label: 'Point 1 X', defaultValue: 500, min: 0, max: 1000, optional: true, group: TRIANGLE_POINTS_LABEL },
            { name: 'p1y', kind: 'int', label: 'Point 1 Y', defaultValue: 0, min: 0, max: 1000, optional: true, group: TRIANGLE_POINTS_LABEL },
            { name: 'p2x', kind: 'int', label: 'Point 2 X', defaultValue: 0, min: 0, max: 1000, optional: true, group: TRIANGLE_POINTS_LABEL },
            { name: 'p2y', kind: 'int', label: 'Point 2 Y', defaultValue: 1000, min: 0, max: 1000, optional: true, group: TRIANGLE_POINTS_LABEL },
            { name: 'p3x', kind: 'int', label: 'Point 3 X', defaultValue: 1000, min: 0, max: 1000, optional: true, group: TRIANGLE_POINTS_LABEL },
            { name: 'p3y', kind: 'int', label: 'Point 3 Y', defaultValue: 1000, min: 0, max: 1000, optional: true, group: TRIANGLE_POINTS_LABEL },
        ],
        events: [],
    },
    {
        tag: 'path',
        aliases: ['vector_path'],
        label: 'Vector path',
        category: 'shape',
        // Board-side now: `rusty-gui-widgets` flattens the commands and strokes them through the canvas, so a
        // path is drawn rather than making the generated file fail to compile.
        draws: 'path',
        note:
            'An outline from SVG-style path commands, in pixels from the widget\'s top-left corner. It is ' +
            'stroked, not filled, and curves are drawn as a fixed number of straight segments.',
        defaultSize: { width: 96, height: 96 },
        props: [
            // The SVG path data the parser turns into verbs; free text, since it is a mini-language.
            { name: 'd', kind: 'text', label: 'Path data', defaultValue: 'M 0 0 L 32 32 Z' },
            { name: 'stroke_width', kind: 'int', label: 'Stroke width', defaultValue: 1, min: 1, max: 32 },
            { name: 'colour', kind: 'color', label: 'Colour', defaultValue: '#ffffff' },
        ],
        events: [],
    },
];

/** Lookup by the tag the designer emits or by any alias the parser accepts. */
const WIDGET_BY_TAG = new Map<string, KdlWidgetSpec>();
for (const widget of KDL_WIDGETS) {
    WIDGET_BY_TAG.set(widget.tag, widget);
    for (const alias of widget.aliases) {
        WIDGET_BY_TAG.set(alias, widget);
    }
}

export function widgetSpec(tag: string): KdlWidgetSpec | undefined {
    return WIDGET_BY_TAG.get(tag);
}

/**
 * Tags that stay in the catalogue but that the Toolbox no longer hands out.
 *
 * The Time picker is the Clock's ancestor: a small dial that shows an hour and a minute and edits
 * one with the arrow keys. Both in one palette invited the one that cannot run, so the picker is
 * documented but not offered. A design that already contains one keeps working -- the tag, its
 * properties, its preview and its handler are all still here, and validation still checks it.
 */
const HIDDEN_FROM_TOOLBOX: ReadonlySet<string> = new Set(['time_picker']);

/**
 * True when the Toolbox hands the tag out.
 *
 * Not the same question as "can it be built": a hidden tag builds perfectly well and is only kept
 * out of the palette, while an `unavailable` one would fail to compile.
 */
export function toolboxOffers(tag: string): boolean {
    const spec = widgetSpec(tag);
    return (
        spec !== undefined &&
        spec.unavailable === undefined &&
        !HIDDEN_FROM_TOOLBOX.has(spec.tag)
    );
}

/** Friendly names for the two board kinds, for the "only available on ..." sentence below. */
const BOARD_KIND_NAMES: Record<BoardProfile['kind'], string> = {
    esp: 'ESP32',
    rp: 'Raspberry Pi Pico',
};

/**
 * Why this widget cannot be used on this board, when its `boardKinds` exclude the board.
 *
 * Undefined when the widget is allowed everywhere (no `boardKinds`), when the board's kind is listed, or
 * when the board is unknown -- a design whose board is not in the catalogue is not this gate's to judge.
 */
export function boardGateReason(
    spec: KdlWidgetSpec,
    board: BoardProfile | undefined,
): string | undefined {
    if (spec.boardKinds === undefined || board === undefined || spec.boardKinds.includes(board.kind)) {
        return undefined;
    }
    const kinds = spec.boardKinds.map((kind) => `${BOARD_KIND_NAMES[kind]} boards`).join(' or ');
    return `${spec.label} is only available on ${kinds}; ${board.name} is not one.`;
}

/**
 * Widgets the catalogue holds but this board cannot use, with the reason -- the board-aware twin of
 * `unavailableCppWidgets`. The Toolbox lists each one greyed out, so a person reaching for the weather on
 * a Pico gets the sentence rather than a gap in the toolbox.
 */
export function boardGatedWidgets(board: BoardProfile | undefined): { tag: string; reason: string }[] {
    if (board === undefined) {
        return [];
    }
    const gated: { tag: string; reason: string }[] = [];
    for (const spec of KDL_WIDGETS) {
        const reason = boardGateReason(spec, board);
        if (reason !== undefined) {
            gated.push({ tag: spec.tag, reason });
        }
    }
    return gated;
}

/** The widgets, grouped for the Toolbox, in catalogue order and without the empty groups. */
export function toolboxGroups(): { category: KdlCategory; label: string; widgets: KdlWidgetSpec[] }[] {
    const categories: KdlCategory[] = ['text', 'input', 'value', 'container', 'media', 'shape'];
    const groups = categories.map((category) => ({
        category,
        label: CATEGORY_LABELS[category],
        // Only what can be built and is offered. An unavailable or hidden tag is still in the
        // catalogue -- its properties are documented and a design that already contains one keeps
        // working -- but it is not something to hand out.
        widgets: KDL_WIDGETS.filter(
            (widget) => widget.category === category && toolboxOffers(widget.tag),
        ),
    }));
    return groups.filter((group) => group.widgets.length > 0);
}

/** True when the widget raises the event, which is what decides whether the property panel offers it. */
export function widgetRaises(tag: string, event: DesignerEvent): boolean {
    const spec = widgetSpec(tag);
    if (spec === undefined) {
        return false;
    }
    // `navigate` is not in a widget's list because the crate knows nothing about it: it is one of the widget's
    // own events, answered by the generated code instead of the user's, so it is offered wherever it could fire.
    if (event === 'navigate') {
        return navigateTriggerFor(tag) !== undefined;
    }
    return spec.events.includes(event);
}

/**
 * The event that makes a widget navigate: whichever of the action's triggers this widget reports first.
 *
 * The order in `EVENT_SPECS.navigate.action.triggers` is what decides for a widget that reports more than one --
 * a toggle is both clicked and changed, and a tap is a click.
 */
export function navigateTriggerFor(tag: string): DesignerEvent | undefined {
    const spec = widgetSpec(tag);
    const triggers = EVENT_SPECS.navigate.action?.triggers ?? [];
    return triggers.find((event) => spec?.events.includes(event) === true);
}

/** True when the property cannot be left empty, because the parser errors on a widget without it. */
export function propertyRequired(tag: string, property: string): boolean {
    return widgetSpec(tag)?.props.some((candidate) => candidate.name === property && candidate.required === true) === true;
}

/**
 * True when the generated `Widgets` struct will carry a field for this tag.
 *
 * Everything is addressable except the spacer, whose id the parser discards. A caller that wants to look a
 * widget up by id -- the event dispatch and the simulator's measurement both do -- has to skip the rest.
 */
export function widgetAddressable(tag: string): boolean {
    return widgetSpec(tag)?.addressable !== false;
}

/**
 * One line of help per property, shown as a tooltip on the field.
 *
 * Keyed by property name because most of them mean the same thing wherever they appear; the ones that do not
 * are in `TAG_PROPERTY_HELP` below. A test asserts that every property of every tag resolves one of these, so
 * a new property cannot arrive without help.
 */
const PROPERTY_HELP: Record<string, string> = {
    accent: 'Colour of the part that shows the control is on, chosen or focused',
    accent_color: 'Colour of the underline under the digit being changed',
    active: 'Whether the spinner is turning',
    arc_color: 'Colour of the sweeping part of the arc',
    arc_radius: 'Radius of the arc in pixels. Zero fits it to the widget',
    bg_color: 'Colour of the disc behind the arc',
    frame_color: 'Colour of the arc\'s frame',
    border_width: 'How thick the border is, in pixels. A border colour asks for a border; this thickens it',
    box_color: 'Colour of the checkbox\'s own box outline',
    box_width: 'How wide the box is, in pixels. Zero keeps the crate\'s own eight-pixel rule',
    box_height: 'How tall the box is, in pixels. Zero keeps the crate\'s own eight-pixel rule',
    box_size: 'Superseded by the box width and height, and still read so an older design keeps its size',
    navigate_to: 'Which view a navigate click switches to. Written into the generated code, not the markup',
    label_position: 'Which side of the box the label is drawn on',
    knob_width: 'How wide the slider\'s grip is, in pixels. Its height is the space between the borders',
    chevron_color: 'Colour of the outline around the minus and plus buttons',
    clockwise: 'Which way the arc sweeps',
    colour: 'Colour to stroke the path in',
    needle_color: 'Colour of the gauge\'s needle',
    off_color: 'Colour of a switch\'s track while it is off',
    phase: 'How far round the wheel has turned, 0 to 1',
    progress: 'How full the arc is, 0 to 1',
    track_border: 'Colour of the outline around the switch itself, not the frame',
    track_border_width: 'How thick that outline is; zero leaves the switch bare',
    show_labels: 'Whether the numbers beside the gauge\'s major ticks are drawn',
    show_needle: 'Whether the gauge\'s needle is drawn at all',
    tick_color: 'Colour of the gauge\'s ticks',
    second: 'The second the face shows, 0 to 59',
    hour_color: 'Colour of the short hand, which sits between the hour marks',
    minute_color: 'Colour of the long hand, which sits between the minute marks',
    second_color: 'Colour of the thin hand, which steps once a second',
    hour_width: 'How thick the hour hand is drawn, in pixels: three is the shipping width',
    minute_width: 'How thick the minute hand is drawn, in pixels: two is the shipping width',
    second_width: 'How thick the second hand is drawn, in pixels: one is the shipping width',
    hour_tick_color: 'Colour of the twelve long ticks',
    minute_tick_color: 'Colour of the forty-eight short ticks between them',
    label_color: 'Colour of this feature\'s text; the style\'s text colour when unset',
    label_scale: 'How many pixels each pixel of the hour numbers covers: 1 is the font\'s own size',
    label_inset:
        'How far the hour numbers sit inside the tick ring, in character widths of the number face: 0 is ' +
        'where they used to sit, 0.5 is half a character further in',
    movement: 'Whether the generated code-behind runs the clock: attached, its hands move once a second',
    // The date block: a snapshot for the canvas, which the board's RTC replaces at run time.
    year: 'The year the date block shows, until the board\'s RTC or the host hands it another',
    month: 'The month the date block shows, 1 to 12',
    day: 'The day of the month the date block shows',
    date_font: 'The face all three date lines share. The clock\'s own font is the default',
    date_color: 'The colour all three date lines are drawn in',
    weekday_size: 'How many times the weekday\'s own pixels are drawn: 1 is the font\'s size, 1.5 is half again',
    month_size: 'How many times the month and year\'s own pixels are drawn: 1 is the font\'s size, 1.5 is half again',
    day_size: 'How many times the day number\'s own pixels are drawn: 1 is the font\'s size, 1.5 is half again',
    date_offset:
        'Moves the whole date block up (positive) or down (negative) by pixels, like Number inset ' +
        'moves the hour numbers',
    show_weekday: 'Whether the weekday line is drawn between the month and the day',
    show_month: 'Whether the month and year line is drawn above the day box',
    show_date: 'Whether the rounded day box and the day number inside it are drawn',
    date_box_fill: 'Colour inside the day box. Its opacity is a separate setting',
    date_box_border: 'Colour of the day box\'s outline',
    date_box_border_width: 'How thick the day box\'s outline is, in pixels: zero leaves it borderless',
    date_box_radius: 'How rounded the day box\'s corners are, in pixels',
    date_box_opacity: 'How solid the day box\'s fill is: 0 is transparent, 100 is opaque',

    head: 'Which value is the newest one; the older ones wrap around behind it',
    values: 'The numbers to draw, separated by commas',
    align: 'Where the text or the parts sit inside the widget: left, centred, or right',
    bg: 'Background colour, drawn instead of the base style\'s fill',
    border_color: 'Colour of the border',
    camera_distance: 'How far the camera sits from the model',
    checked: 'Whether it starts switched on',
    color: 'Colour to draw it in',
    corner_radius: 'How round the corners are, in pixels',
    count: 'How many items there are to mark',
    d: 'SVG path data, e.g. "M 0 0 L 32 32 Z"',
    decimals: 'Digits after the decimal point',
    digits: 'How many digits to show, including the sign',
    disabled_bg: 'Background while it cannot be used',
    disabled_fg: 'Foreground while it cannot be used',
    disabled_text: 'Label colour while it cannot be used',
    end_angle: 'Where the arc stops, in degrees clockwise from the top',
    fade: 'Whether the items fade out towards the edges',
    frame_inset: 'Pixels between the arc\'s frame and the arc itself',
    fg: 'Colour of the part that fills or moves: a progress bar\'s fill, a slider\'s knob',
    fill: 'Fill colour',
    fit: 'How the image is fitted into its box',
    focused_bg: 'Background while it has focus',
    focused_fg: 'Foreground while it has focus',
    focused_text: 'Label colour while it has focus',
    font:
        'A font for the text: one the crate ships, or one this screen declares under Fonts. The two travel ' +
        'by different markup, and only some widgets read either',
    fov: 'Field of view, in degrees',
    hour: 'Hour of the day',
    indicator: 'Whether the position indicator is shown',
    invert: 'Draw the glyph inverted',
    is_12h: 'Use a 12-hour clock',
    is_pm: 'Whether it is the afternoon',
    item_step: 'Pixels between one item and the next',
    label: 'Text shown beside the control',
    major_ticks: 'How many long tick marks to draw',
    mask_bottom: 'How many pixels to fade at the bottom edge',
    mask_top: 'How many pixels to fade at the top edge',
    max: 'Largest value it accepts',
    message: 'The body text',
    min: 'Smallest value it accepts',
    minor_ticks: 'How many short ticks to draw between the long ones',
    minute: 'Minute of the hour',
    mode: 'How it is drawn',
    p1x: 'How far point 1 sits across the box, 0 to 1000. Drag the point on the canvas to place it by eye',
    p1y: 'How far point 1 sits down the box, 0 to 1000. Drag the point on the canvas to place it by eye',
    p2x: 'How far point 2 sits across the box, 0 to 1000. Drag the point on the canvas to place it by eye',
    p2y: 'How far point 2 sits down the box, 0 to 1000. Drag the point on the canvas to place it by eye',
    p3x: 'How far point 3 sits across the box, 0 to 1000. Drag the point on the canvas to place it by eye',
    p3y: 'How far point 3 sits down the box, 0 to 1000. Drag the point on the canvas to place it by eye',
    pitch: 'Tilt up or down, in degrees',
    pressed_bg: 'Background while it is pressed',
    pressed_fg: 'Foreground while it is pressed',
    pressed_text: 'Label colour while it is pressed',
    pulse: 'Brightness of the highlight, from 0 to 255',
    roll: 'Rotation about the viewing axis, in degrees',
    selected: 'Index of the chosen item, counting from zero',
    selection:
        'How a finger picks an item: a flick turns the wheel one item, or a touch selects the bar it lands on',
    shading: 'How the surfaces are shaded',
    shift: 'Scroll offset, in pixels',
    src: 'File to load, relative to the project root',
    start_angle: 'Where the arc starts, in degrees clockwise from the top',
    stroke: 'Outline colour',
    style:
        'A base look from the crate: plain, panel, progress or button. It carries the background, border, ' +
        'shadow and corner radius, so it is what gives a widget an appearance its own properties do not',
    stroke_width: 'Width of the outline, in pixels',
    text: 'The words it shows',
    text_color: 'Colour of the text drawn on it',
    'label.text_color': 'Colour of the words: painted from the widget\'s style, since the markup has no colour attribute for a label',
    threshold: 'Brightness at which a pixel counts as ink, from 0 to 255',
    time: 'The time it shows, as text',
    show_clock: 'Whether the clock is drawn at all',
    clock_align: 'Whether the clock sits in the centre or at the right, where right-aligned features stack',
    show_battery: 'Whether the battery gauge is drawn at all',
    battery_align: 'Whether the gauge sits in the centre or at the right, where right-aligned features stack',
    battery_pin:
        'The ADC input the battery voltage is measured on. The list is the chosen board\'s own ADC pins; a pin ' +
        'the board already uses names what it is used for',
    battery_scale:
        'What to multiply the pin voltage by to get the battery voltage: 2 for a divider that halves it, ' +
        '1 when the battery is measured directly',
    font_scale: 'How much to magnify every feature, from 1 to 4 (1.5 is half again)',
    clock_color: 'Colour of the clock; the style\'s text colour when unset',
    battery_color: 'Colour of the gauge; red at 15 % or less and green while charging when unset',
    'status_bar.label':
        'The text on the left edge. Your code can replace it at run time with ' +
        'design.status_bar().set_status_bar_label("..."), which is how a bar shows the network it joined',
    'status_bar.time':
        'What the clock shows until the firmware hands over the real time, which it does on its own once ' +
        'the design draws a bar with a clock',
    tint: 'Colour to draw it in',
    title: 'Heading text',
    type: 'Which kind of message it is',
    unit: 'Suffix shown after the number',
    value: 'The value it shows',
    visible: 'Whether this part is drawn',
    yaw: 'Rotation about the vertical axis, in degrees',
};

/** The properties whose meaning depends on the widget they belong to. */
const TAG_PROPERTY_HELP: Record<string, string> = {
    // The keypad's six surfaces, named for what they are on the glass rather than for their field.
    'keypad.text_color': 'The line being typed, and the cursor under the character it will overwrite',
    'keypad.key_color': 'The face of a key that types a character',
    'keypad.legend_color': 'The character drawn on a key',
    'keypad.pressed_key_color': 'The face of the key under a finger, and of the Caps key while capitals are locked',
    'keypad.accent_color': 'Shift, Caps, the mode key, Backspace, Clear and Enter',
    'keypad.entry_face': 'The inside of the entry box',
    'keypad.entry_border': 'The line around the entry box',
    'keypad.mode': 'Which key set a new keypad starts with; the mode key cycles at run time',
    'keypad.shift': 'Whether letters start in upper case -- the Caps Lock at power-on',
    'checkbox.box_size': 'Zero keeps the crate\'s own rule: the row height, up to eight pixels',
    'arc.arc_radius': 'Zero fits the arc to the widget\'s shorter side',
    'busy_wheel.phase': 'One full turn is 0 to 1; feed it from your animation clock',
    'plotter.head': 'Which value is the newest one; the older ones wrap around behind it',
    'text_lines.gap':
        'Blank pixels between one entry and the next. A long entry still takes as many rows as it needs, '
        + 'so the entry below it moves down by that much whatever this says',
    'scale.start_angle': 'Degrees clockwise from the right, so 135 starts at the lower left and 270 at the top',
    'scale.mode': 'A dial, or a bar that runs down or across',
    'image.src':
        'A file in the project, which is embedded in the flash at build time, or `sd:NAME.BMP` to read it from ' +
        'the SD card as it is drawn (the card is read with short 8.3 names, from its root)',
    'rect.radius': 'Corner radius in pixels',
    'icon.scale': 'How much to enlarge the glyph',
    'circle.line_color': 'Colour of the circle\'s outline',
    'circle.line_thickness': 'Width of the outline, in pixels',
    'circle.fill': 'Whether the circle is filled',
    'circle.fill_color': 'Colour inside the circle',
    'mesh.scale': 'Size of the model',
    'icon.align': 'Where the glyph sits inside the box',
    'mesh.color': 'Base colour of the model',
    'line.color': 'Colour of the line',
    'yr_weather.lat': 'North-south position of the point the forecast is asked for; south is negative',
    'yr_weather.lon': 'East-west position of the point the forecast is asked for; east is positive',
    'yr_weather.alt': 'Height above sea level in metres at the point the forecast is asked for',
    'yr_weather.day_buttons':
        'Dock a "Day 0 / Day 1" bar along the widget\'s bottom; a tap on either half shows that ' +
        'day\'s readings on the face',
    'yr_weather.button_font': 'The face the two button labels wear; the widget\'s own font is the default',
    'yr_weather.button_color':
        'The ink the two button labels and the hairline round each button are drawn in; the hairline ' +
        'turns white for as long as a button is held',
    'yr_weather.button_scale':
        'How much larger the two button labels are drawn — 1.5 is half again as large; the bar grows to fit them',
};

/** One line of help per widget, shown as a tooltip in the Toolbox. */
const WIDGET_HELP: Record<string, string> = {
    clock: 'A clock face: hour and minute ticks, hour numbers and three hands',
    keypad: 'A touch keypad with an entry box: letters, digits and symbols',
    label: 'Plain text',
    text_lines: 'Read-only lines of text that fold to the panel width, written by your code',
    button: 'A pressable button, with a click event',
    toggle: 'A switch that stays on or off',
    checkbox: 'A tick box with a label',
    slider: 'A value dragged between a minimum and a maximum',
    dropdown: 'A closed list that opens to choose one option',
    roller: 'A wheel of options',
    spinbox: 'A number with up and down steps',
    number_picker: 'A number with a unit after it',
    time_picker: 'An hour and a minute',
    progress: 'A bar that fills to show a value',
    scale: 'A gauge, as a dial or a bar',
    arc: 'A sweeping arc',
    busy_wheel: 'A spinner for work in progress',
    yr_weather: 'Today and tomorrow for a place you name, with up to nine readings placed on its face',
    chart: 'A filled graph of a series of values',
    status_bar: 'A strip with a clock',
    content_indicator: 'Dots showing where you are in a set',
    crumbs: 'A trail of position markers',
    panel: 'A surface to put things on',
    dialog: 'A message box with a heading',
    table: 'Rows and columns of text',
    carousel: 'A scrolling row of options',
    image: 'A bitmap from a file in the project',
    icon: 'A glyph drawn from one or more parts',
    mesh: 'A 3D model, which your own code draws',
    spacer: 'Reserves space and draws nothing at all',
    rect: 'A rectangle of its own fill and stroke, painted by the crate from the cell rect',
    line: 'A line segment along the cell, in its own colour and thickness',
    circle: 'A circle the crate paints from the cell rect',
    triangle: 'A triangle whose three points you can drag anywhere in its box',
    path: 'A vector outline built from SVG path data',
    plotter: 'A scrolling trace of a series of values',
};

/** The help for one property of one widget, or `undefined` if it has none. */
export function propertyHelp(tag: string, property: string): string | undefined {
    return TAG_PROPERTY_HELP[`${tag}.${property}`] ?? PROPERTY_HELP[property];
}

/** The one-line description of a widget, for the Toolbox tooltip. */
export function widgetHelp(tag: string): string | undefined {
    return WIDGET_HELP[tag];
}
