// Lot 2, commit 11 : produit fictif à TOUTES les opérations de l'entité
// (commandes, lectures, fichiers ; commits 7 à 9), sous la couverture de
// session de ses opérations protégées. Crochet `edit` d'une conception
// extérieure (`writeExternalSessionDesign`). Aucune donnée réelle.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
    addEntityCommands,
    entityProtectedOperations,
} from './session-command-fixture.mjs';
import { addEntityReads } from './session-entity-read-fixture.mjs';
import { addEntityFiles } from './session-file-fixture.mjs';

export const contractPath = (domain) =>
    `descriptions/session-${domain}/backend.json`;

export async function editSessionClientInputs({ root, input }, domain, change) {
    const contractFile = join(root, contractPath(domain));
    const protocolFile = join(
        root,
        input.design.experiences[0].session.protocol_ref.snapshot_uri
    );
    const contract = JSON.parse(await readFile(contractFile, 'utf8'));
    const protocol = JSON.parse(await readFile(protocolFile, 'utf8'));
    change({ contract, protocol });
    const json = (value) => JSON.stringify(value, null, 2) + '\n';
    await writeFile(contractFile, json(contract));
    await writeFile(protocolFile, json(protocol));
}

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

// Déclarer dans la fixture les seules opérations protégées du groupe publié.
export function declareEntityGroup({ contract, design }, domain, roles) {
    const ids = new Set(roles.map((role) => domain + '-' + role));
    const protectedIds = contract.operations
        .filter((op) => ids.has(op.id) && op.access.mode !== 'public')
        .map((op) => op.id);
    design.experiences[0].session.protected_operations.push(
        ...sessionCoverage(contract, protectedIds)
    );
}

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
