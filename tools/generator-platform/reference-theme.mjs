import { readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import {
    readReferenceTheme,
    REFERENCE_THEME_DIR,
    THEME_RESOLVER,
} from './core/application-theme.mjs';
import { THEME_FILES } from './core/design-tokens.mjs';
import { themeZone } from './renderers/shell-theme-wiring.mjs';
import { SOCLE_THEME_DIR } from './core/socle-names.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const sources = [THEME_RESOLVER, ...Object.values(THEME_FILES)];
const outputs = ['theme.css', 'theme.tailwind.css', 'theme.material.scss'];
const expected = [...sources, ...outputs];

export async function checkReferenceTheme(
    directory = join(root, REFERENCE_THEME_DIR),
    write = false
) {
    const actual = await readdir(directory);
    const errors = [
        ...expected
            .filter((name) => !actual.includes(name))
            .map((name) => 'THEME_REFERENCE_MISSING ' + name),
        ...actual
            .filter((name) => !expected.includes(name))
            .map((name) => 'THEME_REFERENCE_EXTRA ' + name),
    ];
    if (sources.some((name) => !actual.includes(name))) return errors;
    const rendered = themeZone('angular-pwa', readReferenceTheme(directory));
    for (const output of outputs) {
        const path = join(directory, output);
        const content = rendered[SOCLE_THEME_DIR + '/' + output];
        if (write) await writeFile(path, content);
        else if (
            actual.includes(output) &&
            (await readFile(path, 'utf8')) !== content
        )
            errors.push('THEME_REFERENCE_STALE ' + output);
    }
    if (write)
        return errors.filter(
            (error) =>
                !outputs.some(
                    (output) => error === 'THEME_REFERENCE_MISSING ' + output
                )
        );
    return errors;
}

if (
    process.argv[1] &&
    import.meta.url === pathToFileURL(process.argv[1]).href
) {
    const args = process.argv.slice(2);
    if (args.length !== 0 && (args.length !== 1 || args[0] !== '--write'))
        throw new Error(
            'Usage : node tools/generator-platform/reference-theme.mjs [--write]'
        );
    const errors = await checkReferenceTheme(undefined, args.length === 1);
    if (errors.length) {
        console.error(errors.join('\n'));
        process.exitCode = 1;
    } else console.log('Charte de référence conforme.');
}
