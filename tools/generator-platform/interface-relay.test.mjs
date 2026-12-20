import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    relayServiceTable,
    renderNginxTemplate,
} from './renderers/external-relay-renderer.mjs';

test('le relais préserve le chemin exact, ses descendants et la carte de cache', () => {
    const config = {
        protected_operations: [
            { service_id: 'stock', contract_id: 'catalogue' },
        ],
    };
    const table = relayServiceTable(config, 'ns');
    assert.deepEqual(
        table.map((entry) => entry.path),
        ['/api/stock/']
    );
    for (const services of [[], table]) {
        const nginx = renderNginxTemplate(services, 'ns');
        for (const line of [
            '    "~^/api/" "";',
            '    location ^~ /api/ {',
            '    location = /api {',
        ]) {
            assert.equal(
                nginx.split('\n').filter((value) => value === line).length,
                1,
                line
            );
        }
        assert.equal(
            nginx.includes('    location ^~ /api/stock/ {'),
            services.length === 1
        );
    }
});

import { externalWorker } from './renderers/application-workspace-renderer.mjs';
test('worker : remplacement unique et préfixe exact ou descendant', () => {
    const anchor =
        '    if (requestUrl.origin !== self.location.origin) return;\n';
    const expected =
        String.raw`    if (/^\/api(?:\/|$)/.test(requestUrl.pathname)) return;` +
        '\n';
    assert.equal(externalWorker(anchor), anchor + expected);
    assert.throws(() => externalWorker(''), /not the shell worker/);
    assert.throws(
        () => externalWorker(anchor + anchor),
        /not the shell worker/
    );
});
