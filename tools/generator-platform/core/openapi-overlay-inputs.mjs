import { lstat } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { assertCompilationPaths } from './compilation-context.mjs';
import { readProductFile } from './external-application-paths.mjs';
import { sha256 } from './generation-manifest.mjs';
import {
    checkSize,
    readBoundedDocument,
    InputLimitError,
} from './input-limits.mjs';
import { inputBudget } from './input-budget-options.mjs';
import {
    enrichOpenApi,
    overlayJson,
    overlayProfile,
} from './openapi-overlay.mjs';
import { requireOverlay as check } from './openapi-overlay-targets.mjs';

// Le contexte appelant fournit des chemins et un budget cumulé pour les pièces.
export function enrichOpenApiBytes(
    content,
    supplement,
    read,
    tolerant,
    evidenceDirectory = '.'
) {
    return enrichOpenApi(
        overlayJson(content),
        overlayJson(supplement, 'data'),
        sha256(content),
        async (ref) => {
            let bytes;
            try {
                bytes = await read(ref);
            } catch (error) {
                check(
                    false,
                    error instanceof InputLimitError
                        ? 'evidence budget exceeded, raise --max-input-bytes'
                        : error.code === 'ENOENT'
                          ? `evidence file unavailable: ${relative(evidenceDirectory, ref.snapshot_uri)} (relative to the Overlay directory)`
                          : 'evidence file unavailable'
                );
            }
            check(sha256(bytes) === ref.sha256, 'evidence digest mismatch');
            return overlayJson(bytes, 'data');
        },
        undefined,
        tolerant
    );
}

export async function overlayInputs(
    context,
    definition,
    overlayPath,
    outputPath,
    tolerant = false
) {
    const root = context.productRoot;
    const inputs = new Map();
    const additionalInputs = [];
    const paths = new Set([outputPath]);
    let remaining = inputBudget().bytes;
    async function read(path, role) {
        await assertCompilationPaths(context, path, outputPath);
        check(!paths.has(path), 'duplicate input path');
        paths.add(path);
        const absolute = resolve(root, path);
        const stat = await lstat(absolute).catch((error) => {
            if (role)
                check(error.code !== 'ENOENT', role + ' missing: ' + path);
            throw error;
        });
        check(stat.isFile() && stat.nlink === 1, 'linked input');
        const { bytes } = await readBoundedDocument(absolute, remaining, path);
        remaining -= bytes.length;
        inputs.set(path, bytes);
        return bytes;
    }
    const output = await lstat(resolve(root, outputPath)).catch((error) => {
        if (error.code !== 'ENOENT') throw error;
        return null;
    });
    if (output) {
        check(output.isFile(), 'linked output or non-regular file');
        check(
            output.nlink === 1,
            'linked output: multiple hard links, possible interrupted creation. ' +
                'First stop writers. Verify the reviewed creation plan, exactly two ' +
                'regular names (no symlinks), same device and inode, both matching ' +
                'output_sha256. Only for this verified pair in the output directory, ' +
                'unlink only .<output basename>.<creation plan_id>.candidate, ' +
                'keep the output and review a fresh --dry-run, ' +
                'otherwise leave both untouched.'
        );
        checkSize(output.size, 'existing output');
    }
    const content = await read(definition, 'definition');
    const supplement = await read(overlayPath, 'overlay');
    const overlayHash = sha256(supplement);
    additionalInputs.push({ snapshot_uri: overlayPath, sha256: overlayHash });
    const enriched = await enrichOpenApiBytes(
        content,
        supplement,
        async (ref) => {
            const bytes = await read(ref.snapshot_uri);
            additionalInputs.push(ref);
            return bytes;
        },
        tolerant,
        dirname(overlayPath)
    );
    const tools = {};
    for (const path of [
        'bun.lock',
        'package.json',
        'tools/generator-platform/adapters/openapi-null.mjs',
        ...[
            'openapi-overlay',
            'openapi-overlay-inputs',
            'openapi-overlay-targets',
            'input-limits',
            'input-budget-options',
        ].map((name) => 'tools/generator-platform/core/' + name + '.mjs'),
    ]) {
        tools[path] = sha256(await readProductFile(context.toolsRoot, path));
    }
    return {
        content,
        relative: definition,
        readSnapshot: async (canonical) => {
            check(
                canonical === resolve(root, definition),
                'unexpected source snapshot'
            );
            return content;
        },
        document: enriched.document,
        target: enriched.target,
        binding: {
            additionalInputs,
            inputReader: async (base, path) => {
                check(base === root && inputs.has(path), 'unknown snapshot');
                return inputs.get(path);
            },
        },
        receipt: {
            profile: overlayProfile(),
            tools,
            overlay_path: overlayPath,
            overlay_sha256: overlayHash,
            result_sha256: enriched.result_sha256,
            changes: enriched.changes,
        },
    };
}
