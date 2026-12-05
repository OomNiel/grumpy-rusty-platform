/* The assistant's tools: file system and terminal access on the local machine.

A model that may only answer from what it is told cannot fix what it cannot see.
These tools let it read and write files on this machine and run commands in the
terminal, so a question like "is there a main.rs?" or "run cargo check" can be
answered from reality instead of from guesswork.

The tools are opt-in (`rustyPlatform.assistant.tools`) and sandboxed to the open
workspace: nothing outside a workspace folder is reachable, and every command is
capped in time and output so a runaway model cannot fill the transcript or pin
the machine. Nothing is written behind the developer's back — every tool result
comes back to the model as part of the conversation, and the model still writes
no code unless the developer asks it to.
*/

import * as path from 'path';
import * as vscode from 'vscode';
import { augmentedEnv, execFileFn, type ExecResult } from '../util/exec';
import { buildProject } from './cargoBuild';
import { buildReport, buildRequestMode } from './cargoMessages';
import { espEnv } from '../commands/terminal';
import { readActiveProject } from '../project/activeProject';
import {
    type AssistantConfig,
    type ChatMessage,
    type ChatOutcome,
    type Tool,
    type ToolCall,
    parseTextToolCalls
} from './assistant';
import { chatWithRescue } from './editor';
import { log } from './log';

/** The most bytes a single tool result may contribute to the transcript. */
const MAX_RESULT_BYTES = 50_000;

/** The most bytes a single file read may return. */
const MAX_FILE_BYTES = 200_000;

/** The longest a single command may run. */
const MAX_COMMAND_MS = 60_000;

/** The most tool-calling steps one conversation turn may take. */
const MAX_STEPS = 10;

/** The tools the assistant offers, each with its JSON schema. The model picks when to use them. */
export const TOOLS: Tool[] = [
    {
        type: 'function',
        function: {
            name: 'read_file',
            description: 'Read the contents of a file inside the open workspace. Use this to see what a file contains before changing it.',
            parameters: {
                type: 'object',
                properties: {
                    path: { type: 'string', description: 'Path of the file to read, relative to the workspace folder or absolute.' }
                },
                required: ['path'],
                additionalProperties: false
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'write_file',
            description: 'Write text to a file inside the open workspace, creating it and any missing parent folders. Use this only when the developer asked for a file to be created or changed.',
            parameters: {
                type: 'object',
                properties: {
                    path: { type: 'string', description: 'Path of the file to write, relative to the workspace folder or absolute.' },
                    content: { type: 'string', description: 'The complete text to write into the file.' }
                },
                required: ['path', 'content'],
                additionalProperties: false
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'list_directory',
            description: 'List the entries of a directory inside the open workspace, with each entry marked as a file or a directory.',
            parameters: {
                type: 'object',
                properties: {
                    path: { type: 'string', description: 'Path of the directory to list, relative to the workspace folder or absolute.' }
                },
                required: ['path'],
                additionalProperties: false
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'build_project',
            description:
                'Build the open project with its own toolchain and return what the compiler said. Use this instead ' +
                'of saying you cannot build: it is the same cargo build the palette runs, with the ESP toolchain ' +
                'environment when the project needs it. Pass release: true for a release build, check: true for ' +
                'the much faster cargo check (everything except link errors).',
            parameters: {
                type: 'object',
                properties: {
                    release: { type: 'boolean', description: 'Build with --release: the optimized firmware that gets flashed. This always builds, whatever mode says.' },
                    mode: {
                        type: 'string',
                        enum: ['build', 'check'],
                        description: 'build (default) compiles and links the firmware; check only type-checks, which is much faster but produces nothing to flash. Ignored when release is true.'
                    },
                    cwd: { type: 'string', description: 'The project folder, relative to the workspace folder or absolute. Defaults to the open project.' }
                },
                required: [],
                additionalProperties: false
            }
        }
    },
    {
        type: 'function',
        function: {
            name: 'run_command',
            description: 'Run one command in a shell inside the open workspace and return its exit code, stdout and stderr. Use this for builds, checks and other terminal work the developer asked for.',
            parameters: {
                type: 'object',
                properties: {
                    command: { type: 'string', description: 'The shell command to run.' },
                    cwd: { type: 'string', description: 'The directory to run in, relative to the workspace folder or absolute. Defaults to the workspace folder.' }
                },
                required: ['command'],
                additionalProperties: false
            }
        }
    }
];

/** One tool result, addressed back to the call by id. */
export interface ToolResult {
    id: string;
    name: string;
    output: string;
    ok: boolean;
}

/** Reported once when the model wrote a call out as text, so the panel can explain what it is seeing. */
export type TextToolCallNotice = (count: number) => void;

/** Turns whatever the model sent as arguments into a value, or explains why it cannot be read. */
function parseArgs<T>(text: string): T {
    try {
        return JSON.parse(text) as T;
    } catch {
        throw new Error(`The tool arguments were not valid JSON: ${text}`);
    }
}

/** Resolves a path the model named into a real path inside the open workspace, or refuses it. */
function resolveWorkspacePath(filePath: string): string | undefined {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders || folders.length === 0) return undefined;
    const first = folders[0];
    if (!first) return undefined;
    const inside = (resolved: string, folderRoot: string): boolean =>
        resolved === folderRoot || resolved.startsWith(folderRoot + path.sep);
    const candidate = path.isAbsolute(filePath)
        ? filePath
        : path.resolve(first.uri.fsPath, filePath);
    const resolved = path.normalize(candidate);
    for (const folder of folders) {
        if (inside(resolved, folder.uri.fsPath)) return resolved;
    }
    return undefined;
}

/** Read a file inside the workspace and return its text, truncated if it is very large. */
async function readFile(filePath: string): Promise<string> {
    const fsPath = resolveWorkspacePath(filePath);
    if (!fsPath) throw new Error(`"${filePath}" is outside the open workspace, so I cannot read it.`);
    const uri = vscode.Uri.file(fsPath);
    const stat = await vscode.workspace.fs.stat(uri);
    if (stat.type !== vscode.FileType.File) throw new Error(`"${filePath}" is not a file.`);
    const data = await vscode.workspace.fs.readFile(uri);
    const text = Buffer.from(data).toString('utf8');
    if (text.length <= MAX_FILE_BYTES) return text;
    return `${text.slice(0, MAX_FILE_BYTES)}\n… (file truncated at ${MAX_FILE_BYTES} bytes)`;
}

/** List a directory inside the workspace, one entry per line, files and directories marked. */
async function listDirectory(dirPath: string): Promise<string> {
    const fsPath = resolveWorkspacePath(dirPath);
    if (!fsPath) throw new Error(`"${dirPath}" is outside the open workspace, so I cannot list it.`);
    const uri = vscode.Uri.file(fsPath);
    const stat = await vscode.workspace.fs.stat(uri);
    if (stat.type !== vscode.FileType.Directory) throw new Error(`"${dirPath}" is not a directory.`);
    const entries = await vscode.workspace.fs.readDirectory(uri);
    const lines = entries
        .map(([name, type]) => `${type === vscode.FileType.Directory ? 'dir' : 'file'}  ${name}`)
        .sort();
    return lines.length ? lines.join('\n') : '(empty)';
}

/** Write text to a file inside the workspace, creating parent folders as needed. */
async function writeFile(filePath: string, content: string): Promise<string> {
    const fsPath = resolveWorkspacePath(filePath);
    if (!fsPath) throw new Error(`"${filePath}" is outside the open workspace, so I cannot write it.`);
    const uri = vscode.Uri.file(fsPath);
    await vscode.workspace.fs.createDirectory(vscode.Uri.file(path.dirname(fsPath)));
    await vscode.workspace.fs.writeFile(uri, Buffer.from(content, 'utf8'));
    return `Wrote ${content.length} byte${content.length === 1 ? '' : 's'} to "${filePath}".`;
}

/** Run one shell command inside the workspace and return its exit code and output. */
async function runCommand(command: string, cwd?: string): Promise<string> {
    let workDir: string | undefined;
    if (cwd) {
        workDir = resolveWorkspacePath(cwd);
        if (!workDir) throw new Error(`"${cwd}" is outside the open workspace, so I cannot run there.`);
    } else {
        workDir = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    }
    const shell = process.platform === 'win32' ? 'cmd.exe' : '/bin/sh';
    const shellArg = process.platform === 'win32' ? '/c' : '-c';
    const result: ExecResult = await execFileFn(shell, [shellArg, command], {
        cwd: workDir,
        env: augmentedEnv(),
        timeoutMs: MAX_COMMAND_MS
    });
    let out = `exit code ${result.code}`;
    if (result.stdout) out += `\nstdout:\n${result.stdout}`;
    if (result.stderr) out += `\nstderr:\n${result.stderr}`;
    if (result.notFound) out = `shell not found: ${shell}\n${out}`;
    if (out.length > MAX_RESULT_BYTES) out = `${out.slice(0, MAX_RESULT_BYTES)}\n… (output truncated)`;
    return out;
}

/**
 * The folder a build should run in: the one the model named, else the project the window has open, else the
 * first workspace folder. Never outside the workspace, for the same reason every other path is checked.
 */
async function projectFolder(cwd?: string): Promise<string> {
    if (cwd) {
        const resolved = resolveWorkspacePath(cwd);
        if (!resolved) throw new Error(`"${cwd}" is outside the open workspace, so I cannot build there.`);
        return resolved;
    }
    const project = await readActiveProject();
    const folder = project?.folder.fsPath ?? vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!folder) throw new Error('No folder is open, so there is no project to build.');
    return folder;
}

/**
 * Build the project in-process and answer with what cargo said.
 *
 * In-process rather than through the palette's build command on purpose: that one runs in a terminal, where the
 * model cannot read the result, and a model told "build succeeded" without the output would invent the rest.
 * `espEnv()` is passed for the same reason the terminal path passes it — an ESP project cannot link without the
 * Xtensa toolchain on PATH, and a build that dies in `build.rs` yields no diagnostics at all.
 */
async function buildTheProject(release: boolean, check: boolean, cwd?: string): Promise<string> {
    const folder = await projectFolder(cwd);
    const mode = check ? 'check' : 'build';
    const label = `cargo ${mode}${release ? ' --release' : ''}`;
    const result = await buildProject(folder, { mode, release, env: espEnv() });
    return buildReport(result, { label, maxBytes: MAX_RESULT_BYTES });
}

/** Run one tool call the model asked for, and say what happened. */
async function executeTool(call: ToolCall): Promise<ToolResult> {
    let output = '';
    let ok = true;
    try {
        switch (call.name) {
            case 'read_file': {
                const { path } = parseArgs<{ path: string }>(call.arguments);
                output = await readFile(path);
                break;
            }
            case 'write_file': {
                const { path, content } = parseArgs<{ path: string; content: string }>(call.arguments);
                output = await writeFile(path, content);
                break;
            }
            case 'list_directory': {
                const { path } = parseArgs<{ path: string }>(call.arguments);
                output = await listDirectory(path);
                break;
            }
            case 'run_command': {
                const { command, cwd } = parseArgs<{ command: string; cwd?: string }>(call.arguments);
                output = await runCommand(command, cwd);
                break;
            }
            case 'build_project': {
                // `release` wins over a check: a release image only exists if it was built (see `buildRequestMode`).
                const args = parseArgs<{ release?: boolean; mode?: string; check?: boolean; cwd?: string }>(call.arguments);
                const mode = buildRequestMode(args);
                output = await buildTheProject(mode === 'build' && args.release === true, mode === 'check', args.cwd);
                break;
            }
            default:
                throw new Error(`Unknown tool "${call.name}".`);
        }
    } catch (error) {
        ok = false;
        output = error instanceof Error ? error.message : String(error);
    }
    return { id: call.id, name: call.name, output, ok };
}

/**
 * One turn of tool-assisted chat: ask the model, run whatever tools it asks for,
 * feed the results back, and repeat until the model answers with text or the step
 * budget runs out.
 *
 * `chatWithRescue` resolves the endpoint (starting a bundled runtime or a
 * llama-server when needed) for every request, so the tool loop inherits the same
 * "the extension gets a model running" behaviour as a plain question.
 */
export async function chatWithTools(
    cfg: AssistantConfig,
    messages: ChatMessage[],
    opts: {
        onToken?: (text: string) => void;
        onProgress?: (progress: import('./assistant').ChatProgress) => void;
        onReasoning?: (chars: number) => void;
        /** Reported each time the model asks for a tool, before it runs. */
        onToolCall?: (call: ToolCall) => void;
        /** Reported each time a tool result comes back, before it is sent to the model. */
        onToolResult?: (result: ToolResult) => void;
        /**
         * Reported once when the model answered with a tool call written as text — the server it is talking to
         * has no native tool calling — so the panel can say why the call appeared in the transcript.
         */
        onTextToolCall?: TextToolCallNotice;
        /** Reported while a request is being rescued (starting a server, and so on). */
        onStep?: (message: string) => void;
        signal?: AbortSignal;
    } = {}
): Promise<ChatOutcome> {
    let current = [...messages];
    let last: ChatOutcome = { text: '', reasoning: '' };
    const offered = TOOLS.map((tool) => tool.function.name);
    for (let step = 0; step < MAX_STEPS; step += 1) {
        const outcome = await chatWithRescue(cfg, current, {
            onToken: opts.onToken,
            onProgress: opts.onProgress,
            onReasoning: opts.onReasoning,
            onStep: opts.onStep,
            signal: opts.signal,
            tools: TOOLS
        });
        last = outcome;
        // A server without native tool calling hands the call back as prose ("<tools>…</tools>" plus a JSON
        // object). Executing it is the difference between the feature working and the model being told no.
        const written = outcome.toolCalls?.length ? [] : parseTextToolCalls(outcome.text, offered);
        const calls = outcome.toolCalls?.length ? outcome.toolCalls : written;
        if (!calls || calls.length === 0) return last;
        if (written.length) {
            log(`assistant: the model wrote ${written.length} tool call${written.length === 1 ? '' : 's'} as text; running them`);
            opts.onTextToolCall?.(written.length);
        }
        log(`assistant: the model asked for ${calls.length} tool call${calls.length === 1 ? '' : 's'}`);
        // The calls must come back as the assistant's own message: OpenAI-compatible servers reject a `tool`
        // result that does not answer a call in the conversation, so the parent has to be part of the request.
        current.push({
            role: 'assistant',
            // A written-out call *is* the text: sending it back as content as well would show the model its own
            // JSON twice, once as prose and once as a call.
            content: written.length ? '' : outcome.text,
            tool_calls: calls.map((call) => ({
                id: call.id,
                type: 'function',
                function: { name: call.name, arguments: call.arguments }
            }))
        });
        for (const call of calls) {
            opts.onToolCall?.(call);
            const result = await executeTool(call);
            opts.onToolResult?.(result);
            current.push({
                role: 'tool',
                content: result.ok ? result.output : `Tool error: ${result.output}`,
                tool_call_id: call.id
            });
        }
    }
    // The model kept asking for tools past the budget: say so rather than looping for ever.
    last.text = (last.text ? `${last.text}\n\n` : '') + `(Tool use stopped: the model asked for more than ${MAX_STEPS} steps.)`;
    return last;
}