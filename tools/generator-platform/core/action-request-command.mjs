// Lot 2, étape C, commit 7 (conception v1 § 4.4 point 2 ; v3 V3.9, ligne 7 ;
// remise de l'étape C, L-7-1 à L-7-6) : commandes sur une entité existante.
// La définition 2.1.0 est ÉTENDUE en place : un champ d'entrée cible le corps
// (`body_field`), un paramètre de chemin (`path_parameter`) ou de requête
// (`query_parameter`) ; le corps admet tous les primitifs du contrat sauf
// `binary`, avec énumérations, nuls, facultatifs, tableaux et objets
// imbriqués ; une réponse de succès sans corps (204) est admise, et le
// `result_model` est alors absent. Le modèle d'exécution 1.1.0 ne gagne une
// clé que si elle sert (`transport.parameters`, `request_graph`, sortie
// `none`) : une définition de forme ancienne compile au même modèle, à
// l'octet. Refus NOMMÉS : `AR_GRAPH_PARAMETER`, `AR_GRAPH_RESULT`,
// `AR_GRAPH_BODY`.
import { isDeepStrictEqual } from 'node:util';

import {
    MULTIPART,
    multipartBodyError,
    multipartFields,
} from './action-request-files.mjs';

import {
    PARAMETER_PRIMITIVES,
    projectActionGraphField,
    projectActionResultGraph,
    REQUEST_PRIMITIVES,
    validateActionErrorPresentations,
} from './action-request-result-graph.mjs';
import { isJsonMediaType } from './backend-contract-files.mjs';
import { hasTwoOutcomes } from './response-outcomes.mjs';

// Codes que la validation de la définition rend tels quels (refus nommés).
export const NAMED_COMMAND_REFUSALS = Object.freeze(
    new Set(['AR_GRAPH_PARAMETER', 'AR_GRAPH_RESULT', 'AR_GRAPH_BODY'])
);
const TARGETS = ['body_field', 'path_parameter', 'query_parameter'];

function fail(code) {
    const error = new Error(code);
    error.name = 'ActionResultGraphError';
    error.stack = code;
    throw error;
}

// Cible d'un champ d'entrée de la définition : exactement une des trois.
export function inputTarget(field) {
    const targets = TARGETS.filter((key) => Object.hasOwn(field ?? {}, key));
    if (targets.length !== 1) fail('AR_GRAPH_INPUTTARGET');
    return { kind: targets[0], name: field[targets[0]] };
}

// Paramètres de l'opération, liés par les champs d'entrée (L-7-2) : chaque
// paramètre de chemin, et chaque paramètre de requête requis, l'est par
// exactement un champ ; un champ qui vise un paramètre inconnu, un paramètre
// d'en-tête requis, ou un paramètre de type non simple : refus nommé.
function resolveParameters(operation, action) {
    const fields = action.input.fields.map((field) => ({
        field,
        target: inputTarget(field),
    }));
    const parameters = [];
    for (const parameter of operation.request.parameters) {
        if (parameter.in === 'header') {
            if (parameter.required) fail('AR_GRAPH_PARAMETER');
            continue;
        }
        const kind =
            parameter.in === 'path' ? 'path_parameter' : 'query_parameter';
        const bound = fields.filter(
            ({ target }) =>
                target.kind === kind && target.name === parameter.name
        );
        if (bound.length > 1) fail('AR_GRAPH_PARAMETER');
        if (bound.length === 0) {
            if (parameter.required) fail('AR_GRAPH_PARAMETER');
            continue;
        }
        const rules = bound[0].field.validations;
        if (
            parameter.type?.kind !== 'primitive' ||
            !PARAMETER_PRIMITIVES.has(parameter.type.name) ||
            parameter.constraints?.pattern !== undefined ||
            rules.some((rule) => rule.kind === 'required') !==
                parameter.required ||
            rules.some((rule) => rule.kind !== 'required')
        )
            fail('AR_GRAPH_PARAMETER');
        const projected = projectActionGraphField({
            name: parameter.name,
            type: parameter.type,
            required: parameter.required,
            nullable: false,
            ...(parameter.constraints
                ? { constraints: parameter.constraints }
                : {}),
        });
        parameters.push({
            name: parameter.name,
            in: parameter.in,
            source_field: bound[0].field.name,
            required: parameter.required,
            type: projected.type,
            ...(projected.constraints
                ? { constraints: projected.constraints }
                : {}),
        });
    }
    for (const { target } of fields) {
        if (target.kind === 'body_field') continue;
        const place = target.kind === 'path_parameter' ? 'path' : 'query';
        if (
            !parameters.some(
                (parameter) =>
                    parameter.in === place && parameter.name === target.name
            )
        )
            fail('AR_GRAPH_PARAMETER');
    }
    return parameters;
}

// Champs du corps (L-7-3) : un primitif d'ENTRÉE à toute profondeur de
// tableau (jamais `binary` : commit 9), puis la forme, les contraintes et les
// valeurs admises d'un champ du graphe. Seul le service vérifie le motif.
// Les modèles imbriqués sont
// jugés par la projection du graphe du corps, aux mêmes primitifs.
function assertRequestShape(inputModel) {
    const visitType = (type) => {
        if (type?.kind === 'primitive') {
            if (!REQUEST_PRIMITIVES.has(type.name)) fail('AR_GRAPH_BODY');
        } else if (type?.kind === 'array') visitType(type.items);
    };
    for (const field of inputModel.fields) {
        visitType(field.type);
        projectActionGraphField(field, true);
    }
}

// Forme du corps (L-7-3) : une forme que le rendu ne sait pas tenir (type,
// contrainte, valeurs admises, modèle) est le refus NOMMÉ `AR_GRAPH_BODY` ;
// les budgets du graphe gardent leur code (`AR_GRAPH_LIMIT`, `_CYCLE`, …).
function requestBodyShape(contract, inputModel) {
    try {
        assertRequestShape(inputModel);
        return requestBodyGraph(contract, inputModel);
    } catch (error) {
        if (
            [
                'AR_GRAPH_CONSTRAINTKIND',
                'AR_GRAPH_CONSTRAINTTYPE',
                'AR_GRAPH_FORMATKIND',
                'AR_GRAPH_PRIMITIVETYPE',
                'AR_GRAPH_TYPEKIND',
                'AR_GRAPH_MODELKIND',
            ].includes(error.message)
        )
            fail('AR_GRAPH_BODY');
        throw error;
    }
}

// Lot 2, commit 9 (L-9-2) : corps multipart, plat, sans graphe ; chaque
// champ garde la forme d'un champ du graphe (contraintes, valeurs admises).
function multipartBodyShape(inputModel) {
    if (multipartBodyError(multipartFields(inputModel.fields)))
        fail('AR_GRAPH_BODY');
    try {
        for (const field of inputModel.fields)
            projectActionGraphField(field, true);
    } catch (error) {
        if (
            [
                'AR_GRAPH_CONSTRAINTKIND',
                'AR_GRAPH_CONSTRAINTTYPE',
                'AR_GRAPH_FORMATKIND',
                'AR_GRAPH_PRIMITIVETYPE',
                'AR_GRAPH_TYPEKIND',
                'AR_GRAPH_MODELKIND',
            ].includes(error.message)
        )
            fail('AR_GRAPH_BODY');
        throw error;
    }
    return [];
}

const referencedModelIds = (type, ids = []) => {
    if (type?.kind === 'model') ids.push(type.model_id);
    if (type?.kind === 'array') referencedModelIds(type.items, ids);
    return ids;
};

// Graphe des modèles du corps (objets imbriqués, tableaux de modèles), borné
// comme celui du résultat, aux primitifs d'une entrée.
function requestBodyGraph(contract, inputModel) {
    const roots = [
        ...new Set(
            inputModel.fields.flatMap((field) => referencedModelIds(field.type))
        ),
    ];
    return roots.length
        ? projectActionResultGraph(contract.models, roots, REQUEST_PRIMITIVES)
        : [];
}

// Aides du compilateur (même forme de clés que `primitiveField`, pour que le
// modèle d'une définition de forme ancienne reste égal à l'octet).
export function typedWireField(field) {
    return {
        name: field.name,
        type: structuredClone(field.type),
        required: field.required,
        nullable: field.nullable,
        ...(field.allowed_values
            ? { allowed_values: structuredClone(field.allowed_values) }
            : {}),
        ...(field.constraints
            ? { constraints: structuredClone(field.constraints) }
            : {}),
    };
}

export const commandParameters = (operation, action) =>
    resolveParameters(operation, action);

export function parameterField(parameters, fieldName) {
    const parameter = parameters.find(
        (candidate) => candidate.source_field === fieldName
    );
    return parameter
        ? {
              type: structuredClone(parameter.type),
              required: parameter.required,
              nullable: false,
              ...(parameter.constraints
                  ? { constraints: structuredClone(parameter.constraints) }
                  : {}),
          }
        : undefined;
}

// Graphe du corps au modèle d'exécution : présent seulement s'il sert.
export function commandRequestGraph(contract, requestWireModel) {
    const graph = requestBodyGraph(contract, requestWireModel);
    return graph.length ? { request_graph: graph } : {};
}

export function resolveActionRequestGraphMutation(contract, operation, action) {
    const body = operation.request.body;
    if (
        !['POST', 'PUT', 'PATCH', 'DELETE'].includes(operation.method) ||
        !['planned', 'implemented', 'verified-live'].includes(operation.status)
    )
        fail('AR_GRAPH_METHODORSTATUS');
    const parameters = resolveParameters(operation, action);
    if (Boolean(body) !== (action.request_body !== 'none'))
        fail('AR_GRAPH_BINDING');
    // Lot 2, commit 9 (L-9-2) : `request_body: 'multipart'` lie un corps
    // `multipart/form-data` déclaré seul ; un multipart lié en JSON, ou
    // l'inverse, est le refus NOMMÉ du corps.
    const multipart = action.request_body === 'multipart';
    if (
        body &&
        !isDeepStrictEqual(body.media_types, [
            multipart ? MULTIPART : 'application/json',
        ])
    )
        fail(
            multipart || body.media_types.includes(MULTIPART)
                ? 'AR_GRAPH_BODY'
                : 'AR_GRAPH_REQUESTMEDIA'
        );
    const inputModel = body
        ? contract.models.find((model) => model.id === body.model_id)
        : { id: null, kind: 'object', fields: [] };
    // Le corps est un objet fermé (un tableau ou des clés libres : refus
    // nommé du corps) ; le budget de ses champs est celui de 2.1.0.
    if (inputModel?.kind !== 'object' || inputModel.additional_properties)
        fail('AR_GRAPH_BODY');
    if (
        body &&
        body.required !== true &&
        (body.required !== false ||
            multipart ||
            inputModel.fields.some((field) => field.required !== false))
    )
        fail('AR_GRAPH_BODY');
    const requestGraph = multipart
        ? multipartBodyShape(inputModel)
        : requestBodyShape(contract, inputModel);
    if (
        action.input.fields.some((field) =>
            field.validations.some(
                (rule) =>
                    rule.kind !== 'required' &&
                    !(rule.kind === 'format' && rule.format === 'email')
            )
        )
    )
        fail('AR_GRAPH_INPUTRULE');
    for (const field of action.input.fields) {
        const target = inputTarget(field);
        if (target.kind !== 'body_field') continue;
        const wire = inputModel.fields.find(
            (entry) => entry.name === target.name
        );
        if (
            wire?.format === 'email' &&
            !field.validations.some(
                (rule) => rule.kind === 'format' && rule.format === 'email'
            )
        )
            fail('AR_GRAPH_BINDING');
    }
    const execution = action.execution;
    if (
        execution.concurrency !== 'reject-while-pending' ||
        execution.retry.mode !== 'none' ||
        execution.idempotency.mode !== 'none' ||
        execution.post_success.mode !== 'none' ||
        !['none', 'caller-declared'].includes(execution.invalidation.mode)
    )
        fail('AR_GRAPH_EXECUTIONPOLICY');
    const access = operation.access;
    if (
        !['public', 'authenticated'].includes(access.mode) ||
        access.permissions.length ||
        (access.mode === 'authenticated' &&
            (access.security_scheme_ids.length !== 1 ||
                contract.security_schemes.find(
                    (scheme) => scheme.id === access.security_scheme_ids[0]
                )?.kind !== 'bearer'))
    )
        fail('AR_GRAPH_ACCESS');
    const response = operation.responses.find(
        (candidate) =>
            candidate.status === action.success_response_status &&
            candidate.outcome === 'success'
    );
    if (!response) fail('AR_GRAPH_BINDING');
    // L-7-4 : un succès sans corps n'a pas de modèle de résultat, et un
    // succès avec corps en exige un.
    if (Boolean(response.body) !== Boolean(action.result_model))
        fail('AR_GRAPH_RESULT');
    let resultModel = null;
    if (response.body) {
        if (response.body.media_type !== 'application/json')
            fail('AR_GRAPH_BINDING');
        resultModel = contract.models.find(
            (model) => model.id === response.body.model_id
        );
        if (resultModel?.kind !== 'object' || resultModel.additional_properties)
            fail('AR_GRAPH_RESULTMODEL');
        if (hasTwoOutcomes(resultModel)) fail('AR_GRAPH_OUTCOMES');
    }
    const roots = resultModel ? [resultModel.id] : [];
    for (const error of operation.responses.filter(
        (candidate) => candidate.outcome === 'error'
    )) {
        if (error.body) {
            if (!isJsonMediaType(error.body.media_type))
                fail('AR_GRAPH_ERRORMEDIA');
            roots.push(error.body.model_id);
        }
    }
    const graph = projectActionResultGraph(contract.models, roots);
    validateActionErrorPresentations(
        operation.responses,
        graph,
        action.error_presentations
    );
    return {
        body,
        inputModel,
        response,
        resultModel,
        graph,
        parameters,
        requestGraph,
    };
}
