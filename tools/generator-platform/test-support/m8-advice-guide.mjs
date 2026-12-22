import assert from 'node:assert/strict';

// Les entrées du guide doivent venir du résultat publié, jamais d'un
// deuxième appel à la fonction qui énumère les références de la table.
export function assertGuideMatches(table, published) {
    const fields = [
        'family',
        'id',
        'group',
        'level',
        'decision',
        'mechanism',
        'risk',
        'message',
        'example',
        'solution',
    ];
    function index(rows, origin) {
        const byId = new Map();
        for (const row of rows) {
            for (const field of fields) {
                assert.equal(typeof row[field], 'string', origin + ' ' + field);
                assert.ok(
                    row[field].trim(),
                    origin + ' ' + row.id + ' ' + field
                );
            }
            assert.ok(
                ['E', 'W', 'N'].includes(row.level),
                origin + ' ' + row.id
            );
            assert.ok(!byId.has(row.id), origin + ' doublon ' + row.id);
            byId.set(row.id, row);
        }
        assert.ok(byId.size > 0, origin + ' vide');
        return byId;
    }
    const expected = index(table, 'table');
    const actual = index(published, 'guide');
    for (const id of actual.keys()) {
        assert.ok(expected.has(id), 'guide orphelin ' + id);
    }
    for (const [id, row] of expected) {
        const rendered = actual.get(id);
        assert.ok(rendered, 'guide absent ' + id);
        for (const key of fields) {
            assert.equal(rendered[key], row[key], 'guide ' + id + ' ' + key);
        }
    }
}

// Photographie indépendante M3 C8.psv, conservée par #1821 et #2139.
// La colonne risk du guide correspond à motif dans la synthèse C8.
const expected = [
    {
        family: 'conseils',
        id: 'a-href-internal',
        group: 'H',
        level: 'W',
        decision: '§22 §39 P1320 V198',
        mechanism: 'a href interne simple',
        risk: 'une navigation complète peut effacer une saisie',
        message:
            'Vérifier le brouillon avant de garder un rechargement complet.',
        example: '<a href="/autre"> avec titre traduit',
        solution:
            'A routerLink="/autre" ou R Link to="/autre", rechargement voulu possible',
    },
    {
        family: 'conseils',
        id: 'espacement',
        group: 'S',
        level: 'W',
        decision: '15.4.2 P1335 U283',
        mechanism: 'margin padding gap row-gap column-gap inset et variantes',
        risk: 'le rythme varie entre deux états',
        message: 'Comparer cet écart à la grille d’espacement.',
        example: 'gap:13px',
        solution: 'gap:var(--socle-spacing-base), écart volontaire à examiner',
    },
    {
        family: 'conseils',
        id: 'espacement-html',
        group: 'H',
        level: 'W',
        decision: 'V466',
        mechanism: 'cellpadding cellspacing hspace vspace et graphies JSX',
        risk: 'le retrait est difficile à ajuster sur petit écran',
        message: 'Examiner le retrait hérité dans la mise en page.',
        example: 'table avec cellpadding="7"',
        solution: 'classe de mise en page commune',
    },
    {
        family: 'conseils',
        id: 'langue-implicite',
        group: 'T',
        level: 'W',
        decision: 'P729 U284',
        mechanism:
            'toLocaleString toLocaleDateString toLocaleTimeString et Intl sans locale',
        risk: 'la date suit le navigateur et non la langue choisie',
        message: 'Préciser la langue attendue pour le format.',
        example: 'date.toLocaleDateString()',
        solution:
            'date.toLocaleDateString(langue), préférence système si explicitement attendue',
    },
    {
        family: 'conseils',
        id: 'liaison-hôte',
        group: 'AT',
        level: 'W',
        decision: 'P729',
        mechanism: 'liaison hôte Angular hors protection C3',
        risk: 'l’état porté par le composant reste difficile à repérer',
        message:
            'Comparer la liaison hôte à une liaison explicite dans la vue.',
        example: "@HostBinding('class.active')",
        solution:
            'classe liée sur le contrôle, état du composant entier potentiellement légitime',
    },
];

export function expectedAdvice(profile) {
    assert.ok(['angular-pwa', 'react-spa'].includes(profile));
    return expected.filter(
        (row) => profile === 'angular-pwa' || row.group !== 'AT'
    );
}

// Fournir les fiches effectivement extraites du document publié à C10.
// Ne pas confondre la validation du catalogue source avec celle du document.
export function checkAdviceGuide(entries) {
    const rows = entries.filter(
        (row) => row.level === 'W' || row.family === 'conseils'
    );
    assertGuideMatches(expected, rows);
}

export function checkReport(profile, entries, paths) {
    const rows = expectedAdvice(profile);
    assert.equal(entries.length, rows.length);
    for (const { id, message, risk, solution } of rows) {
        const found = entries.filter((entry) => entry.id === id);
        assert.equal(found.length, 1, id);
        const [entry] = found;
        const { line, column } = entry;
        assert.ok(
            Number.isSafeInteger(line) &&
                line > 0 &&
                Number.isSafeInteger(column) &&
                column > 0
        );
        assert.ok(Object.hasOwn(paths, id));
        assert.deepEqual(entry, {
            id,
            path: paths[id],
            line,
            column,
            severity: 1,
            message,
            motif: risk,
            solution,
        });
    }
}

// Une suppression, une duplication, une altération de niveau ou une
// altération isolée doivent échouer pour la même entrée, même si C8 et C10
// ont tous deux reçu un texte erroné du producteur.
export function requireDriftDetection(rows, verify, fields) {
    verify(rows);
    for (const [index, row] of rows.entries()) {
        const fails = (copy) =>
            assert.throws(() => verify(copy), assert.AssertionError);
        fails(rows.filter((_, i) => i !== index));
        fails([...rows, row]);
        for (const field of fields) {
            const altered = structuredClone(rows);
            if (field === 'severity') altered[index][field] = 2;
            else if (field === 'level') altered[index][field] = 'E';
            else altered[index][field] += ' [dérive]';
            fails(altered);
        }
    }
    verify(rows);
}
