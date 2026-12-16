// CI #389, jalon 1 : un contrat backend lu en mode graphe 2.1 a son propre
// budget (CONTRACT_GRAPH_LIMITS), le même pour le compilateur et la cible. Les
// observations d'exécution gardent OBSERVATION_LIMITS, inchangé.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { computeExternalAngularActionRequestTarget } from './action-request-v2-targets.mjs';
import {
    ACTION_RESULT_GRAPH_LIMITS,
    actionGraphTypeAtPointer,
    CONTRACT_GRAPH_LIMITS,
    parseContractGraph,
} from './core/action-request-result-graph.mjs';
import {
    OBSERVATION_LIMITS,
    observationInputPrimitives as io,
} from './core/runtime-observation-evidence.mjs';
import { createApplicationSessionFixture } from './test-support/application-session-fixture.mjs';

// Même décompte que le préflight du lecteur borné : chaînes, ouvrants, , et :.
function tokens(text) {
    let quoted = false;
    let escaped = false;
    let count = 0;
    for (const char of text) {
        if (quoted) {
            if (!escaped && char === '"') quoted = false;
            else if (escaped) escaped = false;
            else if (char === '\\') escaped = true;
        } else if (char === '"') {
            quoted = true;
            count++;
        } else if ('{[,:'.includes(char)) count++;
    }
    return count;
}

// Comme une adoption : chaque liste `evidence` du contrat est triplée.
function triple(node) {
    if (Array.isArray(node)) node.forEach(triple);
    else if (node && typeof node === 'object')
        for (const [key, value] of Object.entries(node))
            if (key === 'evidence' && Array.isArray(value))
                node[key] = [...value, ...value, ...value];
            else triple(value);
}

async function paddedTarget(t, passes) {
    const fixture = await createApplicationSessionFixture({
        domain: 'observatory',
    });
    t.after(() => rm(fixture.root, { recursive: true, force: true }));
    const definitionPath = join(
        fixture.root,
        'definitions/observatory-enter.json'
    );
    const definition = JSON.parse(await readFile(definitionPath, 'utf8'));
    const contractPath = join(fixture.root, definition.backend_contract.uri);
    const contract = JSON.parse(await readFile(contractPath, 'utf8'));
    for (let pass = 0; pass < passes; pass++) triple(contract);
    const text = JSON.stringify(contract, null, 2) + '\n';
    await writeFile(contractPath, text);
    definition.backend_contract.sha256 = createHash('sha256')
        .update(text)
        .digest('hex');
    await writeFile(definitionPath, JSON.stringify(definition, null, 2) + '\n');
    const hostBindings = { services: fixture.hostBindings.services };
    return {
        tokens: tokens(text),
        compute: async () =>
            computeExternalAngularActionRequestTarget({
                definitionPath,
                definitionDocument: await readFile(definitionPath),
                artifactRoot: fixture.root,
                hostBindings: () => hostBindings,
            }),
    };
}

test('les deux cardinalités historiques traversent la cible extérieure', async (t) => {
    for (const [factor, former] of [
        [1, 4096],
        [4, 32768],
    ]) {
        const padded = await paddedTarget(t, factor);
        assert.ok(padded.tokens > former);
        assert.equal(
            typeof (await padded.compute()).files['src/index.ts'],
            'string'
        );
    }
});
test('observation et contrat partagent le budget de profondeur', () => {
    assert.equal(OBSERVATION_LIMITS.depth, CONTRACT_GRAPH_LIMITS.depth);
    assert.equal(ACTION_RESULT_GRAPH_LIMITS.depth, CONTRACT_GRAPH_LIMITS.depth);
    const document = Buffer.from(
        JSON.stringify({
            groups: Array.from({ length: 50 }, () =>
                Array.from({ length: 92 }, (_, i) => i)
            ),
        })
    );
    assert.equal(io.parse(document).groups.flat().length, 4600);
    assert.equal(parseContractGraph(document).groups.flat().length, 4600);
    assert.throws(
        () =>
            parseContractGraph(Buffer.alloc(17), process.cwd(), {
                ...CONTRACT_GRAPH_LIMITS,
                documentBytes: 16,
            }),
        /INPUT_TOO_LARGE/
    );
});

test('G3 : la résolution accepte 500 modèles, refuse le 501e et distingue un cycle', () => {
    const resolve = (length) => {
        const chain = Array.from({ length }, (_, index) => ({
            id: 'm' + index,
            kind: 'object',
            fields: [
                {
                    name: 'f',
                    type:
                        index + 1 === length
                            ? { kind: 'primitive', name: 'string' }
                            : { kind: 'model', model_id: 'm' + (index + 1) },
                },
            ],
        }));
        return actionGraphTypeAtPointer(chain, 'm0', '/f'.repeat(length));
    };
    assert.equal(resolve(500).type.name, 'string');
    assert.throws(() => resolve(501), /AR_GRAPH_RESOLUTIONLIMIT/);
    const cycle = ['m0', 'm1'].map((id, index) => ({
        id,
        kind: 'scalar',
        type: { kind: 'model', model_id: 'm' + (1 - index) },
    }));
    assert.throws(
        () => actionGraphTypeAtPointer(cycle, 'm0', '/f'),
        /AR_GRAPH_CYCLE/
    );
});
