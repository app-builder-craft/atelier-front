import { readFileSync } from 'node:fs';

const schema = JSON.parse(
    readFileSync(
        new URL('../schemas/application-design.schema.json', import.meta.url),
        'utf8'
    )
);
const definition = (reference) =>
    schema.$defs[reference.$ref.split('/').at(-1)];
const applicationVersions = schema.oneOf.map(definition);
const versions = (predicate) =>
    new Set(
        applicationVersions
            .filter(({ properties }) => predicate(properties))
            .map(({ properties }) => properties.schema_version.const)
    );
const hasItemProperty = (field, name) => (properties) =>
    Object.hasOwn(definition(properties[field].items).properties, name);

export const SESSION_DESIGN_VERSIONS = versions(
    hasItemProperty('experiences', 'session')
);
export const ROUTE_PARAMETER_DESIGN_VERSIONS = versions(
    hasItemProperty('pages', 'parameters')
);
export const EXTERNAL_DESIGN_VERSIONS = versions((properties) =>
    Object.hasOwn(properties, 'theme')
);
