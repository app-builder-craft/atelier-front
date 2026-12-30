import { SIGNATURE } from '../core/atelier-signature.mjs';

// Un export natif ne dit ni de quel contrat il s'agit, ni l'environnement de
// chaque serveur. Le refus donne ce qu'il faut fournir, sans toucher l'export.
export const CONTRACT_EXTENSION = `${SIGNATURE.openapiExtension}contract`;
export const ENVIRONMENT_EXTENSION = `${SIGNATURE.openapiExtension}environment`;
const GUIDE = 'Guide: docs/etape-b/openapi-overlay.md';

export const identityHelp = (document, serviceOption = false) =>
    document?.[CONTRACT_EXTENSION] === undefined
        ? `. This export does not identify its contract. Keep it unchanged and pass ${serviceOption ? '--service <identifiant>, or use ' : ''}--openapi-overlay <overlay.json>: one action on $ adds ${CONTRACT_EXTENSION} with contract_id, service_id and source_id (lowercase, with hyphens), lifecycle "reference" and authority "observational"; one action on each server adds ${ENVIRONMENT_EXTENSION}. ${GUIDE}`
        : '';

export const environmentHelp = `this server does not name its environment; an Overlay action on it adds ${ENVIRONMENT_EXTENSION}, for example "production". ${GUIDE}`;
