// Une ligne reste identifiée par sa méthode et son chemin bruts. L'identifiant
// canonique peut être réécrit au cours de la projection OpenAPI.
import {
    compileOpenApiBackendContract,
    selectedOpenApiPrimitives,
} from '../generator-platform/adapters/openapi-adapter.mjs';
import { normalizeNullSchema } from '../generator-platform/adapters/openapi-null.mjs';
import { SIGNATURE } from '../generator-platform/core/atelier-signature.mjs';
import { operationKeys, reconcileOperations } from './project-variants.mjs';

export function measureOperations({
    raw,
    projection,
    variant,
    canonical,
    report,
    explain,
}) {
    const before = operationKeys(raw);
    const removed = new Set(projection.removed);
    const projected = operationKeys(variant);
    reconcileOperations(before, projected, removed);
    const reasons = new Map();
    for (const rule of projection.rules) {
        if (!rule.diagnostic.startsWith('opération retirée : ')) continue;
        for (const id of rule.origins) {
            if (!removed.has(id) || reasons.has(id))
                throw new Error('PUBLIC_REMOVAL_ORIGIN');
            reasons.set(id, rule.diagnostic);
        }
    }
    if (
        removed.size !== projection.removed.length ||
        reasons.size !== removed.size
    )
        throw new Error('PUBLIC_REMOVAL_PROOF');
    const operations = new Map();
    const pending = new Set(projected);
    for (const op of canonical.operations) {
        const id = op.method + ' ' + op.path;
        if (!pending.delete(id) || !op.id || operations.has(op.id))
            throw new Error('PUBLIC_CANONICAL_OPERATION');
        const projectedId =
            variant.paths[op.path][op.method.toLowerCase()].operationId;
        if (selectedOpenApiPrimitives.canonicalId(projectedId, id) !== op.id)
            throw new Error('PUBLIC_CANONICAL_ID');
        operations.set(op.id, id);
    }
    if (pending.size) throw new Error('PUBLIC_CANONICAL_MISSING');
    const rows = [];
    for (const entry of report.operations) {
        if (entry.contract_id !== canonical.contract.id) continue;
        const id = operations.get(entry.operation_id);
        if (!operations.delete(entry.operation_id))
            throw new Error('PUBLIC_CLIENT_OPERATION');
        if (entry.status === 'rendered' && !Object.hasOwn(entry, 'reason'))
            rows.push({ id, status: entry.status });
        else if (
            entry.status === 'refused' &&
            typeof entry.reason === 'string'
        ) {
            const { stage, cause } = explain(entry.reason);
            rows.push({ id, status: entry.status, stage, cause });
        } else throw new Error('PUBLIC_CLIENT_STATUS');
    }
    if (operations.size) throw new Error('PUBLIC_CLIENT_MISSING');
    return {
        raw: Array.from(before, (id) => ({ id })),
        removed: Array.from(reasons, ([id, rule]) => ({ id, rule })),
        rows,
    };
}

export function measurementOptions(args) {
    const values = {};
    for (let i = 0; i < args.length; i += 2) {
        const name = args[i];
        const value = args[i + 1];
        if (
            !['--lock', '--cache', '--profile', '--report'].includes(name) ||
            !value ||
            value.startsWith('-') ||
            Object.hasOwn(values, name.slice(2))
        )
            throw new Error('PUBLIC_ARGUMENT');
        values[name.slice(2)] = value;
    }
    if (
        Object.keys(values).length !== 4 ||
        !['angular-pwa', 'react-spa'].includes(values.profile)
    )
        throw new Error('PUBLIC_ARGUMENT');
    return values;
}

export function rawDiagnostic(id, document) {
    const expected =
        id === 'github-3.1'
            ? 'OpenAPI #/webhooks: webhooks are not represented by this contract'
            : 'OpenAPI #/' +
              SIGNATURE.openapiExtension +
              'contract: keys must be exactly ';
    try {
        compileOpenApiBackendContract({ document });
    } catch (error) {
        if (
            Object.getPrototypeOf(error) !== Error.prototype ||
            !error.message.startsWith(expected)
        )
            throw error;
        return error.message;
    }
    throw new Error('PUBLIC_RAW_DIAGNOSTIC');
}

export function measureNulls(document) {
    const stack = [document];
    const counts = { pairs: 0, unions: 0, pure: 0 };
    while (stack.length) {
        const node = stack.pop();
        if (!node || typeof node !== 'object') continue;
        for (const value of Object.values(node))
            if (value && typeof value === 'object') stack.push(value);
        // Isoler le type des autres difficultés de représentation du schéma.
        if (node.type === 'null') {
            const normalized = normalizeNullSchema(
                { type: node.type },
                '#/type'
            );
            if (normalized.type !== 'null' || normalized.nullable !== true)
                throw new Error('PUBLIC_NULL_PURE');
            counts.pure++;
        }
        if (!Array.isArray(node.type) || !node.type.includes('null')) continue;
        if (
            node.type.length === 2 &&
            node.type.filter((type) => type !== 'null').length === 1
        ) {
            const expected = node.type.find((type) => type !== 'null');
            const normalized = selectedOpenApiPrimitives.schemaBaseType(
                { type: node.type },
                '#/type'
            );
            if (normalized.type !== expected || normalized.nullable !== true)
                throw new Error('PUBLIC_NULL_PAIR');
            counts.pairs++;
            continue;
        }
        // Éprouver la seule union avec le projecteur natif, indépendamment
        // des autres limites de représentation de son schéma englobant.
        const sample = {
            components: {
                schemas: { Probe: { type: node.type, description: 'Union' } },
            },
        };
        try {
            selectedOpenApiPrimitives.projectModels(
                sample,
                'probe',
                'reference'
            );
        } catch (error) {
            if (
                error.message !==
                'OpenAPI #/components/schemas/Probe: type union must contain exactly one non-null type'
            )
                throw error;
            counts.unions++;
            continue;
        }
        throw new Error('PUBLIC_NULL_UNION');
    }
    return counts;
}
