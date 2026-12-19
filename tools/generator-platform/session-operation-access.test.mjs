import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import {
    renderOperationAccess,
    operationDeclaration,
} from './renderers/session-operation-access.mjs';
import { PATH_TEMPLATE_MATCH_SOURCE } from './core/path-parameter-value.mjs';

const contract = { id: 'books' };
const operation = {
    request_policy: {
        authentication: {
            mode: 'host',
            schemes: [{ id: 'access', kind: 'bearer' }],
        },
    },
    transport: {
        service_id: 'library',
        operation_id: 'read',
        method: 'GET',
        path: '/books/{id}',
    },
};
const endpoints = [
    {
        contract_id: 'books',
        service_id: 'library',
        base_url: 'https://books.example/api',
    },
];

test('la politique publique ne crée aucune identité, un schéma divergent échoue', () => {
    assert.equal(
        operationDeclaration(contract, {
            ...operation,
            request_policy: { authentication: { mode: 'omit' } },
        }),
        undefined
    );
    assert.throws(
        () =>
            operationDeclaration(contract, {
                ...operation,
                request_policy: {
                    authentication: {
                        mode: 'host',
                        schemes: [{ kind: 'other', id: 'access' }],
                    },
                },
            }),
        /SESSION_OPERATION_SCHEME/
    );
});
for (const angular of [true, false])
    test(
        (angular ? 'Angular' : 'React') +
            ' exige une déclaration originale, son point de service et son gabarit',
        async () => {
            const source = renderOperationAccess(angular).replace(
                "import {templateRequestMatches} from './session.projection';",
                PATH_TEMPLATE_MATCH_SOURCE
            );
            if (angular) await import('@angular/compiler');
            const http = import.meta.resolve('@angular/common/http');
            const { outputText } = ts.transpileModule(
                source.replace("'@angular/common/http'", JSON.stringify(http)),
                {
                    compilerOptions: {
                        module: ts.ModuleKind.ESNext,
                        target: ts.ScriptTarget.ES2022,
                    },
                }
            );
            const { declareOperation, operationMatches, OPERATION_ACCESS } =
                await import(
                    'data:text/javascript;base64,' +
                        Buffer.from(outputText).toString('base64')
                );
            const data = operationDeclaration(contract, operation);
            const declaration = declareOperation(data);
            assert.ok(Object.isFrozen(declaration));
            const url = 'https://books.example/api/books/42';
            const viaTransport = angular
                ? new (await import('@angular/common/http')).HttpContext()
                      .set(OPERATION_ACCESS, declaration)
                      .get(OPERATION_ACCESS)
                : declaration;
            assert.ok(operationMatches(viaTransport, url, 'GET', endpoints));
            for (const [
                reason,
                ref,
                target = url,
                method = 'GET',
                services = endpoints,
            ] of [
                ['objet source', data],
                ['manuel', undefined],
                ['copie', { ...declaration }],
                [
                    'autre origine',
                    declaration,
                    'https://other.example/api/books/42',
                ],
                ['autre méthode', declaration, url, 'POST'],
                [
                    'autre chemin',
                    declaration,
                    'https://books.example/api/other/42',
                ],
                [
                    'service ambigu',
                    declaration,
                    url,
                    'GET',
                    [...endpoints, ...endpoints],
                ],
                [
                    'autre contrat',
                    declareOperation({ ...data, contract_id: 'other' }),
                ],
                [
                    'autre service',
                    declareOperation({ ...data, service_id: 'other' }),
                ],
            ])
                assert.equal(
                    operationMatches(ref, target, method, services),
                    false,
                    reason
                );
        }
    );

import { mkdir, writeFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { sha256 } from './core/generation-manifest.mjs';
import { assertPublishedOperation } from './core/external-action-request.mjs';
import { createApplicationSessionFixture } from './test-support/application-session-fixture.mjs';
import { externalizeSession } from './test-support/session-protocol-fixture.mjs';

test('publication autonome : seul le protocole scellé autorise une opération protégée', async (t) => {
    const { root, design } = await createApplicationSessionFixture({
        domain: 'observatory',
    });
    t.after(() => rm(root, { recursive: true, force: true }));
    const { document, path } = externalizeSession(
        design,
        'descriptions/session/session.protocol.json'
    );
    design.schema_version = '1.4.0';
    const seal = async (genre, path, object) => {
        const bytes = Buffer.from(JSON.stringify(object));
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), bytes);
        return { genre, path, bytes: bytes.length, sha256: sha256(bytes) };
    };
    const source = await seal('design', 'app.json', design);
    const protocol = await seal('protocol', path, document);
    const manifest = {
        sources: [source, protocol],
        design_ref: source,
        experience_id: design.experiences[0].id,
    };
    const app = { productRoot: root, manifest };
    const { contract_id, security_scheme_id, ...transport } =
        document.protected_operations[0];
    const check = (changes = {}) =>
        assertPublishedOperation(
            app,
            { id: contract_id },
            {
                transport: { ...transport, ...changes },
                request_policy: {
                    authentication: {
                        mode: 'host',
                        schemes: [{ kind: 'bearer', id: security_scheme_id }],
                    },
                },
            }
        );
    await check();
    await assert.rejects(
        check({ operation_id: 'absent' }),
        /SESSION_OPERATION_UNDECLARED/
    );
    for (const field of ['method', 'path', 'service_id'])
        await assert.rejects(
            check({ [field]: 'different' }),
            /SESSION_OPERATION_UNDECLARED/
        );
    await writeFile(join(root, path), '{}');
    await assert.rejects(check(), /SESSION_OPERATION_STALE/);
});
