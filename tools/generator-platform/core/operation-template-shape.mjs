import { contractFileErrors } from './backend-contract-files.mjs';

// Décision T-C2, c′ (ADR 0108) : deux opérations du même service et de la
// même méthode dont les gabarits ont la même FORME (chaque `{nom}` lu `{}`)
// désignent les mêmes chemins ; OpenAPI 3.1.0 (« Path Templating
// Matching ») les tient pour « identical and invalid ». Le doublon exact
// garde son propre refus.
export function sameShapeErrors(operations) {
    if (!Array.isArray(operations)) return [];
    const shapes = new Map();
    const errors = [];
    for (const [index, operation] of operations.entries()) {
        if (typeof operation?.path !== 'string') continue;
        const key = JSON.stringify([
            operation.service_id,
            operation.method,
            operation.path.replace(/\{[A-Za-z_][A-Za-z0-9_]*\}/g, '{}'),
        ]);
        const first = shapes.get(key);
        if (!first) shapes.set(key, { index, path: operation.path });
        else if (first.path !== operation.path)
            errors.push(
                `$.operations[${index}]: template shape ${key} repeats $.operations[${first.index}]`
            );
    }
    return errors;
}

// Règles d'opérations au-delà du validateur principal (plafond de 800 lignes
// de `backend-contract.mjs`) : forme des gabarits (T-C2, c′) et formes de
// fichiers (lot 2, commit 9).
export const contractOperationErrors = (contract) => [
    ...sameShapeErrors(contract.operations),
    ...contractFileErrors(contract),
];
