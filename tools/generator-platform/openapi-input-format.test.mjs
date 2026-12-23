// `format: email` d'un champ ENVOYÉ est gardé à l'import (première application
// réelle, F4), par les deux lectures : le champ de saisie et sa vérification en
// dépendent. Une réponse garde sa règle d'avant : un service qui rend une
// adresse imparfaite ne ferme pas la page. Un contrat déjà écrit reste valide.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { compileOpenApiBackendContract } from './adapters/openapi-adapter.mjs';
import { compileTolerantOpenApi } from './adapters/openapi-tolerant-adapter.mjs';
import { validateBackendContract } from './core/backend-contract.mjs';
import {
    imperfectDocument,
    json,
    operation,
} from './fixtures/openapi-imperfect-document.mjs';
import { validDocument } from './fixtures/openapi-test-document.mjs';

const schema = JSON.parse(
    await readFile(
        new URL('./schemas/backend-contract.schema.json', import.meta.url)
    )
);
const options = (document) => ({
    document,
    snapshotUri: 'descriptions/openapi.json',
    snapshotSha256: 'a'.repeat(64),
    backendContractSchema: schema,
});
const email = { type: 'string', format: 'email', description: 'Adresse.' };
const ref = (name) => ({ $ref: '#/components/schemas/' + name });
const object = (properties) => ({
    type: 'object',
    description: 'Objet.',
    properties,
});
const formats = ({ models }) =>
    Object.fromEntries(
        models.flatMap(({ id, fields = [] }) =>
            fields
                .filter((field) => Object.hasOwn(field, 'format'))
                .map((field) => [id + '.' + field.name, field.format])
        )
    );

// Demande : adresse en propre, facultative, imbriquée, en liste ; réponse :
// la même adresse, et un modèle que les deux emploient.
function withAddresses(document) {
    document.components.schemas = {
        Demande: object({
            adresse: email,
            secours: {
                ...email,
                type: document.openapi.startsWith('3.0')
                    ? 'string'
                    : ['string', 'null'],
            },
            copies: {
                type: 'array',
                description: 'Copies.',
                items: { type: 'string', format: 'email' },
            },
            proche: { ...ref('Proche'), description: 'Proche.' },
            site: { type: 'string', format: 'uri', description: 'Site.' },
        }),
        Proche: object({ courriel: email }),
        Reponse: object({
            adresse: email,
            proche: { ...ref('Proche'), description: 'Proche.' },
        }),
    };
    document.paths = {
        '/demandes': {
            post: {
                ...operation('demander', ref('Reponse'), {
                    requestBody: {
                        required: true,
                        content: json(ref('Demande')),
                    },
                }),
                description: 'Demander.',
                security: [],
            },
        },
    };
    for (const response of Object.values(
        document.paths['/demandes'].post.responses
    ))
        response.description ??= 'Réponse.';
    return document;
}
const KEPT = {
    'demande.adresse': 'email',
    'demande.secours': 'email',
    'proche.courriel': 'email',
};

test('lecture stricte : le format des champs envoyés est gardé, celui des réponses reste un texte', () => {
    const document = withAddresses(validDocument());
    const contract = compileOpenApiBackendContract(options(document));
    assert.deepEqual(formats(contract), KEPT);
    assert.equal(contract.schema_version, '1.1.0');
    // Sans adresse envoyée, le contrat ne change pas d'un octet.
    const plain = validDocument();
    const before = compileOpenApiBackendContract(options(plain));
    assert.deepEqual(formats(before), {});
    plain.components.schemas.Report.properties.auteur = email;
    assert.deepEqual(
        formats(compileOpenApiBackendContract(options(plain))),
        {}
    );
});

test('lecture tolérante : le format gardé n’est plus annoncé perdu, les autres le restent', () => {
    const { contract, reading } = compileTolerantOpenApi(
        options(withAddresses(imperfectDocument()))
    );
    assert.deepEqual(formats(contract), KEPT);
    const at = (path) => '#/components/schemas/' + path;
    assert.deepEqual(reading.ignored_keywords.format, [
        at('Demande/properties/copies/items'),
        at('Demande/properties/site'),
        at('Reponse/properties/adresse'),
    ]);
});

test('un contrat écrit avant cette lecture reste valide, sans le format', () => {
    const contract = compileOpenApiBackendContract(
        options(withAddresses(validDocument()))
    );
    for (const { fields = [] } of contract.models)
        for (const field of fields) delete field.format;
    contract.schema_version = '1.0.0';
    assert.deepEqual(validateBackendContract(contract, schema), []);
});
