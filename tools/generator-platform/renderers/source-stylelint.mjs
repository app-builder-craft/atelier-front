import { definitionSyntax, lexer } from 'css-tree';
import { readColorGrammar } from '../core/css-color-guard.mjs';
import { THEME_ROLE_USAGE } from '../core/theme-model.mjs';
import { THEME_CSS_PREFIX } from '../core/socle-names.mjs';
import {
    interfaceReferences,
    interfaceRules,
} from '../core/interface-rules.mjs';

function systemColors() {
    const names = new Set();
    for (const type of ['system-color', 'deprecated-system-color']) {
        const syntax = lexer.getType(type)?.syntax;
        if (syntax)
            definitionSyntax.walk(syntax, (node) => {
                if (node.type === 'Keyword') names.add(node.name);
            });
    }
    if (!names.size) throw new Error('INTERFACE_STYLE_SYSTEM');
    return String.raw`/(?:^|[^\w-])(?:${[...names].sort().join('|')})(?![\w-])/i`;
}

function roleOptions(usage) {
    const roles = (criterion, index) => [
        ...new Set(
            usage.flatMap(({ criteria, pairs }) =>
                criteria.includes(criterion)
                    ? pairs.map((pair) => pair[index])
                    : []
            )
        ),
    ];
    const colors = (names) =>
        names.map((name) => THEME_CSS_PREFIX + 'color-' + name);
    return {
        '/^(?:color|text-decoration-color|text-emphasis-color|caret-color)$/i':
            colors(roles('1.4.3', 0)),
        '/^background(?:-color)?$/i': colors(roles('1.4.3', 1)),
        '/^(?:border(?!.*(?:radius|spacing|width|style|collapse|image))|fill$|stroke$)/i':
            colors([...roles('1.4.11', 0), 'outline-variant']),
    };
}

function tokenOptions(tokens) {
    function names(family, suffix = '') {
        const selected = tokens.filter((key) => key.startsWith(family + '.'));
        if (!selected.length)
            throw new Error('INTERFACE_STYLE_TOKEN ' + family);
        return selected.map(
            (key) => THEME_CSS_PREFIX + key.replaceAll('.', '-') + suffix
        );
    }
    const typography = (suffix) => names('typography', '-' + suffix);
    return {
        famille: { '/^font-family$/i': names('font-family') },
        échelle: {
            // Forme abrégée publiée par la charte (graisse, corps, interligne
            // et famille d'un même échelon).
            '/^font$/i': names('typography'),
            '/^font-size$/i': typography('size'),
            '/^line-height$/i': typography('line-height'),
            '/^letter-spacing$/i': typography('letter-spacing'),
            '/^font-weight$/i': [
                ...typography('weight'),
                ...names('font-weight'),
            ],
        },
        arrondi: { '/radius/i': names('shape') },
        élévation: { '/^(?:box|text)-shadow$/i': names('elevation') },
    };
}

const valueRule = 'declaration-property-value-disallowed-list';
const allowed = 'declaration-property-value-allowed-list';
const custom = 'declaration-property-custom-property-allowed-list';
const fn = 'function-disallowed-list';
const at = 'at-rule-disallowed-list';
const property = 'property-disallowed-list';

export function sourceStyleRows(usage = THEME_ROLE_USAGE) {
    const { relay, tokens } = interfaceRules({ usage });
    const guide = interfaceReferences().filter(
        (entry) => entry.group === 'S' && entry.level === 'E'
    );
    const rows = new Map();
    const seen = new Map(guide.map(({ id }) => [id, new Set()]));
    function add(rule, id, primary) {
        const entry = guide.find((item) => item.id === id);
        if (!entry?.required?.names.includes(rule) || seen.get(id).has(rule))
            throw new Error('INTERFACE_STYLE_RULE ' + rule + ' ' + id);
        seen.get(id).add(rule);
        if (!rows.has(rule)) rows.set(rule, []);
        rows.get(rule).push({
            id,
            primary,
            message: entry.message,
            severity: entry.severity,
        });
    }

    add(valueRule, 'focus-reserved', { '/^outline/i': ['/.*/'] });
    add('property-no-unknown', 'focus-reserved', true);
    add('color-no-hex', 'hex', true);
    add('color-named', 'nom', 'never');
    const functions = [...readColorGrammar('color').functions];
    add(fn, 'mode-css', ['/^light-dark$/i']);
    add(fn, 'élévation', ['/^drop-shadow$/i']);
    add(
        fn,
        'fonction',
        functions
            .filter((name) => name !== 'light-dark')
            .map((name) => '/^' + name + '$/i')
    );
    add(valueRule, 'système', { '/.*/': [systemColors()] });
    add(custom, 'rôle', roleOptions(usage));

    const keywords = {
        famille: 'inherit|initial|unset|revert',
        échelle: 'inherit|initial|unset|revert',
        arrondi: '0',
        élévation: 'none',
    };
    for (const [id, options] of Object.entries(tokenOptions(tokens))) {
        add(custom, id, options);
        const pattern = (words) =>
            String.raw`/^(?:var\(\s*--[\w-]+\s*\)|${words})$/`;
        add(
            allowed,
            id,
            Object.fromEntries(
                Object.keys(options).map((key) => [
                    key,
                    [pattern(key === '/^font$/i' ? 'inherit' : keywords[id])],
                ])
            )
        );
    }
    add(property, 'mode-css', ['/^color-scheme$/i']);
    add('media-feature-name-disallowed-list', 'mode-css', [
        '/^prefers-color-scheme$/i',
    ]);
    add(at, 'police-externe', ['/^font-face$/i']);
    add(at, 'directives-css', [
        '/^(?:theme|custom-variant|variant|utility|plugin|config|source|apply|reference|import)$/i',
    ]);
    add('function-url-scheme-allowed-list', 'adresse-css', ['data']);
    add('function-url-no-scheme-relative', 'adresse-css', true);
    const prefix = relay.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Franchir une chaîne entière avant de chercher la fonction hors guillemets.
    const outside = String.raw`^(?:[^"']|"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\]|\\[\s\S])*')*`;
    const url = String.raw`/${outside}\burl\(\s*["']?${prefix}(?=[\x2f?#"'\s)])/i`;
    // Une chaîne d'image-set() est une adresse. Un échappement hors d'une
    // chaîne masque le nom d'une fonction (`\75rl(…)` vaut `url(…)`).
    const choice = String.raw`/image-set\((?:[^()]|\([^()]*\))*(?<!url\(\s*)["'](?:(?:(?:https?|wss?):)?\x2f\x2f|${prefix}(?=[\x2f?#"']))/i`;
    const masked = String.raw`/${outside}\\/`;
    add(valueRule, 'adresse-css', { '/^.+$/': [url, choice, masked] });

    for (const { id, required } of guide)
        if (
            required.names.length !== seen.get(id).size ||
            (!required.names.length && id !== 'neutralisation-css')
        )
            throw new Error('INTERFACE_STYLE_COVERAGE ' + id);
    return Object.fromEntries(rows);
}

export function renderSourceStylelint() {
    return render(sourceStyleRows());
}

export const shadowVariables = [
    'inset-shadow',
    'inset-ring-shadow',
    'ring-offset-shadow',
    'ring-shadow',
    'shadow',
].map((name) => '--tw-' + name);

// Tailwind 4.3.5, utilities.ts. Ne pas étendre les exceptions au CSS source.
export function renderCompiledStylelint() {
    const rows = sourceStyleRows();
    function options(rule, id) {
        return rows[rule].find((row) => row.id === id).primary;
    }
    const shadows = shadowVariables;
    const composition = shadows.map((name) => 'var(' + name + ')').join(', ');
    const elevation = options(custom, 'élévation');
    const values = options(allowed, 'élévation');
    const both = '/^(?:box|text)-shadow$/i';
    const box = '/^box-shadow$/i';
    const text = '/^text-shadow$/i';
    elevation[text] = elevation[both];
    values[text] = values[both];
    elevation[box] = [...elevation[both], ...shadows];
    values[box] = [...values[both], composition];
    values['/^--tw-shadow$/'] = [
        'initial',
        ...elevation[both].map((name) => 'var(' + name + ')'),
    ];
    delete values[both];
    delete elevation[both];
    for (const [property, internal] of [
        ['line-height', 'leading'],
        ['letter-spacing', 'tracking'],
        ['font-weight', 'font-weight'],
    ]) {
        const key = '/^' + property + '$/i';
        const tokens = options(custom, 'échelle')[key];
        const variable = '--tw-' + internal;
        const permitted = options(allowed, 'échelle')[key];
        permitted.push(
            ...tokens.map(
                (token) => 'var(' + variable + ', var(' + token + '))'
            )
        );
        tokens.push(variable);
    }
    return render(rows);
}

function render(rows) {
    return `const rows = ${JSON.stringify(rows, null, 4)};

function matches(pattern, text) {
    if (!pattern.startsWith('/')) return pattern === text;
    const end = pattern.lastIndexOf('/');
    return new RegExp(pattern.slice(1, end), pattern.slice(end + 1)).test(text);
}

function setting(rule, variants) {
    const first = variants[0].primary;
    const list = Array.isArray(first);
    const values = variants.map(({ primary }) => primary);
    const option = variants.length === 1 ? first : list
        ? values.flat() : Object.assign({}, ...values);
    function message(name, value) {
        if (variants.length === 1) return variants[0].message;
        if (rule === '${at}') name = name.replace(/^@/, '');
        const match = variants.find(({ primary }) => list
            ? primary.some((pattern) => matches(pattern, name))
            : Object.entries(primary).some(([key, patterns]) =>
                matches(key, name) && (rule !== '${valueRule}' ||
                    patterns.some((pattern) => matches(pattern, value)))
            )
        );
        if (!match) throw new Error('INTERFACE_STYLE_MESSAGE ' + rule);
        return match.message;
    }
    return [option, { severity: variants[0].severity, reportDisables: true, message }];
}

export default {
    ignoreDisables: true,
    reportUnscopedDisables: true,
    rules: Object.fromEntries(
        Object.entries(rows).map(([rule, variants]) => [rule, setting(rule, variants)])
    ),
};
`;
}
