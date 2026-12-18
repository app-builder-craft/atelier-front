const tables = new Set(['properties', 'patternProperties', '$defs']);
const singles = new Set(['items', 'propertyNames', 'additionalProperties']);
const lists = new Set(['oneOf', 'allOf', 'anyOf']);
const allowed = new Set([
    ...tables,
    ...singles,
    ...lists,
    '$schema',
    '$id',
    '$ref',
    '$comment',
    'title',
    'description',
    'default',
    'examples',
    'type',
    'const',
    'enum',
    'maximum',
    'minimum',
    'minItems',
    'maxItems',
    'minLength',
    'maxLength',
    'minProperties',
    'pattern',
    'required',
    'uniqueItems',
]);

export function inspectSchemaKeywords(root) {
    const pending = [[root, '#']];
    const errors = [];
    while (pending.length) {
        const [schema, path] = pending.pop();
        if (typeof schema === 'boolean') continue;
        if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
            errors.push(`${path}: invalid schema`);
            continue;
        }
        for (const [key, value] of Object.entries(schema)) {
            const position = path + '/' + key;
            if (!allowed.has(key))
                errors.push(`${position}: unsupported schema keyword`);
            else if (tables.has(key) || lists.has(key)) {
                for (const [name, sub] of Object.entries(value))
                    pending.push([sub, position + '/' + name]);
            } else if (singles.has(key)) pending.push([value, position]);
        }
    }
    return errors;
}
