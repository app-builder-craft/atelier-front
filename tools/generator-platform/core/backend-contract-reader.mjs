import { inputBudget } from './input-budget-options.mjs';
import { checkSize } from './input-limits.mjs';
// Lecture bornée d'un contrat backend (CI #389, X5) : un seul budget pour tout
// lecteur de contrat, en mode graphe 2.1 (action-request), en list-query v2 et
// à la validation de conception. Un contrat adopté n'est pas une observation
// d'exécution : OBSERVATION_LIMITS (4096 nœuds) reste réservé aux preuves,
// potentiellement hostiles. Mesure : un contrat réel adopté comptait 4570
// jetons et 52 Ko, refusé à 4096. Ces valeurs sont celles que le compilateur
// action-request 2.1 appliquait déjà ; ACTION_RESULT_GRAPH_LIMITS en dérive.
import { cachedContract } from './contract-read-cache.mjs';
import { observationInputPrimitives as io } from './runtime-observation-evidence.mjs';

export const CONTRACT_GRAPH_LIMITS = Object.freeze({
    get documentBytes() {
        return inputBudget().bytes;
    },
    get depth() {
        return inputBudget().depth;
    },
    nodes: 32768,
    stringLength: 8192,
    width: 2048,
});

export function parseContractGraph(
    document,
    root = process.cwd(),
    limits = CONTRACT_GRAPH_LIMITS
) {
    checkSize(
        Buffer.byteLength(document),
        'backend contract',
        limits.documentBytes
    );
    return cachedContract(document, root, limits, () =>
        io.parse(Buffer.from(document), limits)
    );
}
