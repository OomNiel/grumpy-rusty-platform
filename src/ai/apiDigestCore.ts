/* The project's own API notes — the pure half: which crates, which URLs, how much text, when it is stale.
 *
 * WHY. The model was handed `esp-hal = { version = "~1.2.2" }` in its prompt and still answered with esp-hal
 * 0.16 code (`ClockControl::boot_defaults`, `Peripherals::take()`), because it knows the 2024 API and not the
 * 2025 one. That is a knowledge gap no sampler setting closes — but it *is* closeable by showing the model two
 * or three pages of the real documentation for the versions in its own `Cargo.toml`.
 *
 * WHAT IT IS NOT. A cache of docs.rs, or a substitute for reading them. The digest is a few hundred characters
 * per crate, written once into the project as `.rusty/api-notes.md` (ignored by git), and refreshed when the
 * dependency list changes. The tools are still there for anything deeper: `fetch_web_page` on the exact URL
 * printed at the top of the file.
 *
 * Pure functions first — choosing crates, building URLs, trimming pages and deciding staleness are all
 * testable without a network — with one host function that fetches and writes.
 */

import * as fs from 'fs';
import * as path from 'path';

/** Where the notes live inside a project. */
export const DIGEST_RELATIVE_PATH = path.join('.rusty', 'api-notes.md');

/** Characters kept from each page, and from the whole digest: a local model's window is small. */
export const DIGEST_PER_PAGE = 900;
export const DIGEST_MAX = 3000;

export interface CrateRef {
    name: string;
    /** As spelled in `Cargo.toml`, cleaned of cargo's operators (`~1.2.2` -> `1.2.2`). Absent for a path dep. */
    version?: string;
}

/**
 * The crates whose documentation is worth the tokens, in order.
 *
 * These are the ones that change shape between releases and that this platform's templates depend on; a
 * utilities crate (`log`, `static_cell`) has nothing in its docs a model does not already know.
 */
const PRIORITY = ['esp-hal', 'esp-radio', 'esp-rtos', 'embassy-net', 'mipidsi', 'embedded-gui'];

/** Read the dependency list out of a `Cargo.toml`, without a TOML parser (the shapes here are simple). */
export function crateRefs(cargoToml: string): CrateRef[] {
    const refs: CrateRef[] = [];
    let inDeps = false;
    for (const raw of String(cargoToml ?? '').split(/\r?\n/)) {
        const line = raw.trim();
        if (line.startsWith('[')) {
            inDeps = /^\[(?:target\.[^\]]+\.)?dependencies\]$/.test(line);
            continue;
        }
        if (!inDeps || !line || line.startsWith('#')) continue;
        const match = /^([A-Za-z0-9_-]+)\s*=\s*(.+)$/.exec(line);
        if (!match) continue;
        const [, name, value] = match;
        if (!name || !value) continue;
        refs.push({ name, version: cleanVersion(value) });
    }
    return refs;
}

/** `"~1.2.2"` -> `1.2.2`; `{ version = "^0.9", features = [...] }` -> `0.9`; a path or git dep -> undefined. */
export function cleanVersion(value: string): string | undefined {
    const inline = /\bversion\s*=\s*"([^"]+)"/.exec(value);
    const plain = /^"([^"]+)"/.exec(value.trim());
    const raw = inline?.[1] ?? plain?.[1];
    if (!raw) return undefined;
    const cleaned = raw.replace(/^[\^~=<>=\s]+/, '').trim();
    return cleaned === '' || cleaned === '*' ? undefined : cleaned;
}

/** The docs.rs root for one crate, which is where the "Items" list and the type index are. */
export function docsUrl(ref: CrateRef): string {
    const version = ref.version ?? 'latest';
    return `https://docs.rs/${ref.name}/${version}/${ref.name}/`;
}

/**
 * Which crates to fetch: the priority ones the project actually uses, then the rest, up to `max`.
 *
 * Crates without a version are skipped when they are path dependencies — the template vendors its own forks,
 * and their docs.rs page does not exist.
 */
export function chooseDigestCrates(refs: CrateRef[], max = 3): CrateRef[] {
    const byName = new Map(refs.map((ref) => [ref.name, ref] as const));
    const chosen: CrateRef[] = [];
    for (const name of PRIORITY) {
        const ref = byName.get(name);
        if (ref?.version) chosen.push(ref);
        if (chosen.length >= max) return chosen;
    }
    for (const ref of refs) {
        if (!ref.version || chosen.some((entry) => entry.name === ref.name)) continue;
        chosen.push(ref);
        if (chosen.length >= max) break;
    }
    return chosen;
}

/** A page's text, flattened and cut to what is worth carrying in a prompt. */
export function trimPage(text: string, limit = DIGEST_PER_PAGE): string {
    const flat = String(text ?? '')
        .replace(/\r/g, '')
        .split('\n')
        .map((line) => line.trimEnd())
        .filter((line, index, all) => line !== '' || all[index - 1] !== '')
        .join('\n')
        .trim();
    return flat.length <= limit ? flat : `${flat.slice(0, limit).trimEnd()}\n…`;
}

/** One markdown file from the fetched pages, with the exact URLs so the model can go deeper itself. */
export function assembleDigest(pages: { url: string; text: string }[], limit = DIGEST_MAX): string {
    const parts: string[] = [];
    let used = 0;
    for (const page of pages) {
        const body = trimPage(page.text);
        const block = `## ${page.url}\n\n${body}\n`;
        if (used + block.length > limit) break;
        parts.push(block);
        used += block.length;
    }
    return parts.join('\n');
}

/**
 * The line that makes the file self-invalidating: the crate versions it was built from.
 *
 * A digest that silently describes last week's `esp-hal` is worse than none — the model would trust a stale
 * signature with the same confidence as a current one.
 */
export function digestHeader(refs: CrateRef[]): string {
    return `<!-- api-notes: ${refs.map((ref) => `${ref.name}@${ref.version ?? 'path'}`).join(', ')} -->`;
}

/** True when the notes do not match this dependency list, or are missing. */
export function isDigestStale(notes: string | undefined, refs: CrateRef[]): boolean {
    const text = String(notes ?? '').trim();
    if (!text) return true;
    const first = (text.split('\n')[0] ?? '').trim();
    return first !== digestHeader(refs).trim();
}

/** The prompt section, or '' when there are no notes to show. */
export function digestPrompt(notes: string | undefined): string {
    const text = String(notes ?? '').trim();
    if (!text) return '';
    return (
        'The project\'s own API notes — the current documentation for the crate versions in its Cargo.toml. '
        + 'Trust these signatures over your memory, and `fetch_web_page` their URLs when you need more:\n\n'
        + text
    );
}

/** `.rusty/` is a cache, not source: keep it out of the project's commits. */
export function ensureRustyIgnored(root: string): void {
    const file = path.join(root, '.gitignore');
    const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (/(^|\n)\s*\/?\.rusty(\/|\/\*\*)?\s*(\r?\n|$)/.test(text)) return;
    const separator = text === '' || text.endsWith('\n') ? '' : '\n';
    try {
        fs.writeFileSync(file, `${text}${separator}.rusty/\n`, 'utf8');
    } catch {
        /* a read-only project is not a reason to fail the turn */
    }
}

