/**
 * The designer's editing state: a document, and the undo history around it.
 *
 * Everything the canvas does to a design goes through here, and it is a pure module -- no DOM, no `vscode` --
 * for two reasons. The obvious one is that the rules are then testable in the t1 layer rather than only by
 * clicking. The less obvious one is that the canvas and the extension both need them: the frontend decides
 * what a drag means, and the extension has to validate and write what comes back, so a single implementation
 * is the only way the two cannot disagree.
 *
 * Undo is a stack of whole documents. That is more memory than a command log and it is worth it: documents
 * are small (a widget is a dozen numbers), and "replace the document" cannot get *partially* applied the way
 * an inverted operation can. Since a drag produces an edit per mouse-move, consecutive edits to the same
 * widget and the same kind coalesce into one undo step -- otherwise dragging a button once would take forty
 * presses of Ctrl+Z to undo.
 */

import {
    type DesignerChildren,
    type DesignerDocument,
    type DesignerFont,
    type DesignerIconPart,
    type DesignerWidget,
    type DesignerView,
    type TriangleBox,
    TRIANGLE_POINT_NAMES,
    createDocument,
    defaultChildren,
    defaultProps,
    designCanvasSize,
    designViews,
    isFontId,
    isRustIdentifier,
    placeWidget,
    startViewId,
    triangleFromVertices,
    triangleVertices,
    uniqueWidgetId,
    viewEnumName,
    widgetsInView,
    widgetViewId,
} from './model';
import { EVENT_SPECS, type DesignerEvent } from './catalog';
import type { LcdRotation } from '../display/rotation';
import type { Rect } from './grid';
import {
    type WeatherFieldId,
    type WeatherFieldOrientation,
    type WeatherFieldPlacement,
    WEATHER_FIELD_DEFAULT_COLOR,
    WEATHER_FIELD_DEFAULT_ORIENTATION,
    WEATHER_FIELD_DEFAULT_SIZE,
    WEATHER_FIELD_DEFAULT_TEXT_SCALE,
    WEATHER_FIELD_MAX_SIZE,
    WEATHER_FIELD_MAX_TEXT_SCALE,
    WEATHER_FIELD_MIN_SIZE,
    WEATHER_FIELD_MIN_TEXT_SCALE,
} from './weatherFields';

export interface DesignerState {
    document: DesignerDocument;
    /** Earlier documents, oldest first. The last entry is what one undo restores. */
    past: DesignerDocument[];
    /** Documents undone and not yet re-done. */
    future: DesignerDocument[];
    /**
     * What the last edit was, in the form `kind:id`. A new edit with the same key replaces the top of the
     * undo stack instead of pushing, which is what keeps a drag to one undo step.
     */
    lastKey?: string;
}

export function initialState(document: DesignerDocument): DesignerState {
    return { document, past: [], future: [] };
}

/** A new document for a board, with the screen id derived from the project name. */
export function newDocument(options: {
    boardId: string;
    panelWidth: number;
    panelHeight: number;
    rotation: LcdRotation;
    screenId: string;
}): DesignerState {
    return initialState(createDocument(options));
}

export function canUndo(state: DesignerState): boolean {
    return state.past.length > 0;
}

export function canRedo(state: DesignerState): boolean {
    return state.future.length > 0;
}

export function undo(state: DesignerState): DesignerState {
    const previous = state.past[state.past.length - 1];
    if (previous === undefined) {
        return state;
    }
    return {
        document: previous,
        past: state.past.slice(0, -1),
        future: [state.document, ...state.future],
        // Undoing ends any coalescing run, so the next edit starts a new step.
        lastKey: undefined,
    };
}

export function redo(state: DesignerState): DesignerState {
    const next = state.future[0];
    if (next === undefined) {
        return state;
    }
    return {
        document: next,
        past: [...state.past, state.document],
        future: state.future.slice(1),
        lastKey: undefined,
    };
}

/**
 * Applies an edit, recording it for undo.
 *
 * `key` is what coalesces a run of edits: while consecutive edits share it, they collapse into one undo
 * step. Pass `undefined` for edits that are always their own step, such as adding or deleting a widget.
 */
function edit(
    state: DesignerState,
    key: string | undefined,
    change: (document: DesignerDocument) => DesignerDocument,
): DesignerState {
    const document = change(state.document);
    if (document === state.document) {
        // Nothing changed: recording it would make Ctrl+Z appear to do nothing.
        return state;
    }
    const coalesce = key !== undefined && key === state.lastKey;
    return {
        document,
        past: coalesce ? state.past : [...state.past, state.document],
        // Any edit at all invalidates the redo branch.
        future: [],
        lastKey: key,
    };
}

/**
 * Replaces one widget, leaving every other and the screen alone.
 *
 * A replacement that changes nothing hands the *original* document back, which is what lets `edit` notice
 * there was no edit. Without it, every operation that rebuilt a widget would look like a change: a drag that
 * ends where it started, or a property set to the value it already had, would each take a place in the undo
 * history and make Ctrl+Z appear to do nothing.
 */
function withWidget(
    document: DesignerDocument,
    id: string,
    change: (widget: DesignerWidget) => DesignerWidget,
): DesignerDocument {
    const index = document.widgets.findIndex((widget) => widget.id === id);
    if (index === -1) {
        return document;
    }
    const existing = document.widgets[index];
    if (existing === undefined) {
        return document;
    }
    const changed = change(existing);
    if (JSON.stringify(changed) === JSON.stringify(existing)) {
        return document;
    }
    const widgets = [...document.widgets];
    widgets[index] = changed;
    return { ...document, widgets };
}

/**
 * Adds a widget of the given tag at a point, keeping it inside the canvas.
 *
 * `view` is the view being edited: a control dropped while a tab is open belongs to that tab, not to the
 * first view. It is left off for the first view, exactly as `assignView` leaves it off, so a single-view
 * design keeps the file it always had.
 */
export function addWidget(
    state: DesignerState,
    tag: string,
    x: number,
    y: number,
    view?: string,
): DesignerState {
    const canvas = canvasOf(state.document);
    const placed = placeWidget(tag, x, y, canvas);
    return edit(state, undefined, (document) => {
        const views = designViews(document);
        const widget: DesignerWidget = {
            id: uniqueWidgetId(document, tag),
            tag,
            ...placed,
            props: defaultProps(tag),
            events: [],
            children: defaultChildren(tag),
        };
        // Reported 2026-11-22: a control dropped on a second view landed on the main view, because the drop
        // never named the tab the canvas was showing. An id the design does not have is not a view, and the
        // first view's id is redundant -- a widget that names nothing already belongs to it.
        const target =
            view !== undefined && view !== views[0]?.id && views.some((entry) => entry.id === view)
                ? view
                : undefined;
        return {
            ...document,
            widgets: [...document.widgets, target === undefined ? widget : { ...widget, view: target }],
        };
    });
}

/** Moves a widget. Consecutive moves of the same widget are one undo step. */
export function moveWidget(state: DesignerState, id: string, x: number, y: number): DesignerState {
    const canvas = canvasOf(state.document);
    return edit(state, `move:${id}`, (document) =>
        withWidget(document, id, (widget) => ({
            ...widget,
            x: clamp(Math.round(x), 0, canvas.width - widget.width),
            y: clamp(Math.round(y), 0, canvas.height - widget.height),
        })),
    );
}

/**
 * Places a forecast item on a weather widget, at a point relative to the widget's own top-left.
 *
 * Clamped inside the widget: an item belongs to the widget's face, and one dragged off it would be
 * invisible with no way to get it back but the file. Adding the same field twice is refused -- the
 * widget draws one of each, and a second entry would be a duplicate on the canvas and a validator
 * complaint. Consecutive edits of the same item coalesce through the `field:` edit keys, so a drag
 * is one undo step however many move events it produced.
 */
export function addWeatherField(state: DesignerState, id: string, field: WeatherFieldId, x: number, y: number): DesignerState {
    return edit(state, undefined, (document) => withWidget(document, id, (widget) => {
        if (widget.tag !== 'yr_weather') {
            return widget;
        }
        const fields = widget.fields ?? [];
        if (fields.some((item) => item.field === field)) {
            return widget;
        }
        const item: WeatherFieldPlacement = {
            field,
            x: clamp(Math.round(x), 0, Math.max(0, widget.width - 1)),
            y: clamp(Math.round(y), 0, Math.max(0, widget.height - 1)),
            size: WEATHER_FIELD_DEFAULT_SIZE,
            color: WEATHER_FIELD_DEFAULT_COLOR,
            text_scale: WEATHER_FIELD_DEFAULT_TEXT_SCALE,
            orientation: WEATHER_FIELD_DEFAULT_ORIENTATION,
        };
        return { ...widget, fields: [...fields, item] };
    }));
}

/** Patches one placed item, leaving the rest of the list and the widgets around it alone. */
function patchWeatherField(
    widget: DesignerWidget,
    field: WeatherFieldId,
    patch: Partial<WeatherFieldPlacement>,
): DesignerWidget {
    const fields = (widget.fields ?? []).map((item) => (item.field === field ? { ...item, ...patch } : item));
    return { ...widget, fields };
}

/** Moves a placed item, keeping it inside the widget. Consecutive moves of one item are one undo step. */
export function moveWeatherField(
    state: DesignerState,
    id: string,
    field: WeatherFieldId,
    x: number,
    y: number,
): DesignerState {
    return edit(state, `fieldmove:${id}:${field}`, (document) => withWidget(document, id, (widget) => {
        if (widget.tag !== 'yr_weather') {
            return widget;
        }
        return patchWeatherField(widget, field, {
            x: clamp(Math.round(x), 0, Math.max(0, widget.width - 1)),
            y: clamp(Math.round(y), 0, Math.max(0, widget.height - 1)),
        });
    }));
}

/** Resizes a placed item's icon square, clamped to the same range the panel offers. */
export function resizeWeatherField(state: DesignerState, id: string, field: WeatherFieldId, size: number): DesignerState {
    return edit(state, `fieldsize:${id}:${field}`, (document) => withWidget(document, id, (widget) => {
        if (widget.tag !== 'yr_weather') {
            return widget;
        }
        return patchWeatherField(widget, field, {
            size: clamp(Math.round(size), WEATHER_FIELD_MIN_SIZE, WEATHER_FIELD_MAX_SIZE),
        });
    }));
}

/** Sets a placed item's value-text magnification, clamped to the panel's range. */
export function setWeatherFieldTextScale(
    state: DesignerState,
    id: string,
    field: WeatherFieldId,
    scale: number,
): DesignerState {
    return edit(state, `fieldtext:${id}:${field}`, (document) => withWidget(document, id, (widget) => {
        if (widget.tag !== 'yr_weather') {
            return widget;
        }
        const clamped = clamp(scale, WEATHER_FIELD_MIN_TEXT_SCALE, WEATHER_FIELD_MAX_TEXT_SCALE);
        return patchWeatherField(widget, field, {
            text_scale: Math.round(clamped * 100) / 100,
        });
    }));
}

/**
 * Sets a placed item's value-text orientation: the side of the icon the value reads on. A discrete
 * pick from the panel's list, like the colour input, so no coalescing key.
 */
export function setWeatherFieldOrientation(
    state: DesignerState,
    id: string,
    field: WeatherFieldId,
    orientation: WeatherFieldOrientation,
): DesignerState {
    return edit(state, undefined, (document) => withWidget(document, id, (widget) => {
        if (widget.tag !== 'yr_weather') {
            return widget;
        }
        return patchWeatherField(widget, field, { orientation });
    }));
}

/** Recolours a placed item. The panel's colour input fires once per pick, so no coalescing key. */
export function setWeatherFieldColor(state: DesignerState, id: string, field: WeatherFieldId, color: string): DesignerState {
    return edit(state, undefined, (document) => withWidget(document, id, (widget) => {
        if (widget.tag !== 'yr_weather') {
            return widget;
        }
        return patchWeatherField(widget, field, { color });
    }));
}

/** Removes a placed item. Undo restores it, with its position, size and colour. */
export function removeWeatherField(state: DesignerState, id: string, field: WeatherFieldId): DesignerState {
    return edit(state, undefined, (document) => withWidget(document, id, (widget) => {
        if (widget.tag !== 'yr_weather' || widget.fields === undefined) {
            return widget;
        }
        return { ...widget, fields: widget.fields.filter((item) => item.field !== field) };
    }));
}

/** Resizes a widget, refusing anything smaller than a pixel or outside the canvas. */
export function resizeWidget(state: DesignerState, id: string, rect: Rect): DesignerState {
    const canvas = canvasOf(state.document);
    return edit(state, `resize:${id}`, (document) =>
        withWidget(document, id, (widget) => ({
            ...widget,
            x: clamp(Math.round(rect.x), 0, canvas.width - 1),
            y: clamp(Math.round(rect.y), 0, canvas.height - 1),
            width: clamp(Math.round(rect.width), 1, canvas.width - clamp(Math.round(rect.x), 0, canvas.width - 1)),
            height: clamp(Math.round(rect.height), 1, canvas.height - clamp(Math.round(rect.y), 0, canvas.height - 1)),
        })),
    );
}

/**
 * Places a triangle's three points, moving and growing its box to hold them.
 *
 * The box is the points' bounding rectangle, so this is how a vertex drag works: the dragged point is
 * wherever the pointer is, the other two stay on the pixels they were on, and the box follows them all. Doing
 * it in one operation rather than a move-then-resize pair keeps the document consistent at every step -- there
 * is no moment where a vertex is outside its own box -- and gives the whole drag one undo step.
 *
 * Every vertex is clamped into the canvas first, which is the one place a point could otherwise go: outside
 * it the widget is clipped by the engine, so a point placed there could never be reached again. Because the
 * box is then measured from the clamped pixels, the box cannot hang over the edge either.
 */
export function setTriangleGeometry(state: DesignerState, id: string, box: TriangleBox): DesignerState {
    const canvas = canvasOf(state.document);
    const pixels = triangleVertices({
        x: Math.round(box.x),
        y: Math.round(box.y),
        width: Math.max(1, Math.round(box.width)),
        height: Math.max(1, Math.round(box.height)),
        points: box.points,
    }).map((vertex) => ({
        x: clamp(vertex.x, 0, canvas.width - 1),
        y: clamp(vertex.y, 0, canvas.height - 1),
    }));
    const geometry = triangleFromVertices(pixels);
    const props: Record<string, string | number | boolean> = {};
    TRIANGLE_POINT_NAMES.forEach((name, index) => {
        const value = geometry.points[index];
        if (value !== undefined) {
            props[name] = value;
        }
    });
    return edit(state, `triangle:${id}`, (document) =>
        withWidget(document, id, (widget) => ({
            ...widget,
            x: geometry.x,
            y: geometry.y,
            width: geometry.width,
            height: geometry.height,
            props: { ...widget.props, ...props },
        })),
    );
}

export function removeWidget(state: DesignerState, id: string): DesignerState {
    return edit(state, undefined, (document) => ({
        ...document,
        widgets: document.widgets.filter((widget) => widget.id !== id),
    }));
}

/**
 * Copies a widget, placing the copy a little down and right of the original.
 *
 * The offset is what makes the copy visible: on top of the original it would look like nothing happened, and a
 * drag from there would then move the wrong one of the two. The name is made free the same way a new widget's
 * is.
 */
export function duplicateWidget(state: DesignerState, id: string): DesignerState {
    const canvas = canvasOf(state.document);
    return edit(state, undefined, (document) => {
        const source = document.widgets.find((widget) => widget.id === id);
        if (source === undefined) {
            return document;
        }
        const offset = 8;
        const copy: DesignerWidget = {
            ...source,
            // Named after the widget it copies, not after its kind: a copy of `title` becoming `label` reads as
            // a different thing entirely. (A test caught exactly that.)
            id: uniqueWidgetId(document, source.id),
            x: Math.min(source.x + offset, Math.max(0, canvas.width - source.width)),
            y: Math.min(source.y + offset, Math.max(0, canvas.height - source.height)),
            ...copyWidgetContents(source),
        };
        return { ...document, widgets: [...document.widgets, copy] };
    });
}

/**
 * A widget's contents, deep enough that editing the copy cannot touch the original.
 *
 * The properties and the events are flat, so a shallow copy of each is the whole job; the body is the one that
 * nests (`table` rows, icon `parts`), which is why it is spelled out rather than delegated to a JSON round trip.
 */
function copyWidgetContents(
    source: DesignerWidget,
): Pick<DesignerWidget, 'props' | 'events' | 'children' | 'fields'> {
    return {
        props: { ...source.props },
        events: [...source.events],
        // The placed forecast items nest one level, so a copy gets its own list of its own entries:
        // dragging an item on the copy must not move it on the original.
        fields: source.fields === undefined ? undefined : source.fields.map((item) => ({ ...item })),
        children:
            source.children === undefined
                ? undefined
                : source.children.kind === 'parts'
                    ? { kind: 'parts', parts: source.children.parts.map((part) => ({ ...part })) }
                    : source.children.kind === 'options'
                        ? { kind: 'options', values: [...source.children.values] }
                        : source.children.kind === 'lines'
                            ? { kind: 'lines', values: [...source.children.values] }
                            : {
                                kind: 'table',
                                headers: [...source.children.headers],
                                rows: source.children.rows.map((row: readonly string[]) => [...row]),
                            },
    };
}

/** Renames a widget. The validator is what rejects a name the generated code cannot carry. */
export function renameWidget(state: DesignerState, id: string, newId: string): DesignerState {
    return edit(state, undefined, (document) =>
        withWidget(document, id, (widget) => ({ ...widget, id: newId })),
    );
}

/** Sets one property. Typing in a field coalesces into one undo step per property. */
export function setProperty(
    state: DesignerState,
    id: string,
    name: string,
    value: string | number | boolean,
): DesignerState {
    return edit(state, `prop:${id}:${name}`, (document) =>
        withWidget(document, id, (widget) => ({
            ...widget,
            props: { ...widget.props, [name]: value },
        })),
    );
}

/** Adds or removes the code-behind handler for one event. */
export function toggleEvent(state: DesignerState, id: string, event: DesignerEvent): DesignerState {
    return edit(state, undefined, (document) =>
        withWidget(document, id, (widget) => {
            const on = widget.events.includes(event);
            const events = on
                ? widget.events.filter((candidate) => candidate !== event)
                : [...widget.events, event];
            const action = EVENT_SPECS[event].action;
            if (action === undefined) {
                return { ...widget, events };
            }
            // An event the generated code answers itself carries its destination as a property. Ticking it
            // picks a view that is not the one the widget is on -- so the design is valid the moment it is
            // ticked -- and unticking it drops the property, so nothing stale is left pointing at a view.
            const props = { ...widget.props };
            if (on) {
                delete props[action.targetProperty];
            } else {
                const own = widgetViewId(document, widget);
                const elsewhere = designViews(document).find((view) => view.id !== own);
                props[action.targetProperty] = elsewhere?.id ?? '';
            }
            return { ...widget, events, props };
        }),
    );
}

/** Where a widget's `navigate` click goes. Kept apart from `setProperty` so the panel edits it as an event. */
export function setNavigateTarget(state: DesignerState, id: string, target: string): DesignerState {
    return setProperty(state, id, EVENT_SPECS.navigate.action?.targetProperty ?? 'navigate_to', target);
}

/**
 * Moves a widget one place up or down the drawing order.
 *
 * The array *is* the z-order: the markup is emitted in this order and the engine draws in the order it reads,
 * so the last widget is on top. Reordering the array is therefore the whole operation, and it keeps the
 * document free of a separate z field that could disagree with it.
 */
export function reorderWidget(state: DesignerState, id: string, direction: 'up' | 'down'): DesignerState {
    return edit(state, undefined, (document) => {
        const index = document.widgets.findIndex((widget) => widget.id === id);
        const target = direction === 'up' ? index + 1 : index - 1;
        if (index === -1 || target < 0 || target >= document.widgets.length) {
            return document;
        }
        const widgets = [...document.widgets];
        const moved = widgets[index];
        const displaced = widgets[target];
        if (moved === undefined || displaced === undefined) {
            return document;
        }
        widgets[index] = displaced;
        widgets[target] = moved;
        return { ...document, widgets };
    });
}

/**
 * Adds a font declaration, with a free name.
 *
 * The name is what widgets refer to and what the generated Rust constant is made from, so it is given a plain
 * identifier rather than anything derived from the file path.
 */
export function addFont(state: DesignerState): DesignerState {
    return edit(state, undefined, (document) => {
        const fonts = document.fonts ?? [];
        const taken = new Set(fonts.map((font) => font.id));
        let id = 'font';
        for (let n = 2; taken.has(id); n += 1) {
            id = `font_${n}`;
        }
        const font: DesignerFont = { id, src: '', chars: '' };
        return { ...document, fonts: [...fonts, font] };
    });
}

/**
 * Declares a font from a chosen BDF file and points a widget at it, in one undo step.
 *
 * This is what the `...` next to a widget's Font dropdown does. It is one step rather than two because the
 * declaration and the reference are only meaningful together: half of it would be a font nothing uses, or a
 * reference to a font that does not exist yet, and Ctrl+Z on either alone would be a puzzle.
 *
 * The id is derived from the file name so the declaration list reads like the folder it came from, and made
 * unique rather than refused -- choosing the same file twice is a duplicate the user meant to make.
 */
export function declareFontFromPath(
    state: DesignerState,
    widgetId: string,
    path: string,
    extra: FontExtras = {},
    property = 'font',
): DesignerState {
    return edit(state, undefined, (document) => {
        const { document: declared, id } = withFontDeclaration(document, path, extra);
        return {
            ...declared,
            widgets: declared.widgets.map((widget) =>
                widget.id === widgetId
                    ? { ...widget, props: { ...widget.props, [property]: id } }
                    : widget,
            ),
        };
    });
}

/** What an imported font brings with it: the face it was drawn from, and the size it was drawn at. */
export interface FontExtras {
    source?: string;
    size?: number;
}

/**
 * Declares a font file on the screen, without pointing any widget at it.
 *
 * The importer's case: the file is new, and the panel should list it so the user can pick it. `chars` is
 * empty, which the code generator reads as "every character" -- an imported face is not a shot counter.
 */
export function addFontDeclaration(
    state: DesignerState,
    path: string,
    extra: FontExtras = {},
): DesignerState {
    return edit(state, undefined, (document) => withFontDeclaration(document, path, extra).document);
}

/**
 * Appends a declaration to a document, and says what it was called.
 *
 * The pure half of both entry points above, so a caller that has more to change in the same step -- pointing
 * a widget at the font, which is what choosing a file from the Font list means -- stays one undo away from
 * where it started rather than two.
 */
function withFontDeclaration(
    document: DesignerDocument,
    path: string,
    extra: FontExtras = {},
): { document: DesignerDocument; id: string } {
    const stem = path.split(/[\\/]/).pop() ?? path;
    const cleaned = stem.replace(/\.(bdf|ttf|otf)$/i, '').replace(/[^A-Za-z0-9_]/g, '_');
    const base = isFontId(cleaned) ? cleaned : `font_${cleaned}`;
    const taken = new Set((document.fonts ?? []).map((font) => font.id));
    let id = isFontId(base) ? base : 'font';
    for (let n = 2; taken.has(id); n += 1) {
        id = `${base}_${n}`;
    }
    const font: DesignerFont = { id, src: path, chars: '', ...extra };
    return { document: { ...document, fonts: [...(document.fonts ?? []), font] }, id };
}

/** Removes a font, and clears the reference from any widget that named it. */
export function removeFont(state: DesignerState, id: string): DesignerState {
    return edit(state, undefined, (document) => ({
        ...document,
        fonts: (document.fonts ?? []).filter((font) => font.id !== id),
        // A widget left pointing at a font that no longer exists would be a validation error the user has to
        // find; clearing it is what deleting the font meant.
        widgets: document.widgets.map((widget) =>
            widget.props.font === id ? { ...widget, props: { ...widget.props, font: '' } } : widget,
        ),
    }));
}

/** Sets one field of a font declaration. */
export function setFontField(
    state: DesignerState,
    id: string,
    field: keyof DesignerFont,
    value: string,
): DesignerState {
    return edit(state, `font:${id}:${field}`, (document) => ({
        ...document,
        fonts: (document.fonts ?? []).map((font) => {
            if (font.id !== id) {
                return font;
            }
            if (field !== 'id') {
                return { ...font, [field]: value };
            }
            // Renaming a font has to rename it for the widgets that use it, or every reference breaks at once.
            return { ...font, id: value };
        }),
        widgets:
            field === 'id'
                ? document.widgets.map((widget) =>
                    widget.props.font === id
                        ? { ...widget, props: { ...widget.props, font: value } }
                        : widget,
                )
                : document.widgets,
    }));
}

/** Sets the option list, table body or icon parts of a widget that has one. */
export function setChildren(state: DesignerState, id: string, children: DesignerChildren): DesignerState {
    return edit(state, undefined, (document) =>
        withWidget(document, id, (widget) => ({ ...widget, children })),
    );
}

/** Replaces the icon parts. Coalesces, since a part's coordinates are edited like any other number. */
export function setIconParts(state: DesignerState, id: string, parts: DesignerIconPart[]): DesignerState {
    return edit(state, `parts:${id}`, (document) =>
        withWidget(document, id, (widget) => ({ ...widget, children: { kind: 'parts', parts } })),
    );
}

/** The screen-level fields: its id and theme. */
export function setScreenField(
    state: DesignerState,
    field: 'screenId' | 'theme',
    value: string,
): DesignerState {
    return edit(state, `screen:${field}`, (document) => ({ ...document, [field]: value }));
}

/** The rotation, which changes the canvas the document is designed against. */
export function setRotation(state: DesignerState, rotation: LcdRotation): DesignerState {
    return edit(state, undefined, (document) => ({ ...document, rotation }));
}

export function canvasOf(document: DesignerDocument): { width: number; height: number } {
    return designCanvasSize(document.panelWidth, document.panelHeight, document.rotation);
}

export function widgetById(document: DesignerDocument, id: string): DesignerWidget | undefined {
    return document.widgets.find((widget) => widget.id === id);
}

/**
 * The topmost widget containing a point.
 *
 * Topmost is the *last* widget in document order, because that is the order the engine draws in, so clicking
 * where two widgets overlap must select the one the user can see.
 *
 * `onlyView` restricts the search to one view, which is what the canvas passes: the widgets of the views that
 * are not on show are in the document but not on the glass, so a click must not land on one of them.
 */
export function widgetAt(
    document: DesignerDocument,
    x: number,
    y: number,
    onlyView?: string,
): DesignerWidget | undefined {
    for (let index = document.widgets.length - 1; index >= 0; index -= 1) {
        const widget = document.widgets[index];
        if (
            widget !== undefined &&
            (onlyView === undefined || widgetViewId(document, widget) === onlyView) &&
            x >= widget.x &&
            x < widget.x + widget.width &&
            y >= widget.y &&
            y < widget.y + widget.height
        ) {
            return widget;
        }
    }
    return undefined;
}

function clamp(value: number, low: number, high: number): number {
    return Math.max(low, Math.min(value, Math.max(low, high)));
}

// ---- views -------------------------------------------------------------------------------------------
//
// A view is a screenful of widgets shown one at a time. Everything below is a document edit, so adding,
// renaming, moving into and deleting a view are each one Ctrl+Z -- and the *rendering* of a view is not here
// at all: the board hides the widgets of the views it is not showing (see `emitUiRs`).

/** The views a design has, in the order the tabs show them. Never empty. */
export function viewsOf(document: DesignerDocument): DesignerView[] {
    return designViews(document);
}

/** A view id nothing uses: `view2`, `view3`… with `main` taken by the first. */
export function freeViewId(document: DesignerDocument): string {
    const taken = new Set(designViews(document).map((view) => view.id));
    for (let n = 2; ; n += 1) {
        const id = `view${n}`;
        if (!taken.has(id)) {
            return id;
        }
    }
}

/**
 * Adds an empty view.
 *
 * The label is the id by default, because a tab with no name is a tab the user cannot tell from its neighbour;
 * renaming is one double-click away.
 */
export function addView(state: DesignerState, id = freeViewId(state.document)): DesignerState {
    return edit(state, undefined, (document) => {
        const views = designViews(document);
        if (views.some((view) => view.id === id) || !isRustIdentifier(id)) {
            return document;
        }
        return { ...document, views: [...views, { id, label: id }] };
    });
}

/**
 * Renames a view's id, and everything that names it.
 *
 * Three things have to move together: the entry in `views`, the `view` field of each widget of that view, and
 * any `navigate` destination that points at it. Renaming only the first would leave the others pointing at a
 * name nothing has, which the validator reports as a problem on every save.
 */
export function renameView(state: DesignerState, from: string, to: string): DesignerState {
    return edit(state, undefined, (document) => renameViewIn(document, from, to));
}

/**
 * The document half of `renameView`, shared with the tab's one-step rename of id and caption.
 *
 * "A name two views cannot share" covers both spellings of one thing: the id itself, and the `View::` variant
 * the generated code builds from it, so renaming `settings` to `Settings` is refused when `settings` -- which
 * is already `View::Settings` -- is in use by another view.
 */
function renameViewIn(document: DesignerDocument, from: string, to: string): DesignerDocument {
    const views = designViews(document);
    if (
        !views.some((view) => view.id === from) ||
        from === to ||
        !isRustIdentifier(to) ||
        views.some((view) => view.id === to) ||
        views.some((view) => view.id !== from && viewEnumName(view.id) === viewEnumName(to))
    ) {
        return document;
    }
    return {
        ...document,
        views: views.map((view) => (view.id === from ? { ...view, id: to } : view)),
        widgets: document.widgets.map((widget) => {
            // Only a widget that *names* the view follows it: one with no `view` belongs to the first view, and
            // still does after the first view is renamed, so materialising the field would only grow the file.
            const next = widget.view === from ? { ...widget, view: to } : widget;
            return next.props.navigate_to === from
                ? { ...next, props: { ...next.props, navigate_to: to } }
                : next;
        }),
    };
}

/**
 * Renames a view from its tab: the caption, and the id as far as it can follow.
 *
 * The caption is what the tab (and the View picker, and the Events destination list) shows, so the caption is
 * what the user edits -- and a caption is free text: "Main screen" is a legal tab. The id, which names the
 * generated `View::` variant, follows the caption whenever it can take it, so typing `Settings` leaves one name
 * in the design instead of a tab that says one thing and a variant that says another. Reported 2026-11-22:
 * the field used to edit the id, and a caption that was not the id never moved, so a duplicated view's tab
 * looked unreachable. One edit, so one Ctrl+Z, whichever halves moved.
 */
export function renameViewWithLabel(state: DesignerState, from: string, label: string): DesignerState {
    return edit(state, undefined, (document) => {
        const views = designViews(document);
        const target = views.find((view) => view.id === from);
        const text = label.trim();
        if (target === undefined || text === '' || (target.label === '' ? target.id : target.label) === text) {
            return document;
        }
        const renamed = renameViewIn(document, from, text);
        const id = renamed === document ? from : text;
        return {
            ...renamed,
            views: designViews(renamed).map((view) => (view.id === id ? { ...view, label: text } : view)),
        };
    });
}

/**
 * Makes a view the one the board starts on.
 *
 * One flag and not a reordering: the tabs stay in the order the user arranged them, so the view a board boots
 * into can be the last tab. Clearing the others here is what keeps a hand-edited file's two flags from being
 * two start views -- the validator reports that case, and this is the edit that cannot produce it.
 */
export function setStartView(state: DesignerState, id: string): DesignerState {
    return edit(state, undefined, (document) => {
        const views = designViews(document);
        if (!views.some((view) => view.id === id) || startViewId(document) === id) {
            return document;
        }
        return {
            ...document,
            views: views.map((view) => {
                const next = { ...view };
                if (view.id === id) {
                    next.start = true;
                } else {
                    delete next.start;
                }
                return next;
            }),
        };
    });
}

/**
 * Copies a view and everything on it, right after the original.
 *
 * The copy is how a variant gets made: same widgets in the same places, new ids so both views can be on the
 * screen at once, and the copy is never the start view -- two of those is a design nobody meant to write.
 */
export function duplicateView(state: DesignerState, id: string): DesignerState {
    return edit(state, undefined, (document) => {
        const views = designViews(document);
        const source = views.find((view) => view.id === id);
        const copyId = freeViewId(document);
        if (source === undefined || views.some((view) => view.id === copyId) || !isRustIdentifier(copyId)) {
            return document;
        }
        // Ids have to be unique against the widgets already placed *and* against the copies made before them
        // in this same loop, so each copy is added to the document it is named in as it is named.
        const copies: DesignerWidget[] = [];
        for (const widget of widgetsInView(document, id)) {
            const taken = { ...document, widgets: [...document.widgets, ...copies] };
            copies.push({
                ...widget,
                ...copyWidgetContents(widget),
                // From the root name: a copy of a copy counts on (`title_2` becomes `title_3`) instead of
                // stacking suffixes the way naming the whole id would.
                id: uniqueWidgetId(taken, widget.id.replace(/_\d+$/, '')),
                // Explicitly the copy's view: the first view's widgets carry no `view` at all.
                view: copyId,
            });
        }
        const label = source.label === '' ? source.id : source.label;
        const next = [...views];
        next.splice(views.findIndex((view) => view.id === id) + 1, 0, { id: copyId, label: `${label} copy` });
        return { ...document, views: next, widgets: [...document.widgets, ...copies] };
    });
}

/** Renames only the tab's caption, which the generated code never reads. */
export function setViewLabel(state: DesignerState, id: string, label: string): DesignerState {
    return edit(state, `view:label:${id}`, (document) => {
        const views = designViews(document);
        if (!views.some((view) => view.id === id && view.label !== label)) {
            return document;
        }
        return { ...document, views: views.map((view) => (view.id === id ? { ...view, label } : view)) };
    });
}

/** Moves a widget into another view, which is the one gesture that makes a design more than a pile of layers. */
export function assignView(state: DesignerState, widgetId: string, viewId: string): DesignerState {
    return edit(state, undefined, (document) => {
        const views = designViews(document);
        if (!views.some((view) => view.id === viewId)) {
            return document;
        }
        // Naming the first view explicitly is redundant, and leaving it out keeps a design that has just been
        // given a second view from growing a field on every widget that never left the first one.
        const first = views[0]?.id;
        return withWidget(document, widgetId, (widget) => {
            const next = { ...widget };
            if (viewId === first) {
                delete next.view;
            } else {
                next.view = viewId;
            }
            return next;
        });
    });
}

/**
 * Removes a view and everything in it.
 *
 * The last view is kept: a design with no views has nowhere to put a widget, and the alternative -- an empty
 * document the user did not ask for -- is a worse answer to a slip of the mouse.
 */
export function removeView(state: DesignerState, id: string): DesignerState {
    return edit(state, undefined, (document) => {
        const views = designViews(document);
        if (views.length <= 1 || !views.some((view) => view.id === id)) {
            return document;
        }
        return {
            ...document,
            views: views.filter((view) => view.id !== id),
            widgets: document.widgets.filter((widget) => widgetViewId(document, widget) !== id),
        };
    });
}

