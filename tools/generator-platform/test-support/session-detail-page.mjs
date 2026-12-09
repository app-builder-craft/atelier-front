// Lot 2, commit 10 (conception v1 § 4.5 ; remise de l'étape C, L-10-1 à
// L-10-5) : page PARAMÉTRÉE de la fixture de session (deux produits fictifs
// aux structures différentes). Elle affiche la fiche d'une entité, lue par
// la lecture `inspect` (commit 8) liée au paramètre de route de la page.
// Crochet `edit` d'une conception extérieure (1.3.0) : ajoute les lectures
// de l'entité au contrat, la page, sa navigation depuis la page à lecture et
// la couverture de session de la lecture protégée. Aucune donnée réelle.
import { createHash } from 'node:crypto';

import { addEntityReads } from './session-entity-read-fixture.mjs';

// Forme de chaque domaine : chemin, paramètre de page et paramètre de
// l'opération diffèrent.
export const DETAIL_PAGES = Object.freeze({
    observatory: Object.freeze({
        path: '/instruments/:instrumentId',
        parameter: Object.freeze({ name: 'instrumentId', type: 'uuid' }),
        operationParameter: 'instrument_id',
        model: 'instrument-sheet',
    }),
    'equipment-hire': Object.freeze({
        path: '/rentals/:rentalRef',
        parameter: Object.freeze({ name: 'rentalRef', type: 'integer' }),
        operationParameter: 'rental_ref',
        model: 'rental-sheet',
    }),
});

export const detailPageId = (domain) =>
    `page_${createHash('sha256').update(`${domain}:detail`).digest('hex').slice(0, 16)}`;

export function addDetailPage({ contract, design }, domain) {
    addEntityReads(contract, domain);
    const form = DETAIL_PAGES[domain];
    const experience = design.experiences[0];
    const list = design.pages.find((page) => page.loads.length > 0);
    const contractId = contract.contract.id;
    const operation = contract.operations.find(
        (entry) => entry.id === `${domain}-inspect`
    );
    const reference = { contract_id: contractId, operation_id: operation.id };
    const id = detailPageId(domain);
    const state = (stateId, kind) => ({
        id: stateId,
        kind,
        description: 'Declared fixture state.',
        announcement: 'Fixture state.',
    });
    design.pages.push({
        id,
        title: `${domain} detail`,
        purpose: 'Declared fixture page.',
        path: form.path,
        parameters: [structuredClone(form.parameter)],
        experience_ids: [experience.id],
        access: { mode: 'authenticated', permissions: [] },
        initial_state_id: 'loading',
        states: [
            state('loading', 'loading'),
            state('ready', 'ready'),
            state('empty', 'empty'),
            state('failed', 'error'),
        ],
        controls: [],
        actions: [],
        loads: [
            {
                id: 'record',
                operation_ref: structuredClone(reference),
                parameter_bindings: [
                    {
                        parameter_name: form.operationParameter,
                        parameter_in: 'path',
                        source_kind: 'route',
                        source_ref: form.parameter.name,
                    },
                ],
                loading_state_id: 'loading',
                success_state_id: 'ready',
                empty_state_id: 'empty',
                error_state_id: 'failed',
            },
        ],
        data_bindings: [
            {
                id: 'record-fields',
                operation_ref: structuredClone(reference),
                response_status: 200,
                model_id: `${domain}-${form.model}`,
                field_names: [],
                visible_in_state_ids: ['ready'],
                absent_text: 'Non renseigné',
            },
        ],
        regions: [
            {
                id: 'main',
                role: 'main',
                accessible_name: 'Detail',
                elements: [
                    {
                        id: 'detail-heading',
                        kind: 'heading',
                        accessible_name: 'Detail heading',
                        content: `${domain} detail`,
                        control_ids: [],
                        action_ids: [],
                        data_binding_ids: [],
                    },
                    {
                        id: 'detail-fields',
                        kind: 'text',
                        accessible_name: 'Detail fields',
                        content: 'Declared fields',
                        control_ids: [],
                        action_ids: [],
                        data_binding_ids: ['record-fields'],
                    },
                ],
            },
        ],
        evidence: structuredClone(list.evidence),
    });
    experience.page_ids.push(id);
    list.actions.push({
        id: 'open-detail',
        kind: 'navigate',
        label: 'detail',
        description: 'Fixture navigation.',
        available_in_state_ids: [list.initial_state_id],
        input_bindings: [],
        authorization: { mode: 'none' },
        destination_page_id: id,
    });
    list.regions[0].elements.push({
        id: 'detail-link',
        kind: 'action-group',
        accessible_name: 'Detail link',
        content: 'Open detail',
        control_ids: [],
        action_ids: ['open-detail'],
        data_binding_ids: [],
    });
    experience.session.protected_operations.push({
        contract_id: contractId,
        service_id: operation.service_id,
        operation_id: operation.id,
        method: operation.method,
        path: operation.path,
        security_scheme_id: operation.access.security_scheme_ids[0],
    });
}
