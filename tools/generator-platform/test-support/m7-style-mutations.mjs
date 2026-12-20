import assert from 'node:assert/strict';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkRelayMutation, disabledHex } from './m7-source-cases.mjs';
import { checkStyle } from './m7-style-cases.mjs';

const standard = 'stylelint.config.mjs';
const values = 'declaration-property-value-disallowed-list';
const custom = 'declaration-property-custom-property-allowed-list';

// La variante importe le même module que le test. La copie ne concerne que
// les ancêtres de la clé retirée. Le fichier scellé reste intact.
function variant(keys, replacement) {
    return `import config from './${standard}';
const keys = ${JSON.stringify(keys)};
const replacement = ${JSON.stringify(replacement ?? null)};
function omit(value, [key, ...rest]) {
    if (!Object.hasOwn(value, key)) throw new Error('Option absente ' + key);
    const copy = Array.isArray(value) ? [...value] : { ...value };
    if (rest.length) copy[key] = omit(value[key], rest);
    else {
        if (replacement !== null) {
            if (Object.hasOwn(copy, replacement)) throw new Error('Option déjà présente');
            copy[replacement] = copy[key];
        }
        delete copy[key];
    }
    return copy;
}
export default omit(config, keys);
`;
}

export async function checkStyleMutations(cwd, rows, inspect) {
    const path = join(cwd, standard);
    const saved = await readFile(path);
    const { default: before } = await import(pathToFileURL(path).href);
    const find = (id) => {
        const row = rows.find((item) => item.id === id);
        assert.ok(row?.expected, id);
        return row;
    };
    async function measure(name, keys, cases, replacement) {
        const config = 'probe-' + name + '.mjs';
        const probe = join(cwd, config);
        const reports = {};
        async function phase(stage, file) {
            // Même voisin .btn pour les trois premières sondes D1.
            // Ne mutualiser ni entre les phases ni entre les configurations.
            const neighbors = new Set();
            for (const [row, changed] of cases) {
                const expected = stage === 'mutated' ? changed : row.expected;
                const neighbor = JSON.stringify([row.file, row.good]);
                if (!neighbors.has(neighbor))
                    await inspect(row, row.good, undefined, file);
                if (name.startsWith('focus-')) neighbors.add(neighbor);
                const result = await inspect(row, row.bad, expected, file);
                const record = (reports[row.id] ??= {
                    path: join(cwd, row.file),
                    row,
                });
                record[stage] = result;
            }
        }
        await phase('original', standard);
        await writeFile(probe, variant(keys, replacement), { flag: 'wx' });
        let after;
        try {
            ({ default: after } = await import(pathToFileURL(probe).href));
            await phase('mutated', config);
        } finally {
            await unlink(probe);
            assert.deepEqual(await readFile(path), saved);
        }
        await phase('restored', standard);
        return { after, reports };
    }

    // D1. Modifier une seule propriété de la configuration de test.
    // Les déclarations et leurs voisins proviennent des deux jeux initiaux.
    const prefix = '/^outline/i';
    const unknown = 'property-no-unknown';
    const plain = find('focus-outline');
    const upper = find('focus-OUTLINE');
    const style = find('focus-outline-style');
    const width = find('.b outline-width:0');
    const escaped = find('escaped');
    const probes = [plain, upper, style, width, escaped];
    const [patterns, ...options] = before.rules[values];
    assert.deepEqual(patterns[prefix], ['/.*/']);
    assert.equal(before.rules[unknown][0], true);
    for (const [name, replacement, admitted] of [
        ['case', '/^outline/', [upper]],
        ['suffix', '/^outline$/i', [style, width]],
        ['escaped', null, [escaped]],
    ]) {
        const keys = replacement
            ? ['rules', values, 0, prefix]
            : ['rules', unknown];
        const { after, reports } = await measure(
            'focus-' + name,
            keys,
            probes.map((row) => [
                row,
                admitted.includes(row) ? undefined : row.expected,
            ]),
            replacement
        );
        const rules = { ...before.rules };
        if (replacement) {
            const changed = { ...patterns, [replacement]: patterns[prefix] };
            delete changed[prefix];
            rules[values] = [changed, ...options];
        } else delete rules[unknown];
        assert.deepEqual(after, { ...before, rules });
        for (const row of admitted) {
            const { path: target, mutated } = reports[row.id];
            const [code, result] = mutated;
            assert.throws(
                () => checkStyle(code, result, target, row.expected),
                assert.AssertionError
            );
        }
    }

    const relayKey = '/^.+$/';
    const https = find('https');
    const network = [find('network'), find('network-quoted')];
    const relay = find('relay');
    const nativeRule = 'function-url-no-scheme-relative';
    assert.equal(before.rules[nativeRule][0], true);
    const native = await measure(
        'network',
        ['rules', nativeRule],
        [
            ...network.map((row) => [row]),
            [https, https.expected],
            [relay, relay.expected],
        ]
    );
    const remaining = { ...before.rules };
    delete remaining[nativeRule];
    assert.deepEqual(native.after.rules, remaining);
    const system = find('color:CanvasText');
    const focus = find(':focus-visible outline:none');
    const { after, reports } = await measure(
        'relay',
        ['rules', values, 0, relayKey],
        [
            [https, https.expected],
            ...network.map((row) => [row, row.expected]),
            [find('relay-content')],
            [system, system.expected],
            [focus, focus.expected],
            [relay],
            [find('relay/image.svg')],
            [find('relay-quoted')],
        ]
    );
    checkRelayMutation(
        before.rules,
        after.rules,
        relayKey,
        reports,
        checkStyle
    );

    const combined = { ...disabledHex(), id: 'combined' };
    const [comment, hex] = combined.expected;
    const scoped = find('scoped');
    const global = find('unscoped');
    await measure(
        'ignore',
        ['ignoreDisables'],
        [
            [combined, comment],
            [global, global.expected],
        ]
    );
    await measure(
        'report',
        ['rules', 'color-no-hex', 1, 'reportDisables'],
        [[combined, hex], [scoped], [global, global.expected]]
    );
    await measure(
        'unscoped',
        ['reportUnscopedDisables'],
        [[global], [combined, combined.expected]]
    );

    for (const [property, key, literal] of [
        ['font-family', '/^font-family$/i', 'Arial'],
        ['font-size', '/^font-size$/i', '13px'],
        ['border-radius', '/radius/i', '4px'],
        ['box-shadow', '/^(?:box|text)-shadow$/i', '0 1px 2px'],
    ]) {
        const wrong = find(property + ':var(--socle-spacing-base)');
        const raw = find(property + ':' + literal);
        await measure(
            property,
            ['rules', custom, 0, key],
            [[wrong], [raw, raw.expected]]
        );
    }
}
