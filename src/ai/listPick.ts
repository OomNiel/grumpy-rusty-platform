/* A quick pick whose rows can carry their own action buttons, and that opens before the slow work is done.
 *
 * WHY THIS EXISTS. `window.showQuickPick` cannot render `QuickPickItem.buttons` — VS Code draws them only for
 * a picker made with `createQuickPick`. The model lists need one action per row ("Delete this model from this
 * machine…", "Remove from the model list…"), so they go through this wrapper: it shows the list, resolves with
 * the accepted row, and lets a row button run without closing the list so the caller can refresh the rows in
 * place (reopening would re-scan the machine).
 *
 * WHY IT CAN FILL ITSELF IN. Building a list of local models first asked LM Studio's `lms` helper, whose first
 * call of a session starts its service and can block for the whole 20-second timeout; the picker only appeared
 * after that, so clicking "Choose a local model…" looked like a dead button (reported 2026-12-07 against a real
 * ESP32 project). The picker is now shown first, with its own spinner (`busy`), and the rows that need the slow
 * probe are added by `afterShow` when they arrive.
 */

import * as vscode from 'vscode';

/** What `afterShow` is given to keep the already-open list in step with the slow work. */
export interface RowListHandle<T extends vscode.QuickPickItem> {
    /** Replaces the rows. A no-op once the list has been dismissed. */
    setItems(items: readonly T[]): void;
    /** The picker's own spinner — the list is open, and more rows are still coming. */
    setBusy(busy: boolean): void;
    /** The line under the input box: say what is being waited for, then what was found. */
    setPlaceHolder(text: string): void;
}

export interface RowListOptions<T extends vscode.QuickPickItem> {
    items: readonly T[];
    title: string;
    placeHolder?: string;
    prompt?: string;
    ignoreFocusOut?: boolean;
    matchOnDetail?: boolean;
    matchOnDescription?: boolean;
    /** Start with the picker's spinner on, for a list that `afterShow` is still filling in. */
    busy?: boolean;
    /**
     * A row's action button. `setItems` replaces the list while it is open — how a row that was just deleted
     * or removed disappears without closing the picker.
     */
    onItemButton?: (
        item: T,
        button: vscode.QuickInputButton,
        setItems: (items: readonly T[]) => void
    ) => Promise<void> | void;
    /**
     * Runs once the list is on screen, with the handles above. This is where a caller puts the work that must
     * not delay the picker — a discovery call with a slow service behind it, a filesystem walk — and adds the
     * rows it finds. Its promise is not awaited by the picker, and a rejection is swallowed so the open list
     * cannot be taken down by it.
     */
    afterShow?: (ui: RowListHandle<T>) => Promise<void> | void;
}

/** Shows `items`; resolves with the row the user accepted, or `undefined` when they dismissed the list. */
export function showRowList<T extends vscode.QuickPickItem>(opts: RowListOptions<T>): Promise<T | undefined> {
    const picker = vscode.window.createQuickPick<T>();
    picker.title = opts.title;
    if (opts.placeHolder !== undefined) picker.placeholder = opts.placeHolder;
    if (opts.prompt !== undefined) picker.prompt = opts.prompt;
    picker.ignoreFocusOut = opts.ignoreFocusOut ?? true;
    picker.matchOnDetail = opts.matchOnDetail ?? false;
    picker.matchOnDescription = opts.matchOnDescription ?? false;
    picker.busy = opts.busy === true;
    picker.items = opts.items;

    return new Promise<T | undefined>((resolve) => {
        let accepted: T | undefined;
        let busy = false;
        let closed = false;
        picker.onDidAccept(() => {
            accepted = picker.selectedItems[0] ?? picker.activeItems[0];
            picker.hide();
        });
        picker.onDidTriggerItemButton(async (event) => {
            // One action at a time: a second click while a confirmation dialog is open would start a second
            // delete of something that is already going away.
            if (!opts.onItemButton || busy) return;
            busy = true;
            picker.enabled = false;
            try {
                await opts.onItemButton(event.item, event.button, (items) => {
                    // The reader can dismiss the list while a confirmation dialog is open; setting items on a
                    // disposed picker throws, and nothing is left to update by then.
                    if (!closed) picker.items = items;
                });
            } finally {
                busy = false;
                // The reader may have dismissed the list while the dialog was open, which disposes the picker.
                if (!closed) picker.enabled = true;
            }
        });
        picker.onDidHide(() => {
            closed = true;
            resolve(accepted);
            picker.dispose();
        });
        picker.show();
        if (opts.afterShow) {
            const ui: RowListHandle<T> = {
                setItems: (items) => { if (!closed) picker.items = items; },
                setBusy: (value) => { if (!closed) picker.busy = value; },
                setPlaceHolder: (text) => { if (!closed) picker.placeholder = text; }
            };
            // Deliberately detached: the picker is already usable, and the caller's rows arrive when they do.
            void Promise.resolve()
                .then(() => opts.afterShow!(ui))
                .catch(() => undefined);
        }
    });
}
