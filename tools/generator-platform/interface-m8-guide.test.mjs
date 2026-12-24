import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import test from 'node:test';
import { interfaceReferences } from './core/interface-rules.mjs';
import { parseGuide, renderGuide, selectGuide } from './interface-docs.mjs';
import {
    assertGuideMatches,
    checkAdviceGuide,
} from './test-support/m8-advice-guide.mjs';
import { expectedGuide } from './test-support/m8-guide-expectations.mjs';

const root = new URL('../../', import.meta.url);
const guide = new URL('docs/agents/regles-interface.md', root);
const read = () => readFile(guide, 'utf8');
const profiles = ['angular-pwa', 'react-spa'];
const scope = {
    'angular-pwa': ['A ts', 'A html', 'AH', 'AT'],
    'react-spa': ['R tsx', 'RH', 'RT'],
};
const common = [
    'AR arbre',
    'AR racine',
    'AR code',
    'AR TS',
    'H',
    'P',
    'S',
    'T',
    'U',
];
function audience(group) {
    if (common.includes(group)) return profiles;
    const single = profiles.filter((profile) => scope[profile].includes(group));
    assert.equal(single.length, 1, 'groupe inconnu ' + group);
    return single;
}

const reference = new Map(expectedGuide.map((row) => [row.id, row]));
function checkFields(entries, table) {
    assertGuideMatches(expectedGuide, entries);
    checkAdviceGuide(entries);
    assertGuideMatches(table, entries);
    for (const row of entries) {
        const { level, group } = reference.get(row.id);
        const effect = { E: 'error', W: 'warn', N: 'configuration' }[level];
        assert.equal(row.severity, effect, 'effet ' + row.id);
        assert.deepEqual(row.profiles, audience(group), 'profils ' + row.id);
    }
}

// L'ordre vient du document, la mission et la portée du témoin indépendant.
function checkSelection(entries, family, profile) {
    const wanted = entries.filter(({ id }) => {
        const row = reference.get(id);
        return row.family === family && audience(row.group).includes(profile);
    });
    assert.deepEqual(
        selectGuide(entries, family, profile),
        wanted,
        'orientation ' + family + ' ' + profile
    );
}

async function checkProofs(entries) {
    const checked = new Set();
    for (const { id, proofs } of entries) {
        assert.ok(
            Array.isArray(proofs) && proofs.length,
            'preuve absente ' + id
        );
        assert.equal(
            new Set(proofs).size,
            proofs.length,
            'preuve répétée ' + id
        );
        for (const file of proofs) {
            assert.match(
                file,
                /^tools\/generator-platform\/[\w.-]+\.test\.mjs$/u,
                'chemin de preuve ' + id
            );
            if (checked.has(file)) continue;
            const info = await stat(new URL(file, root));
            assert.ok(info.isFile() && info.size > 0, file);
            checked.add(file);
        }
    }
}

function fresh(text) {
    assert.equal(text, renderGuide(), 'guide obsolète');
}

test('C10 — guide publié, catalogue et seize parcours de lecture', async () => {
    const text = await read();
    const entries = parseGuide(text);
    assert.equal(reference.size, 115);
    const families = new Set(expectedGuide.map((row) => row.family));
    assert.equal(families.size, 8);
    checkFields(entries, interfaceReferences());
    for (const family of families)
        for (const profile of profiles)
            checkSelection(entries, family, profile);
    await checkProofs(entries);
    fresh(text);
});

// Muter seulement une fiche visible. Une erreur de lecture ou une ancre
// absente ne peut jamais valider une contre-épreuve.
function edit(text, id, change) {
    const header = '### ' + id + '\n';
    const first = text.indexOf(header);
    assert.ok(first >= 0 && first === text.lastIndexOf(header), id);
    const end = '<!-- fin-fiche -->';
    const last = text.indexOf(end, first);
    assert.ok(last > first, id);
    const after = last + end.length;
    const original = text.slice(first, after);
    const changed = change(original);
    assert.notEqual(changed, original, id);
    return text.slice(0, first) + changed + text.slice(after);
}

function rejectFor(check, reason) {
    assert.throws(
        check,
        (error) =>
            error instanceof assert.AssertionError &&
            error.message.split('\n')[0] === reason
    );
}

test('C10 — retraits, doublons, classement et mauvaise pile', async () => {
    const text = await read();
    const table = interfaceReferences();
    checkFields(parseGuide(text), table);
    const verify = (id, change, reason) => {
        const entries = parseGuide(edit(text, id, change));
        rejectFor(() => checkFields(entries, table), reason);
        return entries;
    };
    verify(
        'parcours-groupe-suspendu',
        () => '',
        'guide absent parcours-groupe-suspendu'
    );
    verify(
        'tests-à-faire',
        (block) => block + '\n\n' + block,
        'guide doublon tests-à-faire'
    );
    for (const [id, from, to] of [
        ['a-href-internal', 'W', 'E'],
        ['fenêtre', 'E', 'W'],
    ]) {
        verify(
            id,
            (block) =>
                block.replace(
                    '- Niveau `' + from + '`',
                    '- Niveau `' + to + '`'
                ),
            'guide ' + id + ' level'
        );
    }
    verify(
        'a-href-internal',
        (block) => block.replace('- Effet `warn`', '- Effet `error`'),
        'effet a-href-internal'
    );
    for (const [id, from, to] of [
        ['liaison-hôte', ...profiles],
        ['hooks', profiles[1], profiles[0]],
    ]) {
        const entries = verify(
            id,
            (block) =>
                block.replace(
                    '- Profils `' + from + '`',
                    '- Profils `' + to + '`'
                ),
            'profils ' + id
        );
        const { family } = reference.get(id);
        for (const profile of [from, to])
            rejectFor(
                () => checkSelection(entries, family, profile),
                'orientation ' + family + ' ' + profile
            );
    }
    verify(
        'a-href-internal',
        (block) =>
            block.replace(
                '- Profils `angular-pwa`, `react-spa`',
                '- Profils `angular-pwa`'
            ),
        'profils a-href-internal'
    );
    checkFields(parseGuide(text), table);
});

test('C10 — changement de table sans régénération et texte périmé', async () => {
    const text = await read();
    const entries = parseGuide(text);
    const table = interfaceReferences();
    checkFields(entries, table);
    const changed = table.map((row) =>
        row.id === 'focus-reserved'
            ? { ...row, message: row.message + ' (révision)' }
            : row
    );
    rejectFor(
        () => checkFields(entries, changed),
        'guide focus-reserved message'
    );
    const added = { ...table[0], id: 'c10-ligne-ajoutee' };
    rejectFor(
        () => checkFields(entries, [...table, added]),
        'guide absent ' + added.id
    );
    fresh(text);
    rejectFor(() => fresh(text + '\nAncienne édition.\n'), 'guide obsolète');
    fresh(await read());
});

test('C10 — champs visibles des cinq conseils publiés', async () => {
    const text = await read();
    checkAdviceGuide(parseGuide(text));
    for (const row of expectedGuide.filter((entry) => entry.level === 'W')) {
        for (const field of ['message', 'risk', 'solution']) {
            const changed = edit(text, row.id, (block) =>
                block.replace(row[field], row[field] + ' (ancienne version)')
            );
            const entries = parseGuide(changed);
            rejectFor(
                () => checkAdviceGuide(entries),
                'guide ' + row.id + ' ' + field
            );
        }
        const orphan = row.id + '-ancien';
        const changed = edit(text, row.id, (block) =>
            block.replace('### ' + row.id, '### ' + orphan)
        );
        const entries = parseGuide(changed);
        rejectFor(() => checkAdviceGuide(entries), 'guide orphelin ' + orphan);
    }
    checkAdviceGuide(parseGuide(text));
});
