import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { CLIENT_REPORT } from './core/application-client.mjs';
import { compileActionRequestV2ExecutionModel } from './core/action-request-v2-compiler.mjs';
import { SOCLE_CLIENT_DIR, socleRoot } from './core/socle-names.mjs';
import { pascalCase } from './renderers/shared.mjs';
import { sessionApp } from './test-support/external-publication-fixture.mjs';
import {
    linkDependencies,
    nativeEnv,
    nxTarget,
    run,
} from './test-support/native-product.mjs';
import {
    addAllOperations,
    contractPath,
} from './test-support/session-client-fixture.mjs';
import {
    entityModels,
    loadReactCommand,
} from './test-support/react-command-modules.mjs';
import { loadRenderedCommand } from './test-support/rendered-command-modules.mjs';
import {
    entityCommandContract,
    entityCommandDefinitions,
} from './test-support/session-command-fixture.mjs';

for (const [profile, load, domain, notice] of [
    ['angular-pwa', loadRenderedCommand, 'observatory', 'message'],
    ['react-spa', loadReactCommand, 'equipment-hire', 'notice'],
]) {
    test(
        profile + ' : une commande publiée lit le refus problem+json',
        async (t) => {
            const backend = entityCommandContract(
                domain,
                undefined,
                (contract) => {
                    contract.operations
                        .find(({ id }) => id === `${domain}-refresh`)
                        .responses.find(
                            ({ status }) => status === 422
                        ).body.media_type = 'application/problem+json';
                }
            );
            const model = compileActionRequestV2ExecutionModel({
                definition: entityCommandDefinitions(backend, domain).refresh,
                backendContractDocument: backend.document,
                backendContractUri: backend.uri,
            });
            const { base, decoder } = await load(t, model);
            const body = {
                [notice]: 'Saisie refusée',
                errors: { label: ['Corriger'] },
            };
            const diagnostic = decoder[`decode${base}Failure`](422, {
                ...body,
                surplus: true,
            });
            assert.equal(diagnostic.message, 'Saisie refusée');
        }
    );

    test(
        profile + ' : le décodeur du client publie le corps déclaré',
        async (t) => {
            const model = entityModels(domain).refresh;
            const [action] = model.actions;
            action.error_presentations = [];
            action.failures.http_responses.push({
                status: 406,
                body_model_id: null,
                body_model_kind: null,
                envelope: null,
            });
            action.failures.http_responses.push({
                ...action.failures.http_responses.find(
                    ({ status }) => status === 422
                ),
                status: 409,
                envelope: {
                    kind: 'object',
                    data_field: 'detail',
                    error_field: 'bloque',
                    message_field: 'motif',
                },
            });
            const { base, decoder } = await load(t, model, {
                clientFailureBodies: true,
            });
            const decode = decoder['decode' + base + 'Failure'];
            const body = {
                [notice]: 'Saisie refusée',
                errors: { label: ['Corriger'] },
            };
            const result = decode(422, { ...body, surplus: 'À retirer' });
            assert.ok(result.response, 'corps déclaré absent du diagnostic');
            assert.deepEqual(JSON.parse(JSON.stringify(result.response)), {
                status: 422,
                body,
            });
            for (const [status, payload] of [
                [422, { ...body, errors: { label: [42] } }],
                [422, { errors: body.errors }],
                [406, body],
                [429, body],
            ]) {
                assert.deepEqual(
                    decode(status, payload),
                    decoder.diagnostic('request', status)
                );
            }
            assert.equal(decode(401, null).kind, 'unauthenticated');
            const envelope = { detail: body, bloque: true, motif: 'Refus' };
            assert.deepEqual(
                JSON.parse(
                    JSON.stringify(
                        decode(409, {
                            ...envelope,
                            detail: { ...body, surplus: true },
                            surplus: true,
                        }).response
                    )
                ),
                { status: 409, body: envelope }
            );
            assert.deepEqual(
                decode(409, { ...envelope, bloque: 'oui' }),
                decoder.diagnostic('request', 409)
            );

            const legacy = await load(t, model);
            assert.deepEqual(
                legacy.decoder['decode' + base + 'Failure'](422, body),
                decoder.diagnostic('request', 422)
            );
        }
    );
}

function facadeSpec({ profile, notice, base, module, endpoint }) {
    const angular = profile === 'angular-pwa';
    const facade = base + 'Facade';
    const source = base + 'Source';
    const dependencies = angular
        ? `import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { limitedRequest, RESPONSE_BYTES_LIMIT } from '../session/response-limits';
import { SESSION_ENDPOINTS } from '../session/session.types';`
        : `import { SessionTransport } from '../session/session.transport';`;
    const call = angular
        ? `TestBed.configureTestingModule({ providers: [
        provideHttpClient(withInterceptors([(request, next) => limitedRequest(request, next, RESPONSE_BYTES_LIMIT)])),
        ${facade}, ${source},
        { provide: SESSION_ENDPOINTS, useValue: [endpoint] },
    ] });
    const facade = TestBed.inject(${facade});
    vi.stubGlobal('fetch', reply);
    try {
        const pending = firstValueFrom(facade.submit({}));
        await expect(pending).rejects.toMatchObject({ code: 'ACTION_REQUEST_FAILURE' });
        assertDiagnostic(facade.error());
        expect(reply).toHaveBeenCalledOnce();
    } finally { vi.unstubAllGlobals(); TestBed.resetTestingModule(); }`
        : `const session = { endpoints: [endpoint], authorize: () => null, identity: () => 0 };
    const socle = {
        session,
        transport: new SessionTransport(session as unknown as ConstructorParameters<typeof SessionTransport>[0], reply),
    } as unknown as ConstructorParameters<typeof ${facade}>[0];
    const facade = new ${facade}(socle);
    await expect(facade.submit({})).rejects.toMatchObject({ code: 'ACTION_REQUEST_FAILURE' });
    assertDiagnostic(facade.getSnapshot().error);
    expect(reply).toHaveBeenCalledOnce();`;
    const diagnostic = angular
        ? `ReturnType<${facade}['error']>`
        : `ReturnType<${facade}['getSnapshot']>['error']`;
    return `import { expect, it, vi } from 'vitest';
import { ${facade}${angular ? ', ' + source : ''} } from './${module}';
${dependencies}
const endpoint = ${JSON.stringify(endpoint)};
const correction = 'Choisir une autre valeur';
const body = { ${notice}: 'Refus fictif', errors: { label: [correction] } };
const payload = { ...body, surplus: 'À retirer' };
const reply = vi.fn(async () => new Response(JSON.stringify(payload), {
    status: 422, headers: { 'Content-Type': 'application/problem+json; charset=utf-8' },
}));

function assertDiagnostic(error: ${diagnostic}): void {
    if (error?.response?.status !== 422) throw new Error('Refus typé absent');
    const field: string | undefined = error.response.body.errors['label']?.[0];
    expect(field).toBe(correction);
    expect(error.response.body).toEqual(body);
    expect(error.response.body.${notice}).toBe('Refus fictif');
    expect(error.kind).toBe('request');
    expect(error.fields).toEqual({});
}

it('livre le refus décodé dans la façade du client', async () => {
    ${call}
});
`;
}

for (const [profile, domain, notice] of [
    ['angular-pwa', 'observatory', 'message'],
    ['react-spa', 'equipment-hire', 'notice'],
]) {
    test(
        profile + ' : la façade du produit publie le refus typé',
        { timeout: 180_000 },
        async (t) => {
            const { root, shell } = await sessionApp(
                t,
                domain,
                (context) => {
                    addAllOperations(context, domain);
                    context.contract.operations
                        .find(({ id }) => id === domain + '-refresh')
                        .responses.find(
                            ({ status }) => status === 422
                        ).body.media_type = 'application/problem+json';
                },
                profile
            );
            const app = shell.appName;
            const socle = socleRoot(app);
            const dir = join(root, socle, SOCLE_CLIENT_DIR);
            const report = JSON.parse(
                await readFile(join(dir, CLIENT_REPORT), 'utf8')
            );
            const command = report.operations.find(
                ({ operation_id }) => operation_id === domain + '-refresh'
            );
            assert.equal(command.status, 'rendered', command.reason);
            const contract = JSON.parse(
                await readFile(join(root, contractPath(domain)), 'utf8')
            );
            const operation = contract.operations.find(
                ({ id }) => id === command.operation_id
            );
            const endpoint = {
                contract_id: command.contract_id,
                service_id: operation.service_id,
                base_url: 'https://api.example.test',
            };
            await writeFile(
                join(dir, 'failure-body.spec.ts'),
                facadeSpec({
                    profile,
                    notice,
                    endpoint,
                    base: pascalCase(command.client_id),
                    module: command.module,
                })
            );
            await linkDependencies(root);
            await run(
                process.execPath,
                [
                    join(root, 'node_modules/typescript/bin/tsc'),
                    '--noEmit',
                    '-p',
                    join(socle, 'tsconfig.spec.json'),
                ],
                { cwd: root, env: nativeEnv(root) }
            );
            const result = await nxTarget(root, app + '-socle', 'test');
            assert.equal(result.code, 0, result.output.slice(-6000));
            assert.match(result.output, /failure-body\.spec\.ts/);
        }
    );
}
