import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { Lexer, Parser } from 'yaml';
import { inputBudget } from './input-budget-options.mjs';

export class InputLimitError extends Error {
    constructor(code, label, measured, limit, option) {
        super(`${code} ${label} ${measured} > ${limit}; ${option}`);
        this.publicDiagnostic = `${code} ${measured} > ${limit}; ${option}`;
    }
}
export function checkSize(size, label, limit = inputBudget().bytes) {
    if (size > limit)
        throw new InputLimitError(
            'INPUT_TOO_LARGE',
            label,
            size,
            limit,
            '--max-input-bytes'
        );
}
export function checkDepth(depth, label, limit = inputBudget().depth) {
    if (depth > limit)
        throw new InputLimitError(
            'INPUT_TOO_DEEP',
            label,
            depth,
            limit,
            '--max-input-depth'
        );
}
export function checkJsonDepth(text, label, limit = inputBudget().depth) {
    let level = 0,
        quoted = false,
        escaped = false;
    for (const ch of text) {
        if (quoted) {
            if (escaped) escaped = false;
            else if (ch === '\\') escaped = true;
            else if (ch === '"') quoted = false;
        } else if (ch === '"') quoted = true;
        else if (ch === '{' || ch === '[') checkDepth(++level, label, limit);
        else if (ch === '}' || ch === ']') level--;
    }
}
export function parseInputJson(bytes, label) {
    checkSize(Buffer.byteLength(bytes), label);
    const text = bytes.toString('utf8');
    checkJsonDepth(text, label);
    return JSON.parse(text);
}
export function checkYamlDepth(text, label, limit = inputBudget().depth) {
    const parser = new Parser();
    const visit = (token) => {
        const pending = [[token, 0]];
        while (pending.length) {
            const [node, parent] = pending.pop();
            if (!node || typeof node !== 'object') continue;
            const level =
                parent +
                Number(
                    ['block-map', 'block-seq', 'flow-collection'].includes(
                        node.type
                    )
                );
            checkDepth(level, label, limit);
            if (node.type === 'alias')
                throw new Error(`${label}: YAML aliases are disabled`);
            if (node.key) pending.push([node.key, level]);
            if (node.value) pending.push([node.value, level]);
            for (const item of node.items ?? []) pending.push([item, level]);
        }
    };
    try {
        for (const lexeme of new Lexer().lex(text))
            for (const token of parser.next(lexeme)) visit(token);
        for (const token of parser.end()) visit(token);
    } catch (error) {
        if (error instanceof RangeError) checkDepth(limit + 1, label, limit);
        throw error;
    }
}
// `label` nomme le fichier dans un refus : le chemin relatif, si l'appelant l'a.
export async function readBoundedDocument(
    path,
    limit = inputBudget().bytes,
    label = path
) {
    const before = await lstat(path);
    if (!before.isFile()) throw new Error('input must be a regular file');
    const canonical = await realpath(path);
    const handle = await open(
        canonical,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
    );
    try {
        const opened = await handle.stat();
        if (
            !opened.isFile() ||
            before.dev !== opened.dev ||
            before.ino !== opened.ino
        )
            throw new Error('input identity changed');
        checkSize(opened.size, label, limit);
        const result = await consumeInput(handle, label, limit);
        const length = result.bytes.length;
        const after = await handle.stat();
        const named = await lstat(path);
        if (
            after.size !== length ||
            opened.size !== length ||
            opened.ctimeMs !== after.ctimeMs ||
            named.dev !== opened.dev ||
            named.ino !== opened.ino ||
            canonical !== (await realpath(path))
        )
            throw new Error('input changed while reading');
        return result;
    } finally {
        await handle.close();
    }
}
export const readInputBytes = async (path, label) =>
    (await readBoundedDocument(path, undefined, label)).bytes;

export async function consumeInput(handle, path, limit) {
    const hash = createHash('sha256');
    const chunks = [];
    let length = 0;
    for (;;) {
        const buffer = Buffer.allocUnsafe(Math.min(65536, limit - length + 1));
        const { bytesRead } = await handle.read(buffer);
        if (!bytesRead) break;
        length += bytesRead;
        checkSize(length, path, limit);
        const chunk = buffer.subarray(0, bytesRead);
        hash.update(chunk);
        chunks.push(chunk);
    }
    return { bytes: Buffer.concat(chunks, length), sha256: hash.digest('hex') };
}
