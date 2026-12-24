import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { parse as parseYaml } from 'yaml';

import { readCiActionVersions } from './ci-action-versions.mjs';
import { classifyLibraryCiImpact } from './library-ci-impact.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Seule la réponse exacte « false » dispense de la preuve ; une sortie vide non.
const ISOLATION_CONDITION = "steps.library-impact.outputs.isolation != 'false'";
const INTEGRATION_CONDITION =
    "steps.library-impact.outputs.integration == 'true'";
const DURABILITY_CONTRACT =
    'tools/generator-platform/contracts/publication-durability.contract.json';

function workflow(name) {
    return parseYaml(
        readFileSync(join(ROOT, '.github/workflows', name), 'utf8')
    );
}

function requiredContexts() {
    return JSON.parse(
        readFileSync(join(ROOT, '.github/branch-protection.main.json'), 'utf8')
    ).required_status_checks.contexts;
}

function step(job, predicate, label) {
    const found = job.steps.find(predicate);
    assert.ok(found, label);
    return found;
}

function localModuleClosure(entrypoints) {
    const pending = [...entrypoints];
    const visited = new Set();
    while (pending.length > 0) {
        const path = pending.pop();
        if (visited.has(path)) continue;
        visited.add(path);
        const content = readFileSync(join(ROOT, path), 'utf8');
        const source = ts.createSourceFile(
            path,
            content,
            ts.ScriptTarget.Latest,
            true,
            ts.ScriptKind.JS
        );
        function visit(node) {
            if (
                (ts.isImportDeclaration(node) ||
                    ts.isExportDeclaration(node)) &&
                node.moduleSpecifier &&
                ts.isStringLiteral(node.moduleSpecifier) &&
                node.moduleSpecifier.text.startsWith('.')
            ) {
                const absolute = resolve(
                    ROOT,
                    dirname(path),
                    node.moduleSpecifier.text
                );
                pending.push(relative(ROOT, absolute).split(sep).join('/'));
            }
            ts.forEachChild(node, visit);
        }
        visit(source);
    }
    return [...visited].sort();
}

function assertConditionalDeepJob(job, output, command, versions) {
    const expected =
        output === 'isolation' ? ISOLATION_CONDITION : INTEGRATION_CONDITION;
    assert.equal(job.if, undefined, 'le job requis ne doit jamais être sauté');

    const checkout = step(
        job,
        (candidate) => candidate.uses === versions['actions/checkout'],
        'checkout absent'
    );
    assert.equal(checkout.if, undefined, 'checkout devenu conditionnel');
    assert.equal(
        checkout.with?.['fetch-depth'],
        0,
        'le diff doit disposer de l’historique complet'
    );

    const node = step(
        job,
        (candidate) => candidate.uses === versions['actions/setup-node'],
        'setup-node absent'
    );
    assert.equal(node.if, undefined, 'setup-node devenu conditionnel');

    const impact = step(
        job,
        (candidate) => candidate.id === 'library-impact',
        'sélecteur d’impact absent'
    );
    assert.equal(
        impact.if,
        undefined,
        'sélecteur d’impact devenu conditionnel'
    );
    assert.match(impact.run, /tools\/library-ci-impact\.mjs/);
    assert.match(impact.run, />> "\$GITHUB_OUTPUT"/);
    assert.match(impact.env.LIBRARY_DIFF_BASE, /origin\/\{0\}/);
    // Sur un push : le parent, lu dans l'objet commit (un clone peu profond
    // le voit), et résolu sans repli ; l'arbre vide seulement pour un commit
    // sans parent (un `HEAD~1` nu n'existe pas pour un commit racine).
    assert.doesNotMatch(impact.env.LIBRARY_DIFF_BASE, /HEAD~1/);
    assert.match(impact.run, /base="\$LIBRARY_DIFF_BASE"/);
    assert.match(
        impact.run,
        /if git cat-file -p HEAD \| grep -q '\^parent '; then base=\$\(git rev-parse --verify HEAD~1\); else base=\$\(git hash-object -t tree \/dev\/null\); fi/
    );
    assert.doesNotMatch(impact.run, /rev-parse --verify -q/);
    assert.doesNotMatch(impact.run, /\$\{\{/);

    const deep = step(
        job,
        (candidate) => candidate.run?.includes(command),
        `preuve profonde absente : ${command}`
    );
    assert.equal(deep.if, expected);

    for (const candidate of job.steps.filter(
        (item) =>
            item.uses?.startsWith('oven-sh/setup-bun@') ||
            item.run?.includes('bun install --frozen-lockfile')
    )) {
        if (candidate.uses?.startsWith('oven-sh/setup-bun@'))
            assert.equal(candidate.uses, versions['oven-sh/setup-bun']);
        assert.equal(
            candidate.if,
            expected,
            `étape coûteuse non bornée : ${candidate.name ?? candidate.uses}`
        );
    }
}

describe('politique CI bibliothèque proportionnelle', () => {
    // Les deux jobs requis de ci.yml tournent sur Intel : la pénurie de
    // machines Apple Silicon les laissait sans machine, donc sans fusion. La
    // nightly et nx-migrations, qui ne bloquent rien, restent sur Apple Silicon.
    it('épingle les deux jobs macOS requis sur Intel, les trois autres sur Apple Silicon', () => {
        const ci = workflow('ci.yml');
        const nightly = workflow('nightly-integration.yml');
        const nx = workflow('nx-migrations.yml');

        assert.deepEqual(
            ci.jobs['publication-durability'].strategy.matrix.include,
            [
                {
                    profile: 'linux-ext4',
                    runner: 'ubuntu-24.04',
                    platform: 'linux',
                },
                {
                    profile: 'macos-apfs',
                    runner: 'macos-15-intel',
                    platform: 'darwin',
                },
            ]
        );
        // Le contrat de durabilité nomme la machine de chaque profil : il doit
        // dire celle que ci.yml emploie vraiment.
        assert.deepEqual(
            JSON.parse(
                readFileSync(join(ROOT, DURABILITY_CONTRACT), 'utf8')
            ).filesystem_profiles.map(({ id, ci_runner }) => [id, ci_runner]),
            ci.jobs['publication-durability'].strategy.matrix.include.map(
                ({ profile, runner }) => [profile, runner]
            )
        );
        assert.deepEqual(
            ci.jobs['library-candidate-isolation'].strategy.matrix.include,
            [
                {
                    profile: 'linux-docker',
                    runner: 'ubuntu-24.04',
                    platform: 'linux',
                },
                {
                    profile: 'macos-sandbox',
                    runner: 'macos-15-intel',
                    platform: 'darwin',
                },
            ]
        );
        assert.deepEqual(
            nightly.jobs['library-candidate-isolation'].strategy.matrix.include,
            [
                { profile: 'linux-docker', runner: 'ubuntu-24.04' },
                { profile: 'macos-sandbox', runner: 'macos-15' },
            ]
        );
        for (const job of [nx.jobs.calculate, nx.jobs.qualification]) {
            assert.deepEqual(job.strategy.matrix.os, [
                'ubuntu-latest',
                'macos-15',
            ]);
        }
    });

    it('conserve les trois contextes requis tout en bornant les preuves profondes', () => {
        const ci = workflow('ci.yml');
        const { versions, errors } = readCiActionVersions(
            'des preuves bibliothèque'
        );
        assert.deepEqual(errors, []);
        const isolation = ci.jobs['library-candidate-isolation'];
        const integration = ci.jobs['library-end-to-end'];

        assert.equal(
            isolation.name,
            'Library candidate isolation (${{ matrix.profile }})'
        );
        assert.deepEqual(
            isolation.strategy.matrix.include.map(({ profile }) => profile),
            ['linux-docker', 'macos-sandbox']
        );
        assert.equal(
            integration.name,
            'Library integration (create-app → Material → Tailwind)'
        );

        assertConditionalDeepJob(
            isolation,
            'isolation',
            'bun run check:library-candidate-isolation',
            versions
        );
        assertConditionalDeepJob(
            integration,
            'integration',
            'bun run check:library-setup-integration',
            versions
        );

        const contexts = requiredContexts();
        for (const context of [
            'Library candidate isolation (linux-docker)',
            'Library candidate isolation (macos-sandbox)',
            'Library integration (create-app → Material → Tailwind)',
        ]) {
            assert.ok(
                contexts.includes(context),
                `contexte requis absent : ${context}`
            );
        }
    });

    it('garde une passe nightly profonde, manuelle et non conditionnelle', () => {
        const { versions, errors } = readCiActionVersions(
            'de la passe nightly'
        );
        assert.deepEqual(errors, []);
        const nightly = workflow('nightly-integration.yml');
        const triggers = nightly.on ?? nightly.true;
        assert.ok(triggers.schedule, 'schedule nightly absent');
        assert.ok(
            triggers.workflow_dispatch !== undefined,
            'déclenchement manuel absent'
        );

        const isolation = nightly.jobs['library-candidate-isolation'];
        const integration = nightly.jobs['library-end-to-end'];
        assert.deepEqual(
            isolation.strategy.matrix.include.map(({ profile }) => profile),
            ['linux-docker', 'macos-sandbox']
        );

        for (const [job, command] of [
            [isolation, 'bun run check:library-candidate-isolation'],
            [integration, 'bun run check:library-setup-integration'],
        ]) {
            for (const action of ['actions/checkout', 'actions/setup-node']) {
                step(
                    job,
                    (candidate) => candidate.uses === versions[action],
                    `version nightly attendue : ${versions[action]}`
                );
            }
            const deep = step(
                job,
                (candidate) => candidate.run?.includes(command),
                `preuve nightly absente : ${command}`
            );
            assert.equal(
                deep.if,
                undefined,
                'preuve nightly devenue conditionnelle'
            );
            assert.equal(job.if, undefined, 'job nightly devenu conditionnel');
        }
    });

    it('couvre la fermeture réelle des modules exécutés par les deux preuves', () => {
        const isolationClosure = localModuleClosure([
            'tools/library-setup/sandbox.integration.test.mjs',
        ]);
        for (const path of isolationClosure) {
            assert.equal(
                classifyLibraryCiImpact([path]).isolation,
                true,
                `dépendance isolation non classifiée : ${path}`
            );
        }

        const integrationClosure = localModuleClosure([
            'tools/add-library.mjs',
            'tools/check-library-setup.mjs',
            'tools/create-app.mjs',
            'tools/library-setup/check-create-app-add-library-integration.mjs',
        ]);
        for (const path of integrationClosure) {
            assert.equal(
                classifyLibraryCiImpact([path]).integration,
                true,
                `dépendance intégration non classifiée : ${path}`
            );
        }
    });
});
