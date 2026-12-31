import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { parse } from 'yaml';
import { configure } from './configuration.mjs';
import { modeles, temporary, writeModels } from './fixtures.mjs';

for (const pile of ['go', 'aspnet', 'axum']) {
    test(`projet.yml est composé avec les actions ${pile} et la garde originale`, (t) => {
        const root = temporary(t);
        writeModels(root, pile);
        mkdirSync(join(root, '.github/workflows'), { recursive: true });
        configure(root, { relecteur: 'relecteur', pile });
        const read = (file) =>
            readFileSync(join(root, '.github/workflows', file), 'utf8');
        assert.equal(
            read('garde.yml'),
            modeles.garde.replace('SERVICE: .', 'SERVICE: serveur')
        );
        assert.equal(read('versions-atelier.yml'), 'name: Veille\n');
        const result = parse(read('projet.yml'));
        assert.deepEqual(result.on, { pull_request: { branches: ['main'] } });
        assert.deepEqual(result.permissions, { contents: 'read' });
        assert.deepEqual(result.env, { TZ: 'UTC' });
        const {
            selection,
            serveur,
            mobile,
            web,
            synchronisation,
            projet,
            ...extra
        } = result.jobs;
        assert.deepEqual(extra, {});
        const sides = { serveur, web, mobile, synchronisation };
        const expression = (value) => '${{ ' + value + ' }}';
        assert.deepEqual(
            selection.outputs,
            Object.fromEntries(
                Object.keys(sides).map((side) => [
                    side,
                    expression(`steps.choix.outputs.${side}`),
                ])
            )
        );
        assert.deepEqual(selection.steps, [
            modeles.checkout,
            {
                id: 'choix',
                run: '.github/controle selection >> "$GITHUB_OUTPUT"',
            },
            modeles.node,
            { run: 'node web/.atelier/support/scan-history.mjs' },
        ]);
        for (const [side, job] of Object.entries(sides)) {
            assert.equal(job.needs, 'selection');
            assert.equal(job.if, `needs.selection.outputs.${side} == 'true'`);
        }
        const serverActions = [
            {
                uses: './serveur/.github/actions/outils',
                with: { service: 'serveur' },
            },
            {
                uses: './serveur/.github/actions/verifier',
                with: { service: 'serveur' },
            },
        ];
        assert.equal(serveur['runs-on'], 'serveur-' + pile);
        assert.equal(synchronisation['runs-on'], 'serveur-' + pile);
        assert.equal(mobile['runs-on'], 'mobile');
        assert.equal(web['runs-on'], 'web');
        assert.equal(selection['runs-on'], 'web');
        assert.equal(projet['runs-on'], 'web');
        assert.deepEqual(serveur.steps, [modeles.checkout, ...serverActions]);
        assert.deepEqual(mobile.steps, [
            modeles.checkout,
            modeles.java,
            { run: './verifier' },
        ]);
        assert.deepEqual(mobile.defaults, {
            run: { 'working-directory': 'mobile' },
        });
        assert.deepEqual(web.steps, [
            modeles.checkout,
            {
                run: '# Séparez la modification\n.github/*|synchroniser|essayer|serveur/Makefile) controls',
            },
            modeles.node,
            modeles.bun,
            { run: 'bun run verify' },
        ]);
        assert.deepEqual(synchronisation.steps.slice(3, -1), [
            modeles.node,
            modeles.bun,
            ...serverActions,
        ]);
        assert.equal(
            synchronisation.steps[2].with.ref,
            expression('steps.atelier.outputs.revision')
        );
        assert.match(
            synchronisation.steps.at(-1).run,
            /PROJET_BASE=\$\(git rev-parse HEAD\^1\) \.\/synchroniser --verifier$/
        );
        assert.equal(projet.name, 'Projet');
        assert.equal(projet.if, 'always()');
        assert.deepEqual(projet.needs, ['selection', ...Object.keys(sides)]);
        assert.equal(
            projet.steps[1].env.SELECTION,
            expression('needs.selection.result')
        );
        const flags = Object.keys(sides).map((side) => side.toUpperCase());
        assert.equal(
            projet.steps[1].run,
            '.github/controle verdict "$SELECTION" ' +
                flags.map((flag) => `"$${flag}" "$${flag}_RESULTAT"`).join(' ')
        );
        for (const side of Object.keys(sides)) {
            assert.equal(
                projet.steps[1].env[side.toUpperCase()],
                expression(`needs.selection.outputs.${side}`)
            );
            assert.equal(
                projet.steps[1].env[side.toUpperCase() + '_RESULTAT'],
                expression(`needs.${side}.result`)
            );
        }
    });
}
