import { icuArguments, parseIcuMessage } from '../core/icu-message.mjs';

const quoted = JSON.stringify;
const chunkSize = 120;

function pluralVariables(nodes, names = new Set()) {
    for (const node of nodes) {
        if (node.type === 'plural') names.add(node.name);
        for (const { body } of node.cases ?? []) pluralVariables(body, names);
    }
    return names;
}

function renderExpression(nodes, locale) {
    function expression(node) {
        if (node.type === 'text') return quoted(node.value);
        const input = `args[${quoted(node.name)}]`;
        if (node.type === 'argument') return `String(${input})`;
        const other = node.cases.find((item) => item.selector === 'other');
        const fallback = renderExpression(other.body, locale);
        const choices = node.cases.filter(
            ({ selector }) => selector !== 'other'
        );
        const condition = ({ selector }) => {
            if (selector.startsWith('='))
                return `${input} === ${Number(selector.slice(1))}`;
            if (node.type === 'select')
                return `String(${input}) === ${quoted(selector)}`;
            return `new Intl.PluralRules(${quoted(locale)}).select(${input}) === ${quoted(selector)}`;
        };
        choices.sort(
            (a, b) =>
                Number(b.selector.startsWith('=')) -
                Number(a.selector.startsWith('='))
        );
        return (
            '(' +
            choices
                .map(
                    (choice) =>
                        `${condition(choice)} ? ${renderExpression(choice.body, locale)} : `
                )
                .join('') +
            fallback +
            ')'
        );
    }
    return nodes.map(expression).join(' + ') || "''";
}

export function renderReactMessages(catalog) {
    const entries = Object.entries(catalog.messages).sort(([a], [b]) =>
        a.localeCompare(b, 'en')
    );
    const locales = [catalog.source_locale, ...catalog.target_locales];
    const files = {};
    const chunks = Array.from(
        { length: Math.ceil(entries.length / chunkSize) },
        (_, index) => entries.slice(index * chunkSize, (index + 1) * chunkSize)
    );
    for (const [index, chunk] of chunks.entries()) {
        const methods = chunk.map(([id, message]) => {
            const tree = parseIcuMessage(message.source);
            const numeric = new Set();
            for (const source of [
                message.source,
                ...Object.values(message.translations).map(
                    (entry) => entry.message
                ),
            ])
                pluralVariables(parseIcuMessage(source), numeric);
            const args = [...icuArguments(tree)]
                .sort()
                .map(
                    (name) =>
                        quoted(name) +
                        ': ' +
                        (numeric.has(name) ? 'number' : 'string | number')
                );
            return {
                id,
                parameters: args.length
                    ? 'args: { ' + args.join('; ') + ' }'
                    : '',
            };
        });
        files[`messages.types.${index}.ts`] =
            `export interface Messages${index} {\n` +
            methods
                .map(
                    ({ id, parameters }) =>
                        `    ${quoted(id)}(${parameters}): string;\n`
                )
                .join('') +
            '}\n';
        for (const locale of locales) {
            const body = chunk.flatMap(([id, message], offset) => {
                const value =
                    locale === catalog.source_locale
                        ? message.source
                        : message.translations[locale]?.message;
                if (value === undefined) return [];
                return [
                    `    ${quoted(id)}(${methods[offset].parameters}) { return ${renderExpression(parseIcuMessage(value), locale)}; },\n`,
                ];
            });
            files[`messages.${locale}.${index}.ts`] =
                `import type { Messages${index} } from './messages.types.${index}';\nexport const messages = {\n${body.join('')}} satisfies Messages${index};\n`;
        }
    }
    for (const locale of locales)
        files[`messages.${locale}.ts`] =
            chunks
                .map(
                    (_, index) =>
                        `import { messages as part${index} } from './messages.${locale}.${index}';\n`
                )
                .join('') +
            `export const messages = { ${chunks.map((_, index) => '...part' + index).join(', ')} };\n`;
    const types = chunks
        .map(
            (_, index) =>
                `import type { Messages${index} } from './messages.types.${index}';\n`
        )
        .join('');
    const imports = locales
        .map(
            (locale, index) =>
                `import { messages as locale${index} } from './messages.${locale}';\n`
        )
        .join('');
    files['messages.ts'] =
        types +
        imports +
        `declare global { interface ImportMetaEnv { readonly VITE_LOCALE?: string } interface ImportMeta { readonly env: ImportMetaEnv } }
export type Messages = ${chunks.map((_, index) => 'Messages' + index).join(' & ') || 'Record<never, never>'};
const buildLocale = import.meta.env && import.meta.env.VITE_LOCALE;
export const LOCALE = buildLocale ?? ${quoted(catalog.source_locale)};
export const m: Messages = ${locales
            .slice(1)
            .map(
                (locale, index) =>
                    `buildLocale === ${quoted(locale)} ? locale${index + 1} : `
            )
            .join('')}locale0;
`;
    return files;
}
