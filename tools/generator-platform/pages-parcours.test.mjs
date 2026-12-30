import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { inspectJourney, journeysIn } from './pages-support/journey-policy.mjs';
import {
    observedAfterResponse,
    operationCoverage,
} from './pages-support/writing.mjs';

const accept = (source) => inspectJourney(source, 'atlas', 'atlas.e2e.ts');
const fromFixture = (attachment) => ({
    category: 'test.step',
    title: 'Journal du simulateur',
    location: {
        file: new URL('./pages-support/writing.mjs', import.meta.url).pathname,
    },
    attachments: [attachment],
    steps: [],
});
const header = "import { test, expect } from '@socle-testing/atlas';\n";

test('un parcours utilise le socle d’essai de son application', () => {
    assert.deepEqual(
        accept(
            header +
                "test('réponse', async ({ page }) => { await expect(page.getByText('Atlas')).toBeVisible() });"
        ),
        ['réponse']
    );
    for (const [source, reason] of [
        ["import { test } from '@playwright/test';", 'IMPORT_PARCOURS'],
        ["import { test } from '@socle-testing/autre';", 'IMPORT_PARCOURS'],
        ["import sinon from 'sinon';", 'IMPORT_PARCOURS'],
        [
            header + "// eslint-disable-next-line\ntest('vide', () => {})",
            'DIRECTIVE_PARCOURS',
        ],
        [header + "test.skip('en pause', () => {})", 'API_PARCOURS_INTERDITE'],
        [header + "test.fail('inversé', () => {})", 'API_PARCOURS_INTERDITE'],
        [header + "test.only('isolé', () => {})", 'API_PARCOURS_INTERDITE'],
        [
            header + "test.fixme('plus tard', () => {})",
            'API_PARCOURS_INTERDITE',
        ],
        [
            header +
                "test('route', async ({ page }) => page.route('**/*', () => {}))",
            'API_PARCOURS_INTERDITE',
        ],
        [
            header +
                "test('libre', async ({ page }) => page.evaluate(() => ({ ok: true })))",
            'API_PARCOURS_INTERDITE',
        ],
        ...["'attach'", "['at' + 'tach']"].map((key) => [
            header +
                `test('faux journal', ({}, info) => { const { ${key}: joindre } = info; expect(joindre).toBeDefined() });`,
            'API_PARCOURS_INTERDITE',
        ]),
        [header + "test('vide', () => {})", 'ASSERTION_PARCOURS_ABSENTE'],
    ])
        assert.throws(() => accept(source), new RegExp(reason));
});

test('les pièces communes restent confinées et suivent la politique des parcours', async (t) => {
    const root = await mkdtemp(join(tmpdir(), 'pieces-parcours-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const essais = join(root, 'libs/atlas-interface/src/essais');
    await mkdir(join(essais, 'aides'), { recursive: true });
    const write = (file, source) => writeFile(join(essais, file), source);
    const inspect = () => journeysIn(root, 'atlas');
    const journey = "test('réponse', () => { expect(label).toBe('Atlas'); });";
    await write(
        'atlas.e2e.ts',
        header + "import { label } from './aides/menu';" + journey
    );
    await write(
        'aides/menu.ts',
        "import { label as titre } from '../texte'; export const label = titre;"
    );
    await write(
        'texte.ts',
        "import { expect } from '@socle-testing/atlas'; export const label = 'Atlas';"
    );
    assert.deepEqual(
        [...(await inspect())],
        [[join(essais, 'atlas.e2e.ts'), ['réponse']]]
    );

    await write(
        'atlas.e2e.ts',
        header +
            "import { label } from './aides/menu'; test('réponse', () => label);"
    );
    await assert.rejects(inspect, /ASSERTION_PARCOURS_ABSENTE/);
    await write(
        'atlas.e2e.ts',
        header + "import { label } from './aides/menu';" + journey
    );

    await write('../texte.ts', "export const label = 'Autre';");
    await symlink('../texte.ts', join(essais, 'lien.ts'));
    await symlink('aides', join(essais, 'raccourci'));
    for (const [source, reason] of [
        ["import '../../texte';", /PIECE_PARCOURS_HORS_ESSAIS/],
        ["import '../absent';", /PIECE_PARCOURS_ABSENTE/],
        ["import '../lien';", /LIEN_PIECE_PARCOURS/],
        ["import '../raccourci/menu';", /LIEN_PIECE_PARCOURS/],
        ["import '../atlas.e2e';", /TYPE_PIECE_PARCOURS/],
        [
            header + "test('en trop', () => expect(true).toBe(true));",
            /TEST_PIECE_PARCOURS/,
        ],
        [
            "export const label = (page) => page.evaluate(() => 'Atlas');",
            /API_PARCOURS_INTERDITE/,
        ],
        [
            'export const suspendre = (page) => page.pause();',
            /API_PARCOURS_INTERDITE/,
        ],
        ["import { test } from '@playwright/test';", /IMPORT_PARCOURS/],
        [
            "// eslint-disable-next-line\nexport const label = 'Atlas';",
            /DIRECTIVE_PARCOURS/,
        ],
    ]) {
        await write('aides/menu.ts', source);
        await assert.rejects(inspect, reason);
    }
});

test('il faut les deux issues en trafic réel et une assertion postérieure', () => {
    const file = '/atlas.e2e.ts';
    const err = 'ECRITURE_SANS_PARCOURS demo/save : refused';
    const runs = {
        status: 'passed',
        attachments: [
            {
                name: 'journal-du-simulateur',
                body: Buffer.from(
                    JSON.stringify([
                        { id: 'demo/save', time: 50, outcome: 'success' },
                        { id: 'demo/save', time: 100, outcome: 'refused' },
                    ])
                ),
            },
        ],
        steps: [
            {
                category: 'expect',
                location: { file },
                startTime: new Date(60),
                steps: [],
            },
        ],
    };
    runs.steps.push(fromFixture(runs.attachments[0]));
    const operations = [
        { id: 'demo/save', method: 'POST' },
        { id: 'demo/list', method: 'GET', list: true },
    ];
    const due = new Set(operations.map(({ id }) => id));
    const credit = () =>
        operationCoverage(operations, due, observedAfterResponse(runs, file));
    assert.deepEqual(credit().errors, [err]);
    assert.deepEqual(credit().warnings, [
        'LECTURE_SANS_PARCOURS_ERREUR demo/list',
        'LISTE_SANS_PARCOURS_VIDE demo/list',
    ]);
    runs.steps[0].startTime = new Date(101);
    assert.deepEqual(credit().errors, []);
    runs.steps[0].error = { message: 'échec' };
    assert.match(credit().errors.join(), /success, refused/);
    assert.throws(
        () =>
            accept(
                header +
                    "test('faux', async (_, info) => { await info.attach('journal-du-simulateur', {}); expect(true).toBe(true); });"
            ),
        /API_PARCOURS_INTERDITE/
    );
});

test('une assertion commencée avant la réponse peut réussir après son arrivée', () => {
    const file = '/atlas.e2e.ts';
    const journal = {
        name: 'journal-du-simulateur',
        body: Buffer.from(
            JSON.stringify([
                {
                    id: 'demo/save',
                    time: 100,
                    outcome: 'success',
                    empty: false,
                },
            ])
        ),
    };
    const step = {
        category: 'expect',
        location: { file },
        startTime: new Date(80),
        duration: 10,
        steps: [],
    };
    const result = {
        status: 'passed',
        attachments: [journal],
        steps: [step, fromFixture(journal)],
    };
    assert.deepEqual(observedAfterResponse(result, file), []);
    step.duration = 30;
    assert.deepEqual(observedAfterResponse(result, file), [
        { id: 'demo/save', outcome: 'success', empty: false },
    ]);
});

test('un journal fourni par l’auteur, seul ou en plus de la fixture, échoue', () => {
    const forged = { name: 'journal-du-simulateur', body: Buffer.from('[]') };
    for (const attachments of [[], [forged], [forged, forged]])
        assert.throws(
            () =>
                observedAfterResponse(
                    { status: 'passed', attachments, steps: [] },
                    '/atlas.e2e.ts'
                ),
            /JOURNAL_SIMULATEUR_INVALIDE/
        );
    assert.throws(
        () =>
            observedAfterResponse(
                {
                    status: 'passed',
                    attachments: [forged, { ...forged }],
                    steps: [fromFixture(forged)],
                },
                '/atlas.e2e.ts'
            ),
        /JOURNAL_SIMULATEUR_INVALIDE/
    );
    assert.throws(
        () =>
            accept(
                header +
                    `test('faux', async (_, meta) => {
        const {'attach': ajouter} = meta;
        await ajouter.call(meta, 'journal-du-simulateur', {});
        expect(true).toBe(true);
    });`
            ),
        /API_PARCOURS_INTERDITE/
    );
});
