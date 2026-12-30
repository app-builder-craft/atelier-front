import { readFile } from 'node:fs/promises';

const source =
    'https://raw.githubusercontent.com/app-builder-craft/atelier-front/refs/heads/main/bun.lock';
const identity =
    /^((?:@[a-z0-9._-]+\/)?[a-z0-9._-]+)@(\d+\.\d+\.\d+[a-z0-9.+-]*)$/i;
const parse = (text) => globalThis.Bun.JSONC.parse(text).packages;

async function compare() {
    const local = parse(
        await readFile(new URL('../../bun.lock', import.meta.url), 'utf8')
    );
    const response = await fetch(source, {
        signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error('Verrou de l’atelier inaccessible');
    const qualified = parse(await response.text());
    let compared = 0;
    const differences = [];
    for (const key of Object.keys(local).sort()) {
        const before = identity.exec(local[key]?.[0]);
        const after = identity.exec(qualified[key]?.[0]);
        if (!before || !after || before[1] !== after[1]) continue;
        compared++;
        if (before[2] !== after[2])
            differences.push(`- \`${key}\` ${before[2]} → ${after[2]}`);
    }
    if (!compared) throw new Error('Aucune version comparable');
    return differences;
}

function warning(message) {
    if (process.env.GITHUB_ACTIONS === 'true')
        process.stderr.write(`::warning::${message}\n`);
}

try {
    const differences = await compare();
    if (differences.length) {
        warning(
            'Des versions diffèrent du verrou qualifié de l’atelier. Voir le résumé.'
        );
        process.stdout.write(
            [
                'Écarts avec les versions qualifiées de l’atelier',
                '',
                ...differences,
                '',
                'Depuis l’atelier à jour, prépare la mise à jour du produit.',
                '',
                '```sh',
                'bun run update-app --target-root "<racine>" --dry-run',
                '```',
                '',
            ].join('\n')
        );
    } else {
        process.stdout.write(
            'À jour pour les versions communes aux deux verrous.\n'
        );
    }
} catch {
    const message =
        'Vérification indisponible. Relance bun run check:versions-atelier.';
    warning(message);
    process.stdout.write(message + '\n');
}
