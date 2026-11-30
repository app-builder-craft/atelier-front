// X4-sécurité-3 (R-B, §5) : motif des chemins de route d'application, lu dans
// le schéma `application-design` et jamais recopié. Il exclut par
// construction `//`, tout schéma, `..`, `%`, `\`, la requête et le fragment.
import { readFileSync } from 'node:fs';

const cached = {};

// Lot 2, commit 10 : `page13` porte le motif à segments `:<nom>` de la
// conception 1.3.0 ; `page` garde le motif statique.
export function applicationRoutePattern(definition = 'page') {
    if (cached[definition]) return cached[definition];
    const schema = JSON.parse(
        readFileSync(
            new URL(
                '../schemas/application-design.schema.json',
                import.meta.url
            ),
            'utf8'
        )
    );
    const source = schema.$defs?.[definition]?.properties?.path?.pattern;
    if (
        typeof source !== 'string' ||
        !source.startsWith('^') ||
        !source.endsWith('$')
    )
        throw new Error('application route pattern is missing from the schema');
    cached[definition] = Object.freeze({ source, regexp: new RegExp(source) });
    return cached[definition];
}
