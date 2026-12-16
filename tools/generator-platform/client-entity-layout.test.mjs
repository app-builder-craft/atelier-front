import { renderAngularApplicationSession } from './renderers/angular-application-session-renderer.mjs';
import { renderReactApplicationSession } from './renderers/react-application-session-renderer.mjs';
import { coqueSpecifiers } from './renderers/external-product-layout.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import ts from 'typescript';
import { clientFileName, operationDomains } from './core/client-domains.mjs';
import { clientModules } from './renderers/client-model-modules.mjs';
import { addAllOperations } from './test-support/session-client-fixture.mjs';
import { bindSessionProtocols } from './core/session-protocol.mjs';
import { renderApplicationClient } from './core/application-client.mjs';
import { writeExternalSessionDesign } from './test-support/external-session-fixture.mjs';

test('groupes par premier tag et préfixe commun de segments', () => {
    const operations = [
        { id: 'a', path: '/v1/catalogue/{id}' },
        { id: 'b', path: '/v1/payments', tags: ['Équipe locale', 'autre'] },
        { id: 'c', path: '/v1/courses' },
    ];
    const expected = new Map([
        ['a', { name: 'catalogue' }],
        ['b', { name: 'equipe-locale' }],
        ['c', { name: 'courses' }],
    ]);
    assert.deepEqual(operationDomains(operations), expected);
    assert.deepEqual(operationDomains(operations.toReversed()), expected);
    assert.deepEqual(
        operationDomains([{ id: 'root', path: '/' }]).get('root'),
        { name: 'default' }
    );
});
test('noms réservés et collisions indépendants de l’ordre', () => {
    assert.equal(
        operationDomains([{ id: 'index', path: '/api' }]).get('index').refusal,
        'CLIENT_GROUP_RESERVED'
    );
    const tags = ['Équipe', 'Equipe', 'index', 'CON', 'Models', '课程'];
    const input = tags.map((label, i) => ({
        id: String(i),
        path: '/v1',
        tags: [label],
    }));
    const result = operationDomains(input);
    for (const i of ['0', '1'])
        assert.equal(result.get(i).refusal, 'CLIENT_GROUP_COLLISION');
    for (const i of ['2', '3', '4'])
        assert.equal(result.get(i).refusal, 'CLIENT_GROUP_RESERVED');
    assert.match(result.get('5').name, /^t-[a-f0-9]+$/);
    assert.deepEqual(operationDomains(input.toReversed()), result);
});
test('composants UTF-8 longs distincts avec extension', () => {
    const a = 'é'.repeat(200);
    const x = clientFileName(a + 'x', '.contract.spec.ts'),
        y = clientFileName(a + 'y', '.contract.spec.ts');
    assert.ok(Buffer.byteLength(x) <= 255);
    assert.ok(x.endsWith('.contract.spec.ts'));
    assert.notEqual(x, y);
    assert.equal(clientFileName(a + 'x', '.contract.spec.ts'), x);
});

test('JsonValue reste réexporté mais son import suit les types locaux', () => {
    for (const local of [false, true]) {
        const modules = clientModules({
            contract: { id: 'alpha' },
            models: [{ id: 'address' }],
        });
        modules.add('save', 'gallery', {
            'src/response-runtime.ts': 'export const limit = 1;',
            'src/request.address.types.ts': `
                import type { JsonValue } from './models';
                export interface Address { city: JsonValue }
            `,
            'src/models.ts': `
                import type { Address } from './request.address.types';
                export type JsonValue = string | readonly JsonValue[];
                export interface Input {
                    address: Address;
                    JsonValue: string;
                    ${local ? 'extra: ReadonlyArray<JsonValue>;' : ''}
                }
            `,
        });
        const files = modules.finish();
        const operation = files['gallery/save.ts'];
        const imported = /import \{ type JsonValue \}/;
        assert.match(files['models/alpha/address.ts'], imported);
        assert.match(
            operation,
            /export type \{JsonValue\} from "\.\.\/models\/alpha\/_runtime"/
        );
        assert.equal(imported.test(operation), local);
    }
});

function render(count, contractId = 'alpha') {
    const modules = clientModules({
        contract: { id: contractId },
        models: [{ id: 'record' }],
    });
    for (let i = 0; i < count; i++) {
        const id = 'request-' + i;
        const path = modules.add(id, 'gallery', {
            'src/response.record.types.ts':
                'export interface Record {id:string}',
            'src/response.record.decoder.ts':
                "import type { Record } from './response.record.types'; export function decodeModelRecord(record:Record){return record.id;}",
            ['src/' + id + '.ts']:
                "import {decodeModelRecord} from './response.record.decoder'; export const call" +
                i +
                ' = decodeModelRecord;',
            ['src/' + id + '.contract.spec.ts']:
                'import {call' + i + "} from './" + id + ".decoder';",
        });
        assert.equal(path, 'gallery/' + id);
    }
    return modules.finish();
}
test('10 puis 1 288 opérations gardent un seul décodeur partagé et les mêmes octets', () => {
    const small = render(10),
        large = render(1288);
    for (const [path, source] of Object.entries(small))
        assert.equal(large[path], source, path);
    assert.equal(Object.keys(large).length, 1288 * 2 + 1);
    assert.deepEqual(
        Object.keys(large).filter((path) =>
            large[path].includes('function decodeModelRecord(')
        ),
        ['models/alpha/record.ts']
    );
    assert.match(
        large['gallery/request-1287.ts'],
        /\.\.\/models\/alpha\/record/
    );
    assert.equal(
        existsSync(new URL('./core/client-model-modules.mjs', import.meta.url)),
        false
    );
});
test('les modèles homonymes ont des imports distincts et résolus', () => {
    const files = {};
    for (const id of ['alpha', 'beta']) {
        const plan = render(1, id);
        for (const [path, text] of Object.entries(plan))
            files['/' + path] = text;
        const module = '/gallery/request-0.ts';
        const ref = ts.preProcessFile(files[module]).importedFiles[0].fileName;
        const resolved = ts.resolveModuleName(
            ref,
            module,
            { moduleResolution: ts.ModuleResolutionKind.Bundler },
            {
                fileExists: (path) => Object.hasOwn(files, path),
                readFile: (path) => files[path],
            }
        );
        assert.equal(
            resolved.resolvedModule.resolvedFileName,
            '/models/' + id + '/record.ts'
        );
    }
});

test('les imports des opérations, modèles et specs se résolvent sur les deux piles', async (t) => {
    const domain = 'observatory';
    const root = await mkdtemp(
        join(await realpath(tmpdir()), 'client-modules-')
    );
    t.after(() => rm(root, { recursive: true, force: true }));
    const input = await writeExternalSessionDesign(root, domain, (context) =>
        addAllOperations(context, domain)
    );
    await bindSessionProtocols(input.design, (path) =>
        readFile(join(root, path))
    );
    for (const profile of ['angular-pwa', 'react-spa']) {
        const { files, report } = await renderApplicationClient({
            productRoot: root,
            appName: 'session-observatory',
            design: input.design,
            experienceId: input.experienceId,
            profile,
        });
        assert.equal(report.rendered, 13, profile);
        const sources = new Map(
            Object.entries(files).map(([path, source]) => [
                '/client/' + path,
                source,
            ])
        );
        assert.ok(!Object.hasOwn(files, 'index.ts'));
        const render =
            profile === 'angular-pwa'
                ? renderAngularApplicationSession
                : renderReactApplicationSession;
        const session = await render({
            design: input.design,
            experience: input.design.experiences.find(
                (e) => e.id === input.experienceId
            ),
            prefix: 'app',
            appName: 'session-observatory',
            layout: coqueSpecifiers('session-observatory'),
            routePattern: '^/$',
        });
        for (const [path, text] of Object.entries(session))
            if (path.startsWith('src/app/session/'))
                sources.set(path.slice(7), text);
        const indexes = new Map();
        for (const op of report.operations.filter(
            (op) => op.status === 'rendered'
        )) {
            assert.ok(files[op.module + '.ts'], op.module);
            assert.ok(files[op.module + '.contract.spec.ts'], op.module);
            const [group, base] = op.module.split('/');
            const key = group + '/index.ts';
            const symbol = op.client_id.replace(/-([a-z])/g, (_, letter) =>
                letter.toUpperCase()
            );
            indexes.set(
                key,
                (indexes.get(key) ?? '') +
                    'export * as ' +
                    symbol +
                    " from './" +
                    base +
                    "';\n"
            );
        }
        for (const [path, expected] of indexes)
            assert.equal(files[path], expected, path);
        for (const [path, source] of sources) {
            if (!path.startsWith('/client/') || !path.endsWith('.ts')) continue;
            for (const { fileName } of ts.preProcessFile(source)
                .importedFiles) {
                if (!fileName.startsWith('.')) continue;
                const { resolvedModule } = ts.resolveModuleName(
                    fileName,
                    path,
                    { moduleResolution: ts.ModuleResolutionKind.Bundler },
                    {
                        fileExists: (key) => sources.has(key),
                        readFile: (key) => sources.get(key),
                    }
                );
                assert.ok(
                    resolvedModule,
                    profile + ' ' + path + ' ' + fileName
                );
            }
        }
    }
});
