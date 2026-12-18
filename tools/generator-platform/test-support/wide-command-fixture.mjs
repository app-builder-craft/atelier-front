import { renderActionRequestV2Validation } from '../renderers/action-request-v2-renderer-shared.mjs';

// Même contrat synthétique pour les deux bancs. Le validateur provient du rendu produit.
export function wideCommandFixture() {
    const fields = Array.from({ length: 40 }, (_, index) => ({
        name: index === 39 ? 'z'.repeat(257) : 'field' + index,
        validations: [],
    }));
    const action = { id: 'wide', port: { input: { fields } } };
    return (
        renderActionRequestV2Validation(
            action,
            `class InvalidPayloadError extends Error {
        constructor(path:string,expected:string){super(path+' '+expected);}
    }`,
            { enforceBackendConstraints: true }
        ).replace(
            "import type { WideInput } from './models';",
            'type WideInput=Readonly<Record<string,string>>;'
        ) +
        '\nexport const input = ' +
        JSON.stringify(
            Object.fromEntries(fields.map(({ name }) => [name, name]))
        ) +
        ' as const;\n'
    );
}
