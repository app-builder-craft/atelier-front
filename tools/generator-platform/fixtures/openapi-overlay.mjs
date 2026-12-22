import { SIGNATURE } from '../core/atelier-signature.mjs';
import { sha256 } from '../core/generation-manifest.mjs';

const prefix = SIGNATURE.openapiExtension;
export const keys = Object.fromEntries(
    [
        'contract',
        'environment',
        'source-sha256',
        'provenance',
        'niveau-verifie',
    ].map((key) => [key, prefix + key])
);
export const encode = (value) => Buffer.from(JSON.stringify(value));
const updateDigest = (update) =>
    sha256(
        JSON.stringify(update, (_, v) =>
            v && typeof v === 'object' && !Array.isArray(v)
                ? Object.fromEntries(
                      Object.entries(v).sort(([a], [b]) =>
                          a < b ? -1 : a > b ? 1 : 0
                      )
                  )
                : v
        )
    );

// Relier de nouveau les pièces après une modification du témoin.
export function refresh(f) {
    const hash = sha256(encode(f.raw));
    f.overlay[keys['source-sha256']] = hash;
    for (const a of f.actions) {
        const p = a[keys.provenance];
        const receipt = JSON.parse(f.documents.get(p.snapshot_uri));
        const bytes = encode({
            ...receipt,
            target: a.target,
            source_sha256: hash,
            update_sha256: updateDigest(a.update),
        });
        p.sha256 = sha256(bytes);
        f.documents.set(p.snapshot_uri, bytes);
    }
}
const field = (description) => ({ type: 'string', description });
const model = (properties) => ({
    type: 'object',
    description: 'Forme fictive.',
    properties,
    additionalProperties: false,
    required: Object.keys(properties),
});
export function sample(which = 'reading', moved = false, count = 1) {
    const parcel = which === 'parcel';
    const inline = which === 'booking';
    const route = parcel ? '/parcels' : inline ? '/bookings' : '/readings';
    const method = parcel ? 'post' : inline ? 'put' : 'get';
    const status = parcel ? '201' : '200';
    const name = parcel ? 'ParcelResult' : inline ? 'Booking' : 'Reading';
    const key = moved ? 'scale' : parcel ? 'trackingCode' : 'unit';
    const ref = { $ref: '#/components/schemas/' + name };
    const schemas = { Auxiliary: model({ label: field('Libellé') }) };
    const added = model({ reference: field('Référence') });
    if (!inline)
        schemas[name] = model({
            [key]: field('Indicateur'),
            ...(parcel
                ? {
                      parcel: {
                          $ref: '#/components/schemas/Auxiliary',
                          description: 'Colis',
                      },
                  }
                : {}),
        });
    const urls = parcel
        ? ['https://west.example', 'https://east.example']
        : Array.from(
              { length: count },
              (_, i) => 'https://main' + i + '.example'
          );
    const environments = parcel
        ? ['west', 'east']
        : urls.map((_, i) => 'main' + i);
    const schema = inline ? { type: 'object' } : ref;
    const operation = {
        operationId: which,
        description: 'Exemple fictif.',
        responses: {
            [status]: {
                description: 'Résultat',
                content: { 'application/json': { schema } },
            },
            [parcel ? 409 : inline ? 400 : 404]: { description: 'Échec' },
        },
    };
    const raw = {
        openapi: '3.1.2',
        info: {
            title: 'Fixture',
            version: '1.0.0',
            description: 'Exemple fictif.',
        },
        servers: urls.map((url) => ({ url })),
        components: { schemas },
        paths: { [route]: { [method]: operation } },
    };
    if (parcel) {
        raw.components.securitySchemes = {
            Shipping: {
                type: 'http',
                scheme: 'bearer',
                description: 'Accès au service de transport.',
            },
        };
        operation.security = [{ Shipping: ['dispatch'] }];
    }
    const meta = {
        authority: 'observational',
        lifecycle: 'reference',
        contract_id: 'fixture',
        source_id: 'source',
        service_id: 'service',
    };
    const actions = [];
    const expected = [];
    const reference = structuredClone(raw);
    const documents = new Map();
    function action(target, update, apply, level = 'read', extra = {}) {
        const path = 'descriptions/proof-' + actions.length + '.json';
        const receipt = {
            level,
            target,
            source_sha256: sha256(encode(raw)),
            update_sha256: updateDigest(update),
            revision: 'b'.repeat(40),
            ...(level === 'declared'
                ? { declaration: 'Catalogue produit' }
                : {
                      fact: 'Contrat fictif',
                      repository: 'fixture',
                      file: 'model.ts',
                      lines: [3, 8],
                  }),
            ...extra,
        };
        const bytes = encode(receipt);
        documents.set(path, bytes);
        actions.push({
            target,
            update,
            [keys.provenance]: { snapshot_uri: path, sha256: sha256(bytes) },
            [keys['niveau-verifie']]: level,
        });
        apply();
        expected.push(structuredClone(reference));
    }
    action(
        '$',
        { [keys.contract]: meta },
        () => {
            reference[keys.contract] = meta;
        },
        'declared'
    );
    urls.forEach((url, i) =>
        action(
            "$['servers'][" + i + ']',
            { [keys.environment]: environments[i] },
            () => {
                reference.servers[i][keys.environment] = environments[i];
            },
            'declared',
            { server_url: url }
        )
    );
    if (inline) {
        action("$['components']['schemas']", { Booking: added }, () => {
            reference.components.schemas.Booking = added;
        });
        action(
            "$['paths']['/bookings']['put']['responses']['200']['content']['application/json']['schema']",
            ref,
            () => {
                reference.paths[route][method].responses[status].content[
                    'application/json'
                ].schema.$ref = ref.$ref;
            }
        );
    } else {
        const constraint = parcel ? { maxLength: 32 } : { minLength: 1 };
        action(
            "$['components']['schemas']['" +
                name +
                "']['properties']['" +
                key +
                "']",
            constraint,
            () => {
                Object.assign(
                    reference.components.schemas[name].properties[key],
                    constraint
                );
            }
        );
    }
    const overlay = {
        overlay: '1.0.0',
        info: { title: 'Fixture', version: '1' },
        [keys['source-sha256']]: sha256(encode(raw)),
        actions,
    };
    return {
        raw,
        overlay,
        documents,
        expected,
        reference,
        operation,
        actions,
        name,
        key,
        method,
        status,
        route,
        schemas,
    };
}
