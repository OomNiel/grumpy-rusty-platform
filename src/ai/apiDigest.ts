/* The project's own API notes: what the crates it uses actually look like today (asked 2026-12-08).
 *
 * WHY. The model was handed `esp-hal = { version = "~1.2.2" }` in its prompt and still answered with esp-hal
 * 0.16 code, because it knows the 2024 API and not the 2025 one. That is a knowledge gap no sampler setting
 * closes — but it *is* closeable by showing the model two or three pages of the real documentation for the
 * versions in its own `Cargo.toml`.
 *
 * This file is the host half (network + `vscode`); the choice of crates, the URLs, the trimming and the
 * staleness rule are in `apiDigestCore.ts`, where the suite can drive them without a network.
 */

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { fetchWebPage } from './webSearch';
import { log } from './log';
import {
    DIGEST_PER_PAGE,
    DIGEST_RELATIVE_PATH,
    assembleDigest,
    chooseDigestCrates,
    crateRefs,
    digestHeader,
    docsUrl,
    ensureRustyIgnored,
    isDigestStale
} from './apiDigestCore';

export * from './apiDigestCore';

/**
 * The notes for this project, fetched once per dependency list.
 *
 * `allowNetwork` is the **Internet on** switch: without it the existing notes are used (or nothing is), because
 * fetching documentation sends the crate names to docs.rs — the same promise the web tools make.
 */
export async function ensureApiDigest(
    folder: vscode.Uri,
    cargoToml: string,
    allowNetwork: boolean
): Promise<string | undefined> {
    const refs = crateRefs(cargoToml);
    if (refs.length === 0) return undefined;
    const file = path.join(folder.fsPath, DIGEST_RELATIVE_PATH);
    let existing: string | undefined;
    try {
        existing = fs.readFileSync(file, 'utf8');
    } catch {
        existing = undefined;
    }
    if (existing && !isDigestStale(existing, refs)) return existing;
    if (!allowNetwork) return existing;
    const crates = chooseDigestCrates(refs);
    if (crates.length === 0) return existing;
    const pages: { url: string; text: string }[] = [];
    for (const ref of crates) {
        const url = docsUrl(ref);
        try {
            const page = await fetchWebPage(url, DIGEST_PER_PAGE + 500);
            pages.push({ url, text: page.text });
        } catch (error) {
            // A docs.rs outage must not fail the request: the model still has the tools.
            log(`API notes: could not read ${url} (${error instanceof Error ? error.message : String(error)})`);
        }
    }
    if (pages.length === 0) return existing;
    const digest = `${digestHeader(refs)}\n\n${assembleDigest(pages)}\n`;
    try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, digest, 'utf8');
        ensureRustyIgnored(folder.fsPath);
        log(`API notes: wrote ${path.basename(file)} for ${crates.map((ref) => `${ref.name}@${ref.version}`).join(', ')}`);
    } catch (error) {
        log(`API notes: could not write ${file} (${error instanceof Error ? error.message : String(error)})`);
    }
    return digest;
}
