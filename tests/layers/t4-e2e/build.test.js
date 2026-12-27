'use strict';

/**
 * t4-e2e (opt-in): really compile generated projects with the real toolchain.
 *
 *   node tests/runner.js --e2e
 *
 * Downloads crates and takes minutes, so it is not part of the default run. It is
 * the only layer that proves the templates are buildable and linkable — everything
 * faster is a proxy. For wireless boards it also downloads the CYW43 blobs through
 * the pinned URLs and verifies the pinned SHA-256 hashes, so a bad pin fails here
 * rather than in someone's project.
 *
 * A shared CARGO_TARGET_DIR across the matrix means the heavy dependencies
 * (embassy-net, cyw43) are compiled once instead of six times.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { test, skip, ok, equal, fail, runtimeSkip } = require('../../lib/harness');
const { compiled, repoRoot } = require('../../lib/harness');
const { installFirmware } = require('../../lib/firmware');

const { boardById } = compiled('boards/catalog');
const { generateProjectFiles, requiredFirmware } = compiled('generate/files');
const { findExecutable, augmentedEnv } = compiled('util/exec');
const { VENDORED_CRATES } = compiled('designer/vendored');
const { starterDocument } = compiled('designer/generate');
const { designerBytes } = compiled('designer/budget');

const WORK_ROOT = path.join(repoRoot(), 'tests', 'out', 'e2e');
// Explicit, and shared with t5-hil: an ambient CARGO_TARGET_DIR must never be able
// to redirect the output, and heavy dependencies are then compiled only once.
const TARGET_DIR = path.join(repoRoot(), 'tests', 'out', 'cargo-target');
const BUILD_TIMEOUT_MS = 25 * 60 * 1000;

/**
 * What we build. Every wired board gets its only template; the wireless boards get
 * all three, on at least one of them, so the Bluetooth dependency set and the
 * LED-only variant are both compiled for real.
 */
const BUILD_MATRIX = [
    { board: 'pico', template: 'blinky' },
    { board: 'pico2', template: 'blinky' },
    { board: 'picow', template: 'blinky' },
    { board: 'picow', template: 'wifi' },
    { board: 'picow', template: 'wifi-bluetooth' },
    { board: 'pico2w', template: 'wifi' },
    // The Designer build is the one that sees the real .bss and frame of a design (see the
    // stack-budget test below); the ESP side would need the xtensa toolchain, the Pico fits here.
    { board: 'pico', template: 'designer' },
];

async function writeProject(boardId, template) {
    const board = boardById(boardId);
    const projectName = `e2e-${boardId}-${template}`;
    const dir = path.join(WORK_ROOT, projectName);
    fs.rmSync(dir, { recursive: true, force: true });

    for (const file of generateProjectFiles({ board, projectName, template })) {
        const target = path.join(dir, file.path);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, file.content, 'utf8');
    }

    // A Designer project's Cargo.toml patches the GUI crates to `codegen/`, where the project
    // wizard copies them from the extension; the e2e build has to do the same copying itself.
    if (template === 'designer') {
        for (const crate of VENDORED_CRATES) {
            fs.cpSync(
                path.join(repoRoot(), 'crates', crate),
                path.join(dir, 'codegen', crate),
                { recursive: true },
            );
        }
    }

    const blobNames = requiredFirmware(board, template).map((blob) => blob.fileName);
    if (blobNames.length > 0) {
        await installFirmware(dir, blobNames);
    }
    return { dir, projectName };
}

function tail(text, lines = 25) {
    return text.split('\n').slice(-lines).join('\n');
}

const cargo = findExecutable('cargo');

if (!cargo) {
    test('t4-e2e requires cargo', () => {
        skip('cargo is not installed', 'install the Rust toolchain to enable this layer');
    });
} else {
    for (const { board, template } of BUILD_MATRIX) {
        const boardName = boardById(board).name;
        test(`a generated ${boardName} / ${template} project compiles`, async () => {
            const { dir, projectName } = await writeProject(board, template);
            const target = boardById(board).target;

            const result = spawnSync(cargo, ['build'], {
                cwd: dir,
                env: augmentedEnv({ CARGO_TARGET_DIR: TARGET_DIR }),
                encoding: 'utf8',
                timeout: BUILD_TIMEOUT_MS,
            });

            if (result.error) {
                runtimeSkip(`cargo build could not run: ${result.error.message}`);
            }
            if (result.status !== 0) {
                fail(
                    `cargo build exited with ${result.status}\n` +
                    `      project: ${dir}\n` +
                    `      --- stderr (tail) ---\n      ${tail(result.stderr || '').split('\n').join('\n      ')}\n` +
                    `      --- stdout (tail) ---\n      ${tail(result.stdout || '').split('\n').join('\n      ')}`,
                );
            }

            // Cargo names the default binary after the package name, hyphens intact.
            const artefact = path.join(TARGET_DIR, target, 'debug', projectName);
            ok(
                fs.existsSync(artefact),
                `expected the ELF artefact at ${artefact}\n      found: ${fs.readdirSync(path.dirname(artefact)).join(', ')}`,
            );
            const size = fs.statSync(artefact).size;
            ok(size > 10_000, `ELF looks too small (${size} bytes)`);
            equal(result.status, 0);
        });
    }

    test('a wireless build with the firmware baked in is much larger than a wired one', () => {
        const wired = path.join(TARGET_DIR, 'thumbv6m-none-eabi', 'debug', 'e2e-pico-blinky');
        const wireless = path.join(TARGET_DIR, 'thumbv6m-none-eabi', 'debug', 'e2e-picow-wifi');
        if (!fs.existsSync(wired) || !fs.existsSync(wireless)) {
            runtimeSkip('run the matrix first (missing artefacts)');
        }
        const wiredSize = fs.statSync(wired).size;
        const wirelessSize = fs.statSync(wireless).size;
        ok(
            wirelessSize > wiredSize,
            `the CYW43 firmware alone is 231 KB, so the wireless image should be bigger ` +
            `(wired ${wiredSize}, wireless ${wirelessSize})`,
        );
        ok(
            wirelessSize > 231_077,
            `a wireless image must at least contain the 231 KB firmware (got ${wirelessSize})`,
        );
    });

    // ------------------------------------------------------- the Designer's stack budget, measured

    /**
     * The symbol table as a map of name -> { value, size }, from `readelf -s`.
     *
     * `readelf` rather than `nm` because the symbols that matter here -- cortex-m-rt's `_stack_start`
     * and `_ebss`, the Designer's static cell -- are local, and plain `nm` hides those.
     */
    function elfSymbols(elf) {
        const readelf = findExecutable('readelf');
        if (readelf === undefined) {
            return undefined;
        }
        const out = spawnSync(readelf, ['-s', '-W', elf], { encoding: 'utf8' });
        if (out.status !== 0) {
            return undefined;
        }
        const symbols = new Map();
        for (const line of out.stdout.split('\n')) {
            const m = line.match(/^\s*\d+:\s+([0-9a-f]+)\s+(\d+)\s+(\S+)\s+\S+\s+\S+\s+\S+\s+(.+?)\s*$/);
            if (m !== null) {
                symbols.set(m[4], { value: parseInt(m[1], 16), size: parseInt(m[2], 10), type: m[3] });
            }
        }
        return symbols;
    }

    /**
     * The frame size of the function at `address`, from the call frame information.
     *
     * `readelf --debug-dump=frames-interp` prints one FDE per function with its pc range and the
     * CFA rules inside it; after the prologue has allocated the frame the CFA is `sp + N`, so the
     * largest `r13+N` in the FDE is the frame's size. Returns `undefined` when the function has no
     * FDE (no CFI for it) or no readelf at all.
     */
    function frameSizeAt(elf, address) {
        const readelf = findExecutable('readelf');
        if (readelf === undefined) {
            return undefined;
        }
        const out = spawnSync(readelf, ['--debug-dump=frames-interp', elf], { encoding: 'utf8' });
        if (out.status !== 0) {
            return undefined;
        }
        const target = address & ~1; // the Thumb bit is not part of the address
        let best;
        let fdeStart = -1;
        let fdeEnd = -1;
        let fdeMax;
        const flush = () => {
            if (fdeStart <= target && target < fdeEnd && fdeMax !== undefined && (best === undefined || fdeMax > best)) {
                best = fdeMax;
            }
            fdeMax = undefined;
        };
        for (const line of out.stdout.split('\n')) {
            const fde = line.match(/FDE\s.*pc=([0-9a-f]+)\.\.([0-9a-f]+)/);
            if (fde !== null) {
                flush();
                fdeStart = parseInt(fde[1], 16);
                fdeEnd = parseInt(fde[2], 16);
                continue;
            }
            const cfa = line.match(/r13\+(\d+)/);
            if (cfa !== null && fdeStart >= 0) {
                const n = parseInt(cfa[1], 10);
                if (fdeMax === undefined || n > fdeMax) {
                    fdeMax = n;
                }
            }
        }
        flush();
        return best;
    }

    test('the Pico Designer build keeps the design in .bss and off the stack', () => {
        const elf = path.join(TARGET_DIR, 'thumbv6m-none-eabi', 'debug', 'e2e-pico-designer');
        if (!fs.existsSync(elf)) {
            runtimeSkip('run the matrix first (missing artefact)');
        }
        const symbols = elfSymbols(elf);
        if (symbols === undefined) {
            runtimeSkip('readelf is not available');
        }

        // The stack the main task has: cortex-m-rt's `_stack_start` down to the end of `.bss`.
        // The symbol is `__ebss` (double underscore), not `_ebss`.
        const stackStart = symbols.get('_stack_start');
        const ebss = symbols.get('__ebss');
        if (stackStart === undefined || ebss === undefined) {
            fail(`the ELF has no _stack_start/__ebss symbols (found ${symbols.size} symbols)`);
        }
        const stack = stackStart.value - ebss.value;
        ok(stack > 16 * 1024, `the stack region looks too small (${stack} bytes)`);

        // The design itself: the static cell it is built into. Its size is the real .bss footprint
        // the budget estimate in designer/budget.ts predicts -- this is the measurement that keeps
        // the estimate honest.
        const cellName = [...symbols.keys()].find((name) => name.includes('DESIGN_CELL'));
        if (cellName === undefined) {
            fail('the ELF has no DESIGN_CELL symbol -- the design is not in a static any more?');
        }
        const cell = symbols.get(cellName);
        // The same starter document the generated project is born with: the default panel
        // (st7789, 240x240) at rotation 0 -- see generate/files.ts.
        const estimate = designerBytes(starterDocument({
            boardId: 'pico',
            panelWidth: 240,
            panelHeight: 240,
            rotation: 0,
        }));
        ok(
            cell.size > estimate * 0.5 && cell.size < estimate * 2,
            `DESIGN_CELL is ${cell.size} bytes, the budget estimate says ${estimate} -- ` +
            'the estimate and the crate have drifted apart',
        );

        // The frame that holds the design while it is built: the main embassy task poll function.
        // The doc's recipe measures this function's frame, not `new_in_place` (which may be inlined).
        // A by-value constructor would put a whole second copy of the GuiContext here.
        const taskName = [...symbols.keys()].find((name) => name.includes('embassy_main_task_inner_function'));
        if (taskName === undefined) {
            fail('the ELF has no embassy_main_task_inner_function symbol -- the task shape changed?');
        }
        const frame = frameSizeAt(elf, symbols.get(taskName).value);
        if (frame === undefined) {
            runtimeSkip('the ELF carries no call frame information for the main task');
        }
        ok(
            stack - frame >= 8 * 1024,
            `the stack (${stack} bytes) minus the main task frame (${frame} bytes) leaves ` +
            `${stack - frame} bytes, under the 8 KB the verification recipe keeps`,
        );
    });
}
