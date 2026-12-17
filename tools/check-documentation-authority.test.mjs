import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import {
    CHARTER_REQUIREMENTS,
    collectAuthorityViolations,
    collectDeadLinks,
    readAuthorityDocuments,
    relativeLinkTargets,
    trackedMarkdown,
} from './check-documentation-authority.mjs';
import { signatureName } from './generator-platform/core/atelier-signature.mjs';

function rejects(documents, diagnostic) {
    assert.ok(
        collectAuthorityViolations(documents).some((message) =>
            diagnostic.test(message)
        ),
        `diagnostic attendu : ${diagnostic}`
    );
}

function tree(t, files) {
    const root = mkdtempSync(join(tmpdir(), signatureName('doc-links-')));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    for (const [path, content] of Object.entries(files)) {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), content);
    }
    return root;
}

test('la charte réelle, ses routages et les liens du dépôt sont cohérents', () => {
    assert.deepEqual(collectAuthorityViolations(readAuthorityDocuments()), []);
    assert.deepEqual(
        collectDeadLinks(
            new URL('..', import.meta.url).pathname,
            trackedMarkdown()
        ),
        []
    );
});

test('chaque élément de la charte est exigé, même découpé par la mise en forme', () => {
    const documents = readAuthorityDocuments();
    for (const [text] of CHARTER_REQUIREMENTS) {
        const altered = {
            ...documents,
            authority: documents.authority
                .replace(/\*\*/g, '')
                .replace(/\s+/g, ' ')
                .split(text)
                .join('—'),
        };
        rejects(
            altered,
            new RegExp(
                `« ${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} » absent`
            )
        );
    }
});

for (const stack of ['Angular', 'React']) {
    test(`la charte et le README doivent chacun annoncer ${stack}`, () => {
        const documents = readAuthorityDocuments();
        for (const key of ['authority', 'readme']) {
            const altered = documents[key].replaceAll(stack, '—');
            assert.notEqual(altered, documents[key]);
            rejects(
                { ...documents, [key]: altered },
                new RegExp(
                    key === 'readme'
                        ? `README[.]md doit annoncer ${stack}`
                        : `nommer le profil ${stack}`
                )
            );
        }
    });
}

test('le choix de pile vaut pour chaque application', () => {
    const documents = readAuthorityDocuments();
    for (const key of ['authority', 'readme']) {
        const text = documents[key].replace(/\s+/g, ' ');
        for (const altered of [
            text.replace(/ou (\*\*)?React/, 'et $1React'),
            text.replace('Pour chaque application', 'Pour chaque produit'),
        ]) {
            assert.notEqual(altered, text);
            rejects({ ...documents, [key]: altered }, /choix par application/);
        }
    }
});

test('le contrat obligatoire et la composition des deux piles figurent dès l’introduction', () => {
    const documents = readAuthorityDocuments();
    const text = documents.readme.replace(/\s+/g, ' ');
    for (const [claim, replacement, diagnostic] of [
        [
            'un contrat serveur (OpenAPI ou équivalent) est obligatoire',
            'un contrat serveur facultatif suffit',
            /contrat serveur/,
        ],
        ['est obligatoire', 'est facultatif', /contrat serveur/],
        ['Les deux piles permettent', 'Seul Angular permet', /composition/],
        ['et la composition des pages', '', /composition/],
    ]) {
        const readme = text.replace(claim, replacement);
        assert.notEqual(readme, text);
        rejects({ ...documents, readme }, diagnostic);
    }
    rejects(
        {
            ...documents,
            readme: documents.readme + '\nLe contrat serveur est facultatif.',
        },
        /contrat serveur/
    );
    const displaced = '# Atelier\n\n## Guide\n' + documents.readme;
    for (const diagnostic of [
        /contrat serveur/,
        /composition/,
        /choix par application/,
    ])
        rejects({ ...documents, readme: displaced }, diagnostic);
});

test('le README ne peut pas réduire une pile à la coque', () => {
    const documents = readAuthorityDocuments();
    for (const claim of [
        'Angular de la coque aux pages, React pour la coque seulement.',
        'React se limite à la coque.',
        'React : **coque**\nseulement.',
        'Angular uniquement pour la coque.',
    ])
        rejects(
            { ...documents, readme: documents.readme + '\n' + claim },
            /README\.md.*coque/
        );
});

test('une affirmation contraire reste interdite après une introduction correcte', () => {
    const documents = readAuthorityDocuments();
    for (const key of ['authority', 'readme']) {
        for (const [claim, diagnostic] of [
            ['React se limite à la coque.', /coque/],
            ['React est **limité**\nà la coque.', /coque/],
            ['Le contrat serveur est facultatif.', /contrat serveur/],
            [
                'Le contrat serveur (OpenAPI ou équivalent) est facultatif.',
                /contrat serveur/,
            ],
        ])
            rejects(
                { ...documents, [key]: documents[key] + '\n' + claim },
                diagnostic
            );
    }
});

test('la charte conserve le contrat serveur et les contrôles propres à chaque pile', () => {
    const documents = readAuthorityDocuments();
    for (const [term, diagnostic] of [
        ['doit fournir', /contrat serveur/],
        ['OpenAPI', /contrat serveur/],
        ['strictTemplates', /strictTemplates/],
        ['<app>-socle:typecheck', /socle:typecheck/],
        ['<app>-interface:typecheck', /interface:typecheck/],
        ['<app>:build:production', /build:production/],
        ['<app>-socle:test', /socle:test/],
    ])
        rejects(
            {
                ...documents,
                authority: documents.authority.replaceAll(term, '—'),
            },
            diagnostic
        );
});

test('la charte exige le plan relu pour create-app en mode extérieur', () => {
    const documents = readAuthorityDocuments();
    for (const flag of [
        '--dry-run',
        '--expect-plan <plan_id>',
        '--target-root',
    ])
        rejects(
            {
                ...documents,
                authority: documents.authority.replaceAll(flag, '--apply'),
            },
            /create-app/
        );
});

test('README et AGENTS doivent router vers la charte', () => {
    const documents = readAuthorityDocuments();
    for (const key of ['readme', 'agents'])
        rejects(
            {
                ...documents,
                [key]: documents[key].replaceAll(
                    'PROJECT_AUTHORITY.md',
                    'x.md'
                ),
            },
            /doit router vers PROJECT_AUTHORITY\.md/
        );
});

test('le guide de construction garde le protocole extérieur de create-app', () => {
    const documents = readAuthorityDocuments();
    rejects(
        {
            ...documents,
            appBuilder: `${documents.appBuilder}\nbun run create-app --apply x\n`,
        },
        /--apply pour create-app/
    );
    rejects(
        {
            ...documents,
            appBuilder: documents.appBuilder.replaceAll('--target-root', ''),
        },
        /protocole extérieur de create-app/
    );
    for (const [key, file] of [
        ['ownerWorkshop', 'atelier'],
        ['ownerProduct', 'produit'],
        ['ownerAgents', 'agents'],
    ])
        rejects(
            { ...documents, [key]: '' },
            new RegExp(`docs/proprietaire/${file}\\.md est absent`)
        );
});

test('un lien relatif mort est signalé ; ancres, URL et code sont ignorés', (t) => {
    const root = tree(t, {
        'docs/a.md': [
            '[présent](./b.md#section)',
            '[absent](../missing.md)',
            '[externe](https://example.test/x)',
            '[ancre](#titre)',
            '`[code](./ignored.md)`',
            '```',
            '[bloc](./ignored-too.md)',
            '```',
            '![image](./img.png)',
        ].join('\n'),
        'docs/b.md': '# B\n',
    });
    assert.deepEqual(relativeLinkTargets('[x](./y.md "titre")'), ['./y.md']);
    assert.deepEqual(collectDeadLinks(root, ['docs/a.md', 'docs/b.md']), [
        'docs/a.md → ../missing.md',
        'docs/a.md → ./img.png',
    ]);
    writeFileSync(join(root, 'missing.md'), '# présent\n');
    writeFileSync(join(root, 'docs/img.png'), '');
    assert.deepEqual(collectDeadLinks(root, ['docs/a.md']), []);
});

test('un lien qui sort du dépôt est refusé', (t) => {
    const root = tree(t, { 'a.md': '[hors](../dehors.md)\n' });
    assert.deepEqual(collectDeadLinks(root, ['a.md']), ['a.md → ../dehors.md']);
});
