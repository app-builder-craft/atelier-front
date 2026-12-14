import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { changedPathsSince } from '../library-ci-impact.mjs';

export function publicImpact(paths) {
    return paths.some(
        (path) =>
            path.startsWith('tools/public-contracts/') ||
            path ===
                'tools/generator-platform/public-contract-fetch.test.mjs' ||
            path === '.github/workflows/ci.yml' ||
            path === 'tools/library-ci-impact.mjs'
    );
}

if (
    process.argv[1] &&
    import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
    const [option, base, ...extra] = process.argv.slice(2);
    if (option !== '--base' || !base || extra.length)
        throw new Error('Usage : impact.mjs --base <référence>');
    console.log(
        'run=' + publicImpact(changedPathsSince(base, { cwd: process.cwd() }))
    );
}
