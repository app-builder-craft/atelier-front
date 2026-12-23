// Les deux plans B appartiennent au même espace installé.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

import { SIGNATURE_FILES } from '../core/atelier-signature.mjs';
import { assertPhysicalPath } from '../core/external-application-paths.mjs';
import { interfaceLibraryName, interfaceRoot } from '../core/socle-names.mjs';
import { styleCases } from '../test-support/m7-style-cases.mjs';
import {
    confinedNode,
    record,
    targetArguments,
} from './external-application-runtime.mjs';

export async function qualifyStyleWiring(session, product, plans) {
    assert.deepEqual(plans.map(({ profile }) => profile).sort(), [
        'angular-pwa',
        'react-spa',
    ]);
    assert.equal(new Set(plans.map(({ app_name }) => app_name)).size, 2);
    const { scripts } = JSON.parse(
        await readFile(join(product, 'package.json'), 'utf8')
    );
    const workspace = SIGNATURE_FILES.support + '/check-workspace.mjs';
    assert.equal(scripts['check:workspace'], 'node ' + workspace);
    const lint = [
        'node_modules/nx/dist/bin/nx.js',
        'run-many',
        '-t',
        'lint',
        '--skipNxCache',
    ];
    assert.equal(scripts.lint, ['node', ...lint].join(' '));
    const run = (label, args, expected) => {
        const result = record(
            session,
            'C4/' + label,
            confinedNode(session, product, args),
            expected
        );
        return stripVTControlCharacters(result.stdout + '\n' + result.stderr);
    };
    const witnesses = [];
    for (const plan of plans) {
        assert.equal(plan.root, product);
        const { app_name: app, profile } = plan;
        const ui = interfaceLibraryName(app);
        const guard = 'Socle ' + app + ' : sources liées à jour.';
        const row = styleCases(profile).find(
            (item) => item.expected?.rule === 'color-no-hex'
        );
        assert.ok(row);
        witnesses.push({
            plan,
            ui,
            guard,
            row,
            root: join(product, interfaceRoot(app)),
        });
    }
    const healthy = (phase) => {
        run(phase + '/workspace', [workspace]);
        // Nx tait la sortie des tâches réussies : la preuve la demande.
        const output = run(phase + '/lint', [...lint, '--outputStyle=static']);
        for (const { ui, guard } of witnesses) {
            assert.ok(output.includes(guard), guard);
            assert.ok(output.includes(ui + ':lint-styles'), ui);
            assert.ok(output.split(/\s+/).includes(ui + ':lint'), ui);
        }
    };
    const directories = [];
    try {
        for (const witness of witnesses) {
            const { root, row, ui } = witness;
            const src = join(root, 'src');
            await assertPhysicalPath(src);
            const dir = await mkdtemp(join(src, 'c4-'));
            directories.push(dir);
            const file = join(dir, 'temoin-c4.css');
            witness.file = file;
            await writeFile(file, row.good, { flag: 'wx' });
            const config = join(root, 'stylelint.config.mjs');
            const invalid = join(dir, 'sans-regles.json');
            const cli = (path) => [
                join(product, 'node_modules/stylelint/bin/stylelint.mjs'),
                '--config',
                path,
                file,
            ];
            run(ui + '/config-valide', cli(config));
            await writeFile(invalid, '{}', { flag: 'wx' });
            try {
                const result = record(
                    session,
                    'C4/' + ui + '/config-invalide',
                    confinedNode(session, product, cli(invalid)),
                    {
                        negative: true,
                        diagnostic: /No rules found within configuration/,
                    }
                );
                assert.equal(result.status, 78);
            } finally {
                await unlink(invalid);
            }
            run(ui + '/config-restaurée', cli(config));
        }
        healthy('initial');
        for (const { plan, ui, guard, row, file } of witnesses) {
            await writeFile(file, row.bad);
            try {
                const output = run(
                    ui + '/refus',
                    targetArguments(plan, 'lint', ui),
                    { negative: true, diagnostic: /color-no-hex/ }
                );
                assert.ok(output.includes(guard), guard);
                assert.ok(output.includes(ui + ':lint-styles'), ui);
                assert.ok(output.includes('temoin-c4.css'));
                assert.ok(output.includes(row.expected.text.split(' (')[0]));
                assert.ok(
                    output.includes(
                        row.expected.line + ':' + row.expected.column
                    )
                );
            } finally {
                await writeFile(file, row.good);
            }
        }
        healthy('restauré');
    } finally {
        for (const dir of directories)
            await rm(dir, { recursive: true, force: true });
        await session.save();
    }
}
