export const STATUS_RANK = new Map([
    ['reference', 0],
    ['planned', 1],
    ['implemented', 2],
    ['verified-live', 3],
]);

function modernFeature(value) {
    return (
        Object.hasOwn(value, 'format') ||
        Object.hasOwn(value, 'additional_properties') ||
        Object.hasOwn(value, 'runtime_binding') ||
        (value.kind === 'primitive' && value.name === 'null')
    );
}

function* objects(root) {
    const pending = [root];
    while (pending.length) {
        const value = pending.pop();
        if (!value || typeof value !== 'object') continue;
        yield value;
        for (const child of Object.values(value)) pending.push(child);
    }
}

const tagged = (contract) =>
    Array.isArray(contract.operations) &&
    contract.operations.some((op) => op && Object.hasOwn(op, 'tags'));

export function backendContractVersion(contract) {
    if (tagged(contract)) return '1.2.0';
    for (const value of objects(contract))
        if (modernFeature(value)) return '1.1.0';
    return '1.0.0';
}

export function validateVersionFeatures(contract, errors) {
    const modern = ['1.1.0', '1.2.0'].includes(contract.schema_version);
    if (contract.schema_version !== '1.2.0' && tagged(contract))
        errors.push('tags require backend-contract 1.2.0');
    for (const value of objects(contract)) {
        if (!modern && modernFeature(value))
            errors.push('new features require backend-contract 1.1.0');
        if (
            Object.hasOwn(value, 'format') &&
            (value.type?.kind !== 'primitive' || value.type.name !== 'string')
        )
            errors.push('email format requires a string field');
        if (
            value.type?.name === 'null' &&
            value.nullable !== true &&
            Object.hasOwn(value, 'nullable')
        )
            errors.push('null-only field must be nullable');
    }
}
