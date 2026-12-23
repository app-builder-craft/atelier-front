// CI #389, commit 3 : chemins d'opération d'API de la session (opérations
// protégées), versionnés compris (`/v1.0/…`). Les chemins de page restent
// stricts. La frontière du Bearer au runtime est prouvée par la spec Angular
// `action-request-session.spec.ts` et `session-bearer-boundary.test.mjs`.
// Commit 7c (décision T-C2, a′, ADR 0108) : un gabarit `{nom}` est admis
// seulement pour un paramètre DÉCLARÉ, une fois, jamais en premier segment ;
// un refus propre aux paramètres est NOMMÉ.
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import test from 'node:test';

import { validateApplicationDesign } from './core/application-design.mjs';
import {
    canonicalOperationPath,
    canonicalSessionPath,
    operationPathRefusal,
} from './core/application-design-session.mjs';
import {
    createApplicationSessionFixture,
    SESSION_FIXTURE_DOMAINS,
} from './test-support/application-session-fixture.mjs';
import { TEMPLATE_CASES } from './test-support/bearer-boundary-attacks.mjs';
import {
    entityCommandContract,
    entityProtectedOperations,
} from './test-support/session-command-fixture.mjs';

test('chemin d’opération : segments [A-Za-z0-9_.-]+, sans . ni .., sans encodage', () => {
    for (const path of [
        '/',
        '/v1.0/console/login',
        '/v1.0/console/privacy/accept',
        '/a-b/c_d',
        '/v2.1.3/x',
        '/' + 'x'.repeat(513),
        '/s'.repeat(34),
    ])
        assert.equal(canonicalOperationPath(path), path, path);
    for (const path of [
        '/.',
        '/..',
        '/./a',
        '/a/./b',
        '/a/../b',
        '/a/..',
        '/a//b',
        '//host',
        '/a/',
        '/%2e%2e/a',
        '/a?x=1',
        '/a#x',
        '/a\\b',
        'https://host/a',
        'javascript:x',
        'a/b',
        undefined,
    ])
        assert.equal(canonicalOperationPath(path), null, String(path));
});

test('chemin de page : reste strict, sans point', () => {
    for (const path of ['/v1.0', '/v1.0/x', '/a.b'])
        assert.equal(canonicalSessionPath(path), null, path);
    assert.equal(
        canonicalSessionPath('/territorial-structure/regions'),
        '/territorial-structure/regions'
    );
});

test('session : opérations protégées versionnées acceptées, segments . et .. refusés, pages strictes', async (t) => {
    const fixture = await createApplicationSessionFixture({
        domain: 'equipment-hire',
    });
    t.after(() => rm(fixture.root, { recursive: true, force: true }));
    const { design, schemas, contracts } = fixture;
    const protectedPaths =
        design.experiences[0].session.protected_operations.map(
            (operation) => operation.path
        );
    assert.ok(protectedPaths.length > 0);
    assert.ok(protectedPaths.every((path) => path.startsWith('/v1.0/')));
    assert.deepEqual(
        validateApplicationDesign(
            design,
            schemas['application-design'],
            contracts
        ),
        []
    );
    // Même changement dans le contrat et la conception : seul le chemin
    // d'opération décide.
    for (const path of ['/v1.0/../consents', '/v1.0/./consents']) {
        const changed = structuredClone(design);
        const binding = changed.experiences[0].session.protected_operations[0];
        const changedContracts = new Map(
            [...contracts].map(([key, entry]) => [key, structuredClone(entry)])
        );
        changedContracts
            .get(binding.contract_id)
            .contract.operations.find(
                (operation) => operation.id === binding.operation_id
            ).path = path;
        binding.path = path;
        assert.deepEqual(
            validateApplicationDesign(
                changed,
                schemas['application-design'],
                changedContracts
            ),
            [
                `APP_SESSION_BINDING $.experiences[${design.experiences[0].id}].session.protected_operations[0].path: ${path} is not a canonical path`,
            ],
            path
        );
    }
    const page = structuredClone(design);
    page.pages[0].path = '/v1.0';
    assert.notDeepEqual(
        validateApplicationDesign(
            page,
            schemas['application-design'],
            contracts
        ),
        []
    );
});

test('a′ : un segment {nom} entier, déclaré, une seule fois, jamais en premier', () => {
    for (const [path, declared, reason] of TEMPLATE_CASES) {
        assert.equal(
            operationPathRefusal(path, declared),
            reason,
            `${path} ${declared}`
        );
        assert.equal(
            canonicalOperationPath(path, declared),
            reason === null ? path : null,
            path
        );
    }
    // Sans noms déclarés, la règle d'avant (O-C5a-2) : tout gabarit refusé.
    assert.equal(canonicalOperationPath('/users/{id}'), null);
});

for (const domain of SESSION_FIXTURE_DOMAINS)
    test(`a′ : la session couvre les gabarits du contrat, et nomme chaque refus de gabarit : ${domain}`, async (t) => {
        const fixture = await createApplicationSessionFixture({ domain });
        t.after(() => rm(fixture.root, { recursive: true, force: true }));
        const { design, schemas } = fixture;
        const backend = entityCommandContract(domain);
        const contractId = backend.contract.contract.id;
        const contracts = (contract) =>
            new Map([
                [
                    contractId,
                    { ...fixture.contracts.get(contractId), contract },
                ],
            ]);
        design.experiences[0].session.protected_operations.push(
            ...entityProtectedOperations(backend.contract, domain)
        );
        const validate = (value, contract) =>
            validateApplicationDesign(
                value,
                schemas['application-design'],
                contracts(contract)
            );
        assert.deepEqual(validate(design, backend.contract), []);
        // Sans l'extension du contrat, les opérations couvertes n'existent
        // pas : refus de la session.
        assert.deepEqual(validate(design, fixture.contract), [
            `APP_SESSION_BINDING $.experiences[${design.experiences[0].id}].session.protected_operations[${fixture.design.experiences[0].session.protected_operations.length - entityProtectedOperations(backend.contract, domain).length}].operation_id: the target contract has no operation ${contractId}:${entityProtectedOperations(backend.contract, domain)[0].operation_id}`,
        ]);
        const target = `${domain}-relocate`;
        for (const [rewrite, reason] of [
            [(path) => path.replace(/^[^{]*/, '/'), 'leading-parameter'],
            [
                (path) => path.replace(/\{([a-z_]+)\}/, '{$1}/{$1}'),
                'repeated-parameter',
            ],
        ]) {
            const changed = structuredClone(design);
            const contract = structuredClone(backend.contract);
            const operation = contract.operations.find(
                (entry) => entry.id === target
            );
            const binding =
                changed.experiences[0].session.protected_operations.find(
                    (entry) => entry.operation_id === target
                );
            operation.path = rewrite(operation.path);
            assert.notEqual(operation.path, binding.path);
            binding.path = operation.path;
            const errors = validate(changed, contract);
            assert.equal(errors.length, 1, errors.join('\n'));
            assert.match(
                errors[0],
                new RegExp(
                    `^APP_SESSION_OPERATION_PATH: protected operation ${contractId}:${target} path .* is refused \\(${reason}\\)$`
                )
            );
        }
    });
