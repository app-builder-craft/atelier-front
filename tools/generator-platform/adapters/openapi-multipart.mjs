import { annotations } from './openapi-null.mjs';

// Les champs d’un formulaire sont plats. Seule une énumération scalaire
// locale se lit ici comme si elle était écrite à la place de la référence.
// Les autres références gardent leur résolution et leurs refus habituels.
export function multipartSchemas(document, localReferenceName) {
    const schemas = document.components?.schemas ?? {};
    function target(ref) {
        try {
            const name = localReferenceName(ref, 'schemas', '#');
            if (Object.hasOwn(schemas, name)) return schemas[name];
        } catch {
            // L'import garde le diagnostic de la référence invalide.
        }
    }
    const forms = new Set();
    function include(body) {
        const schema = body?.content?.['multipart/form-data']?.schema;
        if (schema) forms.add(schema.$ref ? target(schema.$ref) : schema);
    }
    for (const body of Object.values(document.components?.requestBodies ?? {}))
        include(body);
    for (const path of Object.values(document.paths ?? {}))
        for (const operation of Object.values(path ?? {}))
            include(operation?.requestBody);

    function expand(field) {
        if (!field?.$ref) return field;
        const choice = target(field.$ref);
        if (
            !Array.isArray(choice?.enum) ||
            choice.$ref ||
            ![choice.type]
                .flat()
                .every((type) =>
                    ['string', 'integer', 'number', 'boolean', 'null'].includes(
                        type
                    )
                ) ||
            Object.keys(field).some(
                (key) =>
                    key !== '$ref' &&
                    key !== 'nullable' &&
                    !annotations.has(key)
            )
        )
            return field;
        const { $ref: _ref, ...attributes } = field;
        return { ...choice, ...attributes };
    }
    function inline(field) {
        for (const key of ['anyOf', 'oneOf']) {
            if (Array.isArray(field?.[key]))
                return { ...field, [key]: field[key].map(expand) };
        }
        return expand(field);
    }
    return (schema) => {
        if (!forms.has(schema) || !schema?.properties) return schema;
        const properties = Object.fromEntries(
            Object.entries(schema.properties).map(([name, field]) => [
                name,
                inline(field),
            ])
        );
        return { ...schema, properties };
    };
}
