// Lot 2, commit 11 (conception v1 § 4.4 point 1 ; v2 R2.1.5 ; v3 V3.9
// ligne 11 ; ADR 0111) : le client sur TOUT le contrat, zone du socle rendue
// par `create-app`. Deux produits fictifs aux structures différentes, à
// toutes les opérations de l'entité. NOMBRE rendu = opérations du contrat −
// refus nommés ; chaque refus de la dérivation par son texte exact ; zone,
// API publique et inventaire de l'appli.
import assert, { AssertionError } from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import {
    CLIENT_REPORT,
    pipelineRefusal,
    renderApplicationClient,
} from './core/application-client.mjs';
import { bindSessionProtocols } from './core/session-protocol.mjs';
import { planExternalApplicationShell } from './core/application-workspace.mjs';
import { canonicalizeGeneratedFiles } from './core/canonicalize-generated.mjs';
import {
    SOCLE_CLIENT_DIR,
    SOCLE_ENTRY,
    socleRoot,
} from './core/socle-names.mjs';
import { appManifestPath } from './renderers/external-product-layout.mjs';
import {
    installMetadataOnly,
    prepareFixture,
} from './test-support/external-application-fixture.mjs';
import {
    SESSION_FIXTURE_DOMAINS,
    sessionShellOptions,
    writeExternalSessionDesign,
} from './test-support/external-session-fixture.mjs';
import {
    addAllOperations,
    contractPath,
    probeOperation,
} from './test-support/session-client-fixture.mjs';

async function product(t, domain, edit) {
    const fixture = await prepareFixture(t);
    const input = await writeExternalSessionDesign(
        fixture.root,
        domain,
        (context) => {
            addAllOperations(context, domain);
            edit?.(context);
        }
    );
    await bindSessionProtocols(input.design, (path) =>
        readFile(join(fixture.root, path))
    );
    return { ...fixture, input };
}
const contractOf = async (root, domain) =>
    JSON.parse(await readFile(join(root, contractPath(domain)), 'utf8'));
const clientOf = (root, input) =>
    renderApplicationClient({
        productRoot: root,
        appName: `session-${input.domain}`,
        design: input.design,
        experienceId: input.experienceId,
        profile: 'angular-pwa',
    });

test('NOMBRE : rendues = opérations du contrat − refus nommés, zone du socle, deux domaines', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        const { root, plan: workspace, input } = await product(t, domain);
        await installMetadataOnly(workspace);
        const shell = sessionShellOptions(input);
        const plan = await planExternalApplicationShell(shell);
        const app = shell.appName;
        const dir = `${socleRoot(app)}/${SOCLE_CLIENT_DIR}`;
        const contract = await contractOf(root, domain);
        const text = plan.files[`${dir}/${CLIENT_REPORT}`];
        assert.ok(text, `${domain} : rapport du client absent du socle`);
        const report = JSON.parse(text);
        // Compté sur le contrat lui-même, jamais sur le rapport.
        const ids = contract.operations.map((operation) => operation.id);
        assert.equal(report.contract_operations, ids.length, domain);
        assert.deepEqual(
            report.operations.map((entry) => entry.operation_id).sort(),
            [...ids].sort(),
            domain
        );
        const refused = report.operations.filter(
            (entry) => entry.status === 'refused'
        );
        const rendered = report.operations.filter(
            (entry) => entry.status === 'rendered'
        );
        assert.equal(report.rendered, ids.length - refused.length, domain);
        assert.equal(report.refused, refused.length, domain);
        // Seule la page sans champ simple est refusée, par son nom.
        assert.deepEqual(
            refused.map(({ operation_id, reason }) => [operation_id, reason]),
            [
                [
                    `${domain}-history`,
                    `CLIENT_READ_FIELDS: ${domain}-history has no readable field`,
                ],
            ],
            domain
        );
        assert.deepEqual(
            rendered
                .filter((entry) => entry.unread_fields)
                .map(({ operation_id, unread_fields }) => [
                    operation_id,
                    unread_fields,
                ]),
            domain === 'observatory'
                ? [['observatory-catalogue', ['items']]]
                : [],
            domain
        );
        // Un fichier par opération rendue, l'index, le rapport : rien d'autre.
        const paths = Object.keys(plan.files).filter((path) =>
            path.startsWith(`${dir}/`)
        );
        // Canoniques à leur chemin du produit : la disposition du socle ne les
        // reformate pas.
        const client = Object.fromEntries(
            paths.map((path) => [path, plan.files[path]])
        );
        assert.deepEqual(
            await canonicalizeGeneratedFiles(client),
            client,
            domain
        );
        const expected = new Set([CLIENT_REPORT]);
        for (const entry of rendered) {
            const [group, base] = entry.module.split('/');
            assert.equal(base, entry.client_id);
            expected.add(entry.module + '.ts');
            expected.add(group + '/index.ts');
            expected.add(entry.module + '.contract.spec.ts');
        }
        for (const path of paths) {
            const local = path.slice(dir.length + 1);
            if (local.startsWith('models/')) continue;
            assert.ok(expected.delete(local), path);
        }
        assert.deepEqual([...expected], []);
        assert.equal(plan.files[`${dir}/index.ts`], undefined);
        assert.doesNotMatch(
            plan.files[`${socleRoot(app)}/${SOCLE_ENTRY}`],
            /['"]\.\/client/
        );
        const inventory = new Set(
            JSON.parse(plan.files[appManifestPath(app)]).generated_files.map(
                (entry) => entry.path
            )
        );
        for (const path of paths) assert.ok(inventory.has(path), path);
        // Les verbes : GET lecture, le reste commande.
        for (const entry of rendered)
            assert.equal(
                entry.verb,
                contract.operations.find(
                    (operation) => operation.id === entry.operation_id
                ).method === 'GET'
                    ? 'read'
                    : 'command',
                entry.operation_id
            );
    }
});

test('refus nommés de la dérivation, chacun par son texte exact ; homonyme suffixé Body', async (t) => {
    for (const domain of SESSION_FIXTURE_DOMAINS) {
        let suffix;
        const { root, input } = await product(t, domain, ({ contract }) => {
            const inspect = `${domain}-inspect`;
            probeOperation(contract, inspect, `${domain}-probe-head`, (op) => {
                op.method = 'HEAD';
            });
            probeOperation(contract, inspect, `${domain}-probe-uncovered`);
            const open = (op) => {
                op.access = {
                    mode: 'public',
                    security_scheme_ids: [],
                    permissions: [],
                };
            };
            probeOperation(
                contract,
                inspect,
                `${domain}-probe-header`,
                (op) => {
                    open(op);
                    op.request.parameters.push({
                        ...structuredClone(
                            contract.operations.find(
                                (entry) => entry.id === inspect
                            ).request.parameters[0]
                        ),
                        name: 'X-Probe',
                        in: 'header',
                        required: true,
                    });
                }
            );
            const service = structuredClone(contract.services[0]);
            service.id = `${domain}-annex`;
            contract.services.push(service);
            probeOperation(contract, inspect, `${domain}-probe-annex`, (op) => {
                open(op);
                op.service_id = service.id;
            });
            probeOperation(contract, inspect, `${domain}-probe`, open);
            probeOperation(contract, inspect, `${domain}.probe`, open);
            // Un champ lu au nom de prototype : refus du pipeline de lecture.
            const sheet = structuredClone(
                contract.models.find(
                    (model) =>
                        model.id ===
                        contract.operations
                            .find((entry) => entry.id === inspect)
                            .responses.find(
                                (entry) => entry.outcome === 'success'
                            ).body.model_id
                )
            );
            sheet.id = `${domain}-probe-sheet`;
            sheet.fields.push({
                ...structuredClone(sheet.fields[0]),
                name: 'constructor',
            });
            contract.models.push(sheet);
            probeOperation(contract, inspect, `${domain}-probe-proto`, (op) => {
                open(op);
                op.responses.find(
                    (entry) => entry.outcome === 'success'
                ).body.model_id = sheet.id;
            });
            // Commande dont un champ du corps porte le nom du paramètre de
            // chemin : le champ du corps prend le suffixe `Body`.
            const modify = contract.operations.find(
                (entry) => entry.id === `${domain}-modify`
            );
            const [parameter] = modify.request.parameters.filter(
                (entry) => entry.in === 'path'
            );
            const body = structuredClone(
                contract.models.find(
                    (model) => model.id === modify.request.body.model_id
                )
            );
            body.id = `${domain}-probe-body`;
            body.fields.push({
                ...structuredClone(body.fields[0]),
                name: parameter.name,
                type: { kind: 'primitive', name: 'string' },
            });
            contract.models.push(body);
            const command = structuredClone(modify);
            command.id = `${domain}-probe-suffix`;
            command.path = `/probes/suffix/{${parameter.name}}`;
            command.request.body.model_id = body.id;
            open(command);
            contract.operations.push(command);
            suffix = parameter.name;
        });
        const { report, files } = await clientOf(root, input);
        const contractId = (await contractOf(root, domain)).contract.id;
        const reason = (id) =>
            report.operations.find((entry) => entry.operation_id === id)
                ?.reason;
        assert.deepEqual(
            [
                'probe-head',
                'probe-uncovered',
                'probe-header',
                'probe-annex',
                'probe-proto',
            ].map((id) => reason(`${domain}-${id}`)),
            [
                `CLIENT_METHOD: ${domain}-probe-head uses HEAD`,
                `CLIENT_SESSION_COVERAGE: ${domain}-probe-uncovered is protected and absent from session.protected_operations`,
                `CLIENT_HEADER: ${domain}-probe-header requires header X-Probe`,
                `CLIENT_SERVICE_ENDPOINT: ${domain}-probe-annex service ${domain}-annex has no session endpoint`,
                `$.queries[0].read_model: LIST_QUERY_EXTERNAL_READ_NAME: read field constructor is a prototype name refused by the socle decoder (${domain}-probe-proto)`,
            ],
            domain
        );
        // `a.b` et `a-b` : même identifiant de client ; le second (ordre des
        // identifiants) est refusé, le premier rendu.
        assert.equal(reason(`${domain}-probe`), undefined, domain);
        assert.equal(
            reason(`${domain}.probe`),
            `CLIENT_ID_COLLISION: ${domain}.probe has the client id of ${contractId}:${domain}-probe`
        );
        assert.equal(reason(`${domain}-probe-suffix`), undefined, domain);
        const models =
            files[
                report.operations.find(
                    (entry) => entry.operation_id === domain + '-probe-suffix'
                ).module + '.ts'
            ];
        const name = suffix.replace(/_([a-z0-9])/g, (_m, c) => c.toUpperCase());
        assert.match(models, new RegExp(`\\b${name}\\b`), domain);
        assert.match(models, new RegExp(`\\b${name}Body\\b`), domain);
        // Les opérations d'origine restent rendues : le contrat est valide.
        assert.equal(reason(`${domain}-modify`), undefined, domain);
        assert.equal(
            report.rendered + report.refused,
            report.contract_operations
        );
    }
});

// Lot 2, étape D, commit 12 : React a son client ; un profil sans pipeline
// n'en a pas.
test('aucun client hors appli à session, ni pour un profil sans pipeline', async (t) => {
    const { root, input } = await product(t, 'observatory');
    for (const options of [
        { profile: 'vue-spa' },
        { design: { ...input.design, experiences: [] } },
        {
            design: {
                ...input.design,
                experiences: input.design.experiences.map(
                    ({ session: _session, ...experience }) => experience
                ),
            },
        },
    ])
        assert.equal(
            await renderApplicationClient({
                productRoot: root,
                appName: 'session-observatory',
                design: input.design,
                experienceId: input.experienceId,
                profile: 'angular-pwa',
                ...options,
            }),
            undefined
        );
});

// Lot 2, étape D, commit 12 : la mémoire du processus porte le profil dans
// sa clé. Une MÊME définition rendue par les deux piles dans un même
// processus : chaque pile reçoit SES fichiers, jamais ceux de l'autre.
test('deux piles, une même définition : chaque pile reçoit son propre client', async (t) => {
    const { root, input } = await product(t, 'observatory');
    const render = (profile) =>
        renderApplicationClient({
            productRoot: root,
            appName: 'session-observatory',
            design: input.design,
            experienceId: input.experienceId,
            profile,
        });
    const angular = await render('angular-pwa');
    const react = await render('react-spa');
    const sources = (client) =>
        client.report.operations
            .filter((op) => op.status === 'rendered')
            .map((op) => client.files[op.module + '.ts']);
    assert.ok(sources(angular).length > 0, 'sources Angular absentes');
    assert.equal(sources(react).length, sources(angular).length);
    for (const text of sources(angular))
        assert.match(text, /from '@angular\/core'/, 'source Angular : pile');
    for (const text of sources(react))
        assert.doesNotMatch(
            text,
            /@angular\//,
            'source React : sortie Angular relue'
        );
    assert.deepEqual(react.report, angular.report, 'rapports des deux piles');
});

test('contrats de référence hors client : seules les opérations des contrats cibles comptent', async (t) => {
    const { root, input } = await product(t, 'observatory');
    const [target] = input.design.backend_contracts;
    assert.equal(target.role, 'target');
    const { report } = await renderApplicationClient({
        productRoot: root,
        appName: 'session-observatory',
        design: {
            ...input.design,
            backend_contracts: [
                ...input.design.backend_contracts,
                { ...target, id: 'observatory-reference', role: 'reference' },
            ],
        },
        experienceId: input.experienceId,
        profile: 'angular-pwa',
    });
    const contract = await contractOf(root, 'observatory');
    assert.equal(report.contract_operations, contract.operations.length);
    assert.equal(report.refused, 1);
});

// Correction après les relecteurs A et B (A-4, B-2 ; ADR 0111 § 4) : la
// frontière entre un refus du pipeline et une erreur qui arrête la commande.
// Le comportement de bout en bout (panne injectée, rien de mémorisé) est
// prouvé par `application-client-errors.test.mjs`.
test('ADR 0111 § 4 : seule une Error simple sans code est un refus du pipeline ; toute autre erreur remonte', () => {
    const operation = { id: 'observatory-browse' };
    const root = '/produit/fictif';
    const refusal = pipelineRefusal(
        new Error(
            `invalid active list-query definition:\n$.x: AR_GRAPH_BODY: corps refusé ${root}/descriptions/x.json`
        ),
        operation,
        root
    );
    assert.equal(
        refusal.message,
        '$.x: AR_GRAPH_BODY: corps refusé ./descriptions/x.json (observatory-browse)'
    );
    assert.equal(
        Object.getPrototypeOf(Object.getPrototypeOf(refusal)),
        Error.prototype
    );
    class Subclass extends Error {}
    for (const [label, error] of [
        ['TypeError', new TypeError('x')],
        ['ReferenceError', new ReferenceError('x')],
        ['RangeError', new RangeError('x')],
        ['SyntaxError', new SyntaxError('x')],
        ['URIError', new URIError('x')],
        ['AssertionError', new AssertionError({ message: 'x' })],
        ['sous-classe', new Subclass('x')],
        [
            'erreur à code (EMFILE)',
            Object.assign(new Error('EMFILE: too many open files'), {
                code: 'EMFILE',
            }),
        ],
        [
            'erreur à code non défini',
            Object.assign(new Error('x'), { code: undefined }),
        ],
        ['texte', 'x'],
        ['null', null],
    ])
        assert.throws(
            () => pipelineRefusal(error, operation, root),
            (thrown) => thrown === error,
            `${label} : remonte, n'est pas un refus`
        );
});

for (const profile of ['angular-pwa', 'react-spa']) {
    test(`${profile} génère la coque avec un refus limité à la lecture multimédia`, async (t) => {
        const domain = 'observatory';
        const operationId = 'lanterne-lire-page';
        const { plan: workspace, input } = await product(
            t,
            domain,
            ({ contract }) => {
                probeOperation(
                    contract,
                    `${domain}-catalogue`,
                    operationId,
                    (operation) => {
                        const success = operation.responses.find(
                            ({ outcome }) => outcome === 'success'
                        );
                        const { body } = success;
                        success.bodies = [
                            {
                                ...structuredClone(body),
                                media_type: 'application/a2ui+json',
                            },
                            body,
                        ];
                        delete success.body;
                    }
                );
            }
        );
        await installMetadataOnly(workspace);
        const shell = sessionShellOptions(input, profile);
        const { files } = await planExternalApplicationShell(shell);
        const dir = `${socleRoot(shell.appName)}/${SOCLE_CLIENT_DIR}`;
        const report = JSON.parse(files[`${dir}/${CLIENT_REPORT}`]);
        assert.deepEqual(
            report.operations.find(
                ({ operation_id }) => operation_id === operationId
            ),
            {
                contract_id: input.design.backend_contracts[0].id,
                operation_id: operationId,
                client_id: operationId,
                status: 'refused',
                reason: `CLIENT_RESPONSE_MEDIA: ${operationId} declares multiple response media types for HTTP 200`,
            }
        );
        assert.equal(
            report.operations.find(
                ({ operation_id }) => operation_id === `${domain}-catalogue`
            ).status,
            'rendered'
        );
        assert.ok(
            !Object.keys(files).some((path) => path.includes(operationId))
        );
    });
}
