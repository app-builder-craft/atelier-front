// Lot 2, commit 11 : produit fictif à TOUTES les opérations de l'entité
// (commandes, lectures, fichiers ; commits 7 à 9), sous la couverture de
// session de ses opérations protégées. Crochet `edit` d'une conception
// extérieure (`writeExternalSessionDesign`). Aucune donnée réelle.
import {
    addEntityCommands,
    entityProtectedOperations,
} from './session-command-fixture.mjs';
import { addEntityReads } from './session-entity-read-fixture.mjs';
import { addEntityFiles } from './session-file-fixture.mjs';

export const contractPath = (domain) =>
    `descriptions/session-${domain}/backend.json`;

export function addAllOperations({ contract, design }, domain) {
    addEntityFiles(
        addEntityReads(addEntityCommands(contract, domain), domain),
        domain
    );
    design.experiences[0].session.protected_operations.push(
        ...entityProtectedOperations(contract, domain)
    );
}

// Couverture de session d'opérations protégées du contrat, par identifiant.
export const sessionCoverage = (contract, ids) =>
    contract.operations
        .filter((operation) => ids.includes(operation.id))
        .map((operation) => ({
            contract_id: contract.contract.id,
            service_id: operation.service_id,
            operation_id: operation.id,
            method: operation.method,
            path: operation.path,
            security_scheme_id: operation.access.security_scheme_ids[0],
        }));

// Opération d'essai : copie d'une opération du contrat, sous un autre
// identifiant et un autre chemin ; `change` la modifie.
export function probeOperation(contract, from, id, change = () => undefined) {
    const operation = structuredClone(
        contract.operations.find((entry) => entry.id === from)
    );
    operation.id = id;
    operation.path = `/probes/${id}`;
    operation.request.parameters = operation.request.parameters.filter(
        (parameter) => parameter.in !== 'path'
    );
    change(operation);
    contract.operations.push(operation);
    return operation;
}
