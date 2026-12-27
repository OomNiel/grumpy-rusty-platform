import type { BoardProfile } from '../boards/types';
import { widgetSpec } from './catalog';
import { designCanvasSize, type DesignerDocument } from './model';

/**
 * What a design costs the board, estimated from the document alone.
 *
 * The Designer's `GuiContext` is a static cell whose size is the markup's exact widget count, and the
 * constructor builds one more copy in its frame before writing it through a pointer -- both copies are
 * taken from the main task's stack, which on the ESP32 is only what RWDATA has left. The numbers below
 * are the DWARF-measured per-node and fixed costs of that context, after the vendored crate capped the
 * per-class and per-history vectors (`STYLE_SLOTS = 8` in `crates/embedded-gui`):
 *
 * - per node: 528 B `WidgetNode` + 42 B of small per-node fields = 570 B. Before the cap the three
 *   `NODES`-sized vectors added 212 + 152 + 152 = 516 B per node; they are now fixed-size, so their
 *   8 slots each (8 × 516 = 4,128 B) moved into the fixed cost.
 * - fixed: 2,902 B measured at N = 29 before the cap, plus the 4,128 B of capped slots = 7,030 B.
 *
 * The estimate is deliberately coarse: it counts the Designer's own footprint and nothing else. The
 * board's RWDATA also holds the application's statics -- Wi-Fi buffers alone can take half of it --
 * so the measured ceiling for a real build is lower than what this module can see. The opt-in e2e
 * build guard is the check that sees the real `.bss` and frame; this one only warns.
 */

/** Bytes per node in `GuiContext` after the `STYLE_SLOTS` cap (DWARF: 528 `WidgetNode` + 42 small). */
export const GUI_BYTES_PER_NODE = 570;

/** Everything in `GuiContext` that does not scale with `NODES`: 2,902 B measured + 8 × 516 B capped slots. */
export const GUI_FIXED_BYTES = 7030;

/** The safety margin the verification recipe keeps between the frame and the end of the stack. */
export const SAFETY_MARGIN_BYTES = 8 * 1024;

/**
 * The stack source the board's RWDATA offers, per chip (esp-hal `memory.x`), when it is known.
 *
 * Only the ESP chips have a published figure; the RP boards' stack comes from their own linker
 * scripts and per-board memory layouts, which this estimate does not model, so they get no budget
 * and no warning rather than a wrong one.
 */
const STACK_BYTES_BY_CHIP: Readonly<Record<string, number>> = {
    esp32: 196_608,
    esp32s3: 342_784,
};

/**
 * The Designer's estimated footprint in bytes: the context's fixed and per-node costs, the damage
 * scratch it double-buffers, and the small per-widget extras the measurement folded in.
 *
 * Native widgets (the ones the crate draws itself, outside the markup's node budget) do not count.
 */
export function designerBytes(document: DesignerDocument): number {
    const nodes = document.widgets.filter((w) => widgetSpec(w.tag)?.native !== true).length;
    const canvas = designCanvasSize(document.panelWidth, document.panelHeight, document.rotation);
    const scratch = Math.min(4096, Math.max(256, canvas.width * 4)) * 2;
    return GUI_FIXED_BYTES + nodes * GUI_BYTES_PER_NODE + scratch + 4 * nodes + 130;
}

/** The board's stack source in bytes, or `undefined` when no published figure exists for its chip. */
export function boardStackBytes(board: BoardProfile | undefined): number | undefined {
    if (board === undefined || board.kind !== 'esp') {
        return undefined;
    }
    return STACK_BYTES_BY_CHIP[board.espChip];
}

/**
 * The budget warning for a design, empty when the design fits or the board has no published budget.
 *
 * Reported, never enforced: like the touch and SD warnings beside it, this is a decision the user is
 * allowed to make -- the estimate is coarse and the real ceiling depends on the app's own statics --
 * but not a silent one.
 */
export function budgetProblems(document: DesignerDocument, board: BoardProfile | undefined): string[] {
    const stack = boardStackBytes(board);
    if (stack === undefined) {
        return [];
    }
    const bytes = designerBytes(document);
    if (bytes + SAFETY_MARGIN_BYTES <= stack) {
        return [];
    }
    const kb = (n: number): string => `${Math.round(n / 1024)} KB`;
    return [
        `The design's estimated memory (${kb(bytes)}) exceeds ${board?.name ?? 'this board'}'s stack ` +
        `budget (${kb(stack)} of RWDATA, minus an ${kb(SAFETY_MARGIN_BYTES)} safety margin). The design ` +
        'may not fit at boot -- consider fewer widgets, a smaller panel, or a board with more RAM. ' +
        'This is a rough estimate: the app\'s own statics (Wi-Fi and the like) also come out of the ' +
        'same budget.',
    ];
}