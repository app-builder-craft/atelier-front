import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { changedPathsSince } from '../library-ci-impact.mjs';

export function publicImpact(paths) {
    // Les scripts CLI, outils importés et modèles natifs entrent dans le
    // produit de mesure. Une modification purement documentaire reste à part.
    return paths.some(
        (path) =>
            /^(?:tools|libs|apps|\.github\/workflows)\//.test(path) ||
            [
                'package.json',
                'bun.lock',
                'bunfig.toml',
                '.nvmrc',
                'nx.json',
                'tsconfig.base.json',
                'eslint.config.mjs',
                '.github/branch-protection.main.json',
            ].includes(path)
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
