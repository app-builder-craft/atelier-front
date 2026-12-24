// Export natif, sans identité (première application réelle, F1) : le refus dit
// exactement quoi fournir, avec le guide, et ce qu'il dit suffit.
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

import { compileOpenApiBackendContract } from './adapters/openapi-adapter.mjs';
import { compileTolerantOpenApi } from './adapters/openapi-tolerant-adapter.mjs';
import { imperfectDocument } from './fixtures/openapi-imperfect-document.mjs';
import { CONTRACT, validDocument } from './fixtures/openapi-test-document.mjs';

const backendContractSchema = JSON.parse(
    await readFile(
        new URL('./schemas/backend-contract.schema.json', import.meta.url)
    )
);
const ENVIRONMENT = 'x-atelier-environment';

for (const [reading, compile, fixture] of [
    ['stricte', compileOpenApiBackendContract, validDocument],
    ['tolérante', compileTolerantOpenApi, imperfectDocument],
])
    test(`lecture ${reading} : l’identité manquante est demandée, puis suffit`, async () => {
        const read = (document) =>
            compile({
                document,
                snapshotUri: 'descriptions/openapi.json',
                snapshotSha256: 'a'.repeat(64),
                backendContractSchema,
            });
        const document = fixture();
        const identity = document[CONTRACT];
        delete document[CONTRACT];
        for (const server of document.servers) delete server[ENVIRONMENT];
        let message;
        assert.throws(
            () => read(document),
            (error) => {
                message = error.message;
                return true;
            }
        );
        assert.match(message, /--openapi-overlay <overlay\.json>/);
        for (const key of [CONTRACT, ENVIRONMENT, ...Object.keys(identity)])
            assert.ok(message.includes(key), key);
        const [, guide] = /Guide: (\S+)$/.exec(message);
        await access(new URL('../../' + guide, import.meta.url));
        // Les valeurs que le message donne.
        document[CONTRACT] = {
            contract_id: 'sample',
            service_id: 'sample',
            source_id: 'sample',
            lifecycle: /lifecycle "(\w+)"/.exec(message)[1],
            authority: /authority "(\w+)"/.exec(message)[1],
        };
        assert.throws(
            () => read(document),
            /servers\/0\/x-atelier-environment: this server does not name its environment; .+Guide: \S+$/
        );
        for (const [index, server] of document.servers.entries())
            server[ENVIRONMENT] = 'env-' + index;
        assert.ok(read(document));
        // Une identité mal formée garde le refus court.
        document[CONTRACT].extra = true;
        if (reading === 'stricte')
            assert.throws(
                () => read(document),
                /keys must be exactly [a-z_, ]+$/
            );
    });
