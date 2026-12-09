// Contrat d'état (contrôleur) d'une lecture list-query v2, dans le modèle
// compilé. Lot 2, commit 9 : sorti du compilateur (plafond de 800 lignes),
// sans changement pour une lecture de forme ancienne ; une lecture de
// FICHIER a le sien (une commande `save`, ni `empty` ni `reloading`).
import { isFileResult } from './list-query-file.mjs';

const LIST_CONTROLLER = Object.freeze({
    initial_state: 'idle',
    states: Object.freeze([
        'idle',
        'loading',
        'success',
        'empty',
        'error',
        'reloading',
    ]),
    commands: Object.freeze(['load', 'reload']),
    state_rules: Object.freeze({
        load: 'loading',
        reload: 'reloading',
        non_empty_result: 'success',
        empty_result: 'empty',
        failure: 'error',
    }),
});
const FILE_CONTROLLER = Object.freeze({
    initial_state: 'idle',
    states: Object.freeze(['idle', 'loading', 'success', 'error']),
    commands: Object.freeze(['save']),
    state_rules: Object.freeze({
        save: 'loading',
        saved: 'success',
        failure: 'error',
    }),
});

// États de la façade d'une lecture de fichier : SOURCE UNIQUE de son type.
export const EXTERNAL_FILE_STATES = FILE_CONTROLLER.states;

const expected = (query) =>
    isFileResult(query?.transport?.result) ? FILE_CONTROLLER : LIST_CONTROLLER;

export function queryController(result, execution) {
    const controller = isFileResult(result) ? FILE_CONTROLLER : LIST_CONTROLLER;
    return {
        initial_state: controller.initial_state,
        states: [...controller.states],
        commands: [...controller.commands],
        state_rules: { ...controller.state_rules },
        execution: structuredClone(execution),
    };
}

const sameKeys = (value, keys) =>
    Boolean(value) &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    JSON.stringify(Object.keys(value).sort()) ===
        JSON.stringify([...keys].sort());

export function controllerErrors(query, path) {
    const errors = [];
    const controller = expected(query);
    if (
        JSON.stringify(query.controller?.states) !==
        JSON.stringify(controller.states)
    ) {
        errors.push(`${path}.controller.states: incomplete state contract`);
    }
    if (query.controller?.initial_state !== 'idle') {
        errors.push(`${path}.controller.initial_state: expected idle`);
    }
    if (
        !sameKeys(query.controller, [
            'initial_state',
            'states',
            'commands',
            'state_rules',
            'execution',
        ]) ||
        JSON.stringify(query.controller?.commands) !==
            JSON.stringify(controller.commands) ||
        JSON.stringify(query.controller?.state_rules) !==
            JSON.stringify(controller.state_rules)
    ) {
        errors.push(`${path}.controller: incomplete transition contract`);
    }
    return errors;
}
