export const annotations = new Set([
    'description',
    'title',
    'default',
    'example',
    'examples',
    'deprecated',
    'readOnly',
    'writeOnly',
]);

function onlyNull(schema) {
    if (!schema || typeof schema !== 'object') return false;
    const keys = Object.keys(schema).filter((key) => !annotations.has(key));
    if (!keys.length || !keys.every((key) => key === 'type' || key === 'enum'))
        return false;
    return (
        (!('type' in schema) || schema.type === 'null') &&
        (!('enum' in schema) ||
            (Array.isArray(schema.enum) &&
                schema.enum.length === 1 &&
                schema.enum[0] === null))
    );
}

export function normalizeNullSchema(schema, path, report = () => undefined) {
    if (!schema || typeof schema !== 'object') return schema;
    if (onlyNull(schema)) {
        if (schema.type === 'null') report(path);
        return { ...schema, type: 'null', nullable: true };
    }
    if (schema.type === 'null' && schema.enum && !schema.enum.includes(null))
        throw new Error(`OpenAPI ${path}: null incompatible with enum`);
    for (const key of ['oneOf', 'anyOf']) {
        if (!(key in schema)) continue;
        const branches = schema[key];
        const reject = () => {
            throw new Error(
                `OpenAPI ${path}: ${key} is not representable without loss`
            );
        };
        if (!Array.isArray(branches) || branches.length !== 2) reject();
        const index = branches.findIndex(onlyNull);
        if (index < 0) reject();
        const branch = branches[1 - index];
        if (
            !branch ||
            typeof branch !== 'object' ||
            onlyNull(branch) ||
            (!branch.$ref && typeof branch.type !== 'string') ||
            branch.nullable === true ||
            branch.type === 'null' ||
            branch.enum?.includes(null)
        )
            reject();
        const siblings = Object.entries(schema).filter(
            ([name]) => name !== key
        );
        if (siblings.some(([name]) => !annotations.has(name))) reject();
        if (branches[index].type === 'null') report(`${path}/${key}/${index}`);
        return { ...branch, ...Object.fromEntries(siblings), nullable: true };
    }
    return schema;
}

// Un schéma admet-il la valeur nulle ? Une énumération qui ne la cite pas la
// refuse. Celle d'une branche d'union ne lie pas l'autre branche.
export function admitsNull(schema) {
    if (!schema || typeof schema !== 'object') return false;
    let normalized;
    try {
        normalized = normalizeNullSchema(schema, '');
    } catch {
        return false;
    }
    const { type, nullable } = normalized;
    if (nullable !== true && ![type].flat().includes('null')) return false;
    return !Array.isArray(schema.enum) || schema.enum.includes(null);
}
