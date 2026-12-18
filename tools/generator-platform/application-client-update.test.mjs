// Lot 2, commit 11 (T-C1, suite du commit 7c ; v3 V3.9 ligne 11 ; ADR 0111) :
// `update-app` re-rend le client du socle. Contrat retouché (commandes de
// l'entité) et couverture de session ajoutée à la conception → le plan
// AJOUTE leurs dossiers au client, et leur opération est dans la
// configuration de session qui décide du Bearer ; puis une opération retirée
// du contrat → le plan RETIRE son dossier (`removed`). Deux produits fictifs.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import ts from 'typescript';

import { CLIENT_REPORT } from './core/application-client.mjs';
import {
    planApplicationUpdate,
    publicApplicationUpdatePlan,
} from './core/application-update.mjs';
import { publishApplicationUpdate } from './core/application-update-transaction.mjs';
import { pathExists } from './core/external-application-paths.mjs';
import {
    SOCLE_CLIENT_DIR,
    SOCLE_SESSION_DIR,
    socleRoot,
} from './core/socle-names.mjs';
import { pascalCase } from './renderers/shared.mjs';
import { TOOLS_ROOT } from './test-support/external-application-fixture.mjs';
import { sessionApp } from './test-support/external-publication-fixture.mjs';
import { SESSION_FIXTURE_DOMAINS } from './test-support/external-session-fixture.mjs';
import { emfile, injectPipelineFault } from './test-support/pipeline-fault.mjs';
import {
    contractPath,
    editSessionClientInputs,
    sessionCoverage,
} from './test-support/session-client-fixture.mjs';
import {
    addEntityCommands,
    COMMAND_ROLES,
} from './test-support/session-command-fixture.mjs';

const clientPath = (report, id) =>
    report.operations.find(
        (entry) => entry.client_id === id && entry.status === 'rendered'
    ).module + '.ts';
const quiet = { run: () => undefined };

async function update(product) {
    const options = { workspaceRoot: TOOLS_ROOT, targetRoot: product.root };
    const plan = await planApplicationUpdate(options);
    const [visible] = publicApplicationUpdatePlan(plan).apps;
    await publishApplicationUpdate(
        { ...options, expectedPlanId: plan.plan_id },
        quiet
    );
    return visible;
}

const changed = (visible, prefix) =>
    visible.files
        .filter(({ path }) => path.startsWith(prefix))
        .map(({ change }) => change);

// Module TypeScript du produit, transpilé puis chargé (imports de types
// seulement).
async function productModule(path, builder) {
    let source = await readFile(path, 'utf8');
    if (builder) {
        const tree = ts.createSourceFile(
            path,
            source,
            ts.ScriptTarget.Latest,
            true
        );
        const matches = tree.statements.filter(
            (node) =>
                ts.isFunctionDeclaration(node) && node.name?.text === builder
        );
        assert.equal(matches.length, 1);
        source = matches[0].getText(tree);
    }
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
        },
    });
    return import(
        `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`
    );
}

const UUID = '3f2b8c1e-0d4a-4c7e-9b1a-2f6d8e9a0b1c';
const pathValue = (type) =>
    type === 'uuid' ? UUID : type === 'integer' ? 42 : 'frame-01';
const camel = (name) =>
    name.replace(/[._-]+([A-Za-z0-9])/g, (_match, letter) =>
        letter.toUpperCase()
    );

// Décision et adresse issues des fichiers du produit. Les littéraux sont
// lus via l’AST, la fabrique et le contrôle viennent du module de session.
async function assertCommandsBearer(product, app, domain, commands) {
    const session = join(product.root, socleRoot(app), SOCLE_SESSION_DIR);
    const store = await readFile(join(session, 'session.store.ts'), 'utf8');
    assert.doesNotMatch(store, /protected_operations/);
    const projection = await readFile(
        join(session, 'session.projection.ts'),
        'utf8'
    );
    const access = await readFile(join(session, 'operation-access.ts'), 'utf8');
    const declarations = ts
        .createSourceFile('access.ts', access, ts.ScriptTarget.Latest, true)
        .statements.filter(
            (node) =>
                !ts.isImportDeclaration(node) &&
                !node.getText().includes('HttpContextToken')
        )
        .map((node) => node.getText())
        .join('\n');
    const { outputText } = ts.transpileModule(
        projection + '\n' + declarations,
        {
            compilerOptions: {
                target: ts.ScriptTarget.ES2022,
                module: ts.ModuleKind.ESNext,
            },
        }
    );
    const { declareOperation, operationMatches } = await import(
        'data:text/javascript;base64,' +
            Buffer.from(outputText).toString('base64')
    );
    const base = 'https://api.example.test/base/';
    const contract = JSON.parse(
        await readFile(join(product.root, contractPath(domain)), 'utf8')
    );
    const client = join(product.root, socleRoot(app), SOCLE_CLIENT_DIR);
    for (const id of commands) {
        const operation = contract.operations.find((entry) => entry.id === id);
        const file = join(
            client,
            clientPath(
                JSON.parse(await readFile(join(client, CLIENT_REPORT), 'utf8')),
                id
            )
        );
        const text = await readFile(file, 'utf8');
        const tree = ts.createSourceFile(
            file,
            text,
            ts.ScriptTarget.Latest,
            true
        );
        const calls = tree.statements
            .filter(ts.isVariableStatement)
            .flatMap((node) => node.declarationList.declarations)
            .filter((node) => node.name.getText() === 'operationAccess');
        assert.equal(calls.length, 1);
        const init = calls[0].initializer;
        assert.equal(init.expression.getText(), 'declareOperation');
        const binding = Object.fromEntries(
            init.arguments[0].properties.map((item) => {
                assert.ok(ts.isStringLiteral(item.initializer));
                return [item.name.text, item.initializer.text];
            })
        );
        assert.equal(binding.operation_id, id);
        assert.equal(
            binding.security_scheme_id,
            operation.access.security_scheme_ids[0]
        );
        const own = declareOperation(binding);
        const endpoints = [
            {
                contract_id: contract.contract.id,
                service_id: operation.service_id,
                base_url: base,
            },
        ];
        const decide = (url, method, entry) =>
            operationMatches(entry, url, method, endpoints);
        const request = await productModule(
            file,
            'build' + pascalCase(id) + 'Path'
        );
        const input = Object.fromEntries(
            operation.request.parameters
                .filter((parameter) => parameter.in === 'path')
                .map((parameter) => [
                    camel(parameter.name),
                    pathValue(parameter.type.name),
                ])
        );
        const url = [
            base.replace(/\/$/, ''),
            request[`build${pascalCase(id)}Path`](input).replace(/^\//, ''),
        ].join('/');
        const { method } = operation;
        assert.equal(decide(url, method, undefined), false);
        assert.equal(decide(url, method, { ...own }), false);
        assert.equal(
            decide(url, method, own),
            true,
            `${domain} ${id} : son entrée décide`
        );
        const other = method === 'POST' ? 'PUT' : 'POST';
        assert.equal(
            decide(url, other, own),
            false,
            `${domain} ${id} : une autre méthode n'a pas le jeton`
        );
        assert.equal(
            decide(`${url}/x`, method, own),
            false,
            `${domain} ${id} : un autre gabarit n'a pas le jeton`
        );
    }
}

// Correction après les relecteurs A et B (A-4, B-2 ; ADR 0111 § 4) : une
// erreur d'environnement passagère pendant le rendu du client par
// `update-app` fait échouer le PLAN ; elle ne devient jamais un refus qui
// omettrait ou retirerait (`removed`) une opération. Relancé, le plan ajoute
// les commandes. Placé en premier : la mémoire du pipeline (celle du
// processus) ne connaît pas encore le contrat retouché.
test('ADR 0111 § 4 : update-app sous une panne passagère échoue sans rien retirer, puis ajoute les commandes', async (t) => {
    const domain = 'observatory';
    const fault = injectPipelineFault(t);
    const product = await sessionApp(t, domain);
    const dir = `${socleRoot(product.shell.appName)}/${SOCLE_CLIENT_DIR}`;
    const reportPath = join(product.root, dir, CLIENT_REPORT);
    const before = await readFile(reportPath, 'utf8');
    const commands = COMMAND_ROLES.map((role) => `${domain}-${role}`);
    await editSessionClientInputs(product, domain, ({ contract, protocol }) => {
        addEntityCommands(contract, domain);
        protocol.protected_operations.push(
            ...sessionCoverage(contract, commands)
        );
    });
    fault.once(emfile);
    await assert.rejects(
        planApplicationUpdate({
            workspaceRoot: TOOLS_ROOT,
            targetRoot: product.root,
        }),
        (error) => error?.code === 'EMFILE',
        'update-app : la panne fait échouer le plan, sans refus nommé'
    );
    assert.equal(fault.armed, false, 'panne consommée par le pipeline');
    assert.equal(await readFile(reportPath, 'utf8'), before, 'socle inchangé');
    const added = await update(product);
    const after = JSON.parse(await readFile(reportPath, 'utf8'));
    for (const id of commands) {
        const changes = changed(added, `${dir}/${clientPath(after, id)}`);
        assert.ok(changes.length > 0, id);
        assert.ok(
            changes.every((change) => change === 'added'),
            id
        );
    }
    assert.deepEqual(
        changed(added, `${dir}/`).filter((change) => change === 'removed'),
        []
    );
    assert.equal(after.rendered, JSON.parse(before).rendered + 5);
    assert.ok(
        after.operations.every((entry) => !/EMFILE/.test(entry.reason ?? ''))
    );
});

test('T-C1 : update-app ajoute au client les commandes du contrat retouché, sous leur Bearer, puis retire une opération retirée', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const product = await sessionApp(t, domain);
        const app = product.shell.appName;
        const dir = `${socleRoot(app)}/${SOCLE_CLIENT_DIR}`;
        const report = async () =>
            JSON.parse(
                await readFile(join(product.root, dir, CLIENT_REPORT), 'utf8')
            );
        const before = await report();
        assert.ok(before.rendered > 0, domain);
        const commands = COMMAND_ROLES.map((role) => `${domain}-${role}`);
        for (const id of commands)
            assert.ok(
                !before.operations.some((entry) => entry.client_id === id)
            );
        // L'auteur retouche le contrat et couvre les commandes par la session.
        await editSessionClientInputs(
            product,
            domain,
            ({ contract, protocol }) => {
                addEntityCommands(contract, domain);
                protocol.protected_operations.push(
                    ...sessionCoverage(contract, commands)
                );
            }
        );
        const added = await update(product);
        const after = await report();
        for (const id of commands) {
            const changes = changed(added, `${dir}/${clientPath(after, id)}`);
            assert.ok(changes.length > 0, `${domain} ${id}`);
            assert.ok(
                changes.every((change) => change === 'added'),
                `${domain} ${id}`
            );
        }
        assert.deepEqual(changed(added, `${dir}/${CLIENT_REPORT}`), [
            'replaced',
        ]);
        assert.equal(after.contract_operations, before.contract_operations + 5);
        assert.equal(after.rendered, before.rendered + 5, domain);
        // Le Bearer (B-A7 ; correction A-5) : pour chaque commande ajoutée,
        // l'adresse construite par le client RENDU reçoit le jeton selon la
        // décision RENDUE de la session, par SON entrée de la configuration
        // rendue : sa méthode et son gabarit, jamais une autre.
        await assertCommandsBearer(product, app, domain, commands);
        // Opération retirée du contrat (et de la couverture) → `removed`.
        const gone = `${domain}-relocate`;
        await editSessionClientInputs(
            product,
            domain,
            ({ contract, protocol }) => {
                contract.operations = contract.operations.filter(
                    (operation) => operation.id !== gone
                );
                protocol.protected_operations =
                    protocol.protected_operations.filter(
                        (entry) => entry.operation_id !== gone
                    );
            }
        );
        const removed = await update(product);
        const changes = changed(removed, `${dir}/${clientPath(after, gone)}`);
        assert.ok(changes.length > 0, domain);
        assert.ok(
            changes.every((change) => change === 'removed'),
            domain
        );
        assert.equal(
            await pathExists(join(product.root, dir, clientPath(after, gone))),
            false
        );
        assert.equal((await report()).rendered, after.rendered - 1, domain);
    }
});
