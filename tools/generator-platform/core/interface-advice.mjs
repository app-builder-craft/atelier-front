import { readFileSync } from 'node:fs';
import { checkNativeRule, interfaceReferences } from './interface-rules.mjs';

// Le profil fournit les options. La table décide du niveau, du groupe,
// du moteur et des textes. Ne jamais importer les presets bloquants ici.
export function checkAngularAdvice(advice, rows = interfaceReferences()) {
    const expected = rows.filter(
        (row) => row.level === 'W' && row.group === 'AT'
    );
    if (!Array.isArray(advice) || advice.length !== expected.length)
        throw new Error('INTERFACE_ADVICE_PROFILE');
    for (const row of expected) {
        const entry = advice.find((item) => item?.id === row.id);
        if (!entry || typeof entry.rule !== 'string')
            throw new Error('INTERFACE_ADVICE_PROFILE ' + row.id);
        checkNativeRule(entry.rule);
        if (!row.rules.includes(entry.rule) || !Array.isArray(entry.options))
            throw new Error('INTERFACE_ADVICE_RULE ' + row.id);
        const names = new Set();
        for (const option of entry.options) {
            const match =
                /^Decorator > CallExpression\[callee\.name='(HostBinding|HostListener)'\]$/.exec(
                    option?.selector
                );
            if (
                !match ||
                names.has(match[1]) ||
                Object.keys(option).length !== 1
            )
                throw new Error('INTERFACE_ADVICE_OPTION ' + row.id);
            names.add(match[1]);
        }
        if (names.size !== 2)
            throw new Error('INTERFACE_ADVICE_OPTION ' + row.id);
    }
}

export function adviceRows(profile) {
    const angular = profile === 'angular-pwa';
    if (!angular && profile !== 'react-spa')
        throw new Error('INTERFACE_RULE_PROFILE');
    const rows = interfaceReferences().filter(
        (row) => row.family === 'conseils'
    );
    let advice;
    if (angular) {
        const file = new URL(
            '../../../conventions/angular-22.profile.json',
            import.meta.url
        );
        advice = JSON.parse(readFileSync(file, 'utf8')).advice;
        checkAngularAdvice(advice, rows);
    }
    const anchor = angular
        ? "Element[name='a'] > TextAttribute[name='href'][value=/^\\x2f(?!\\x2f)/]"
        : "JSXOpeningElement[name.name='a'] > JSXAttribute[name.name='href'][value.type='Literal'][value.value=/^\\x2f(?!\\x2f)/]";
    const spacing = '/^(cellpadding|cellspacing|hspace|vspace)$/i';
    const selectors = {
        'a-href-internal': [anchor],
        'espacement-html': [
            angular
                ? `:matches(TextAttribute,BoundAttribute)[name=${spacing}]`
                : `JSXAttribute[name.name=${spacing}]`,
        ],
        'langue-implicite': [
            'CallExpression[callee.type="MemberExpression"][callee.property.name=/^toLocale(Date|Time)?String$/][arguments.length=0]',
            ':matches(NewExpression,CallExpression)[callee.object.name="Intl"][arguments.length=0]',
        ],
    };
    return rows
        .filter((row) => angular || row.group !== 'AT')
        .map((row) => {
            if (row.level !== 'W' || row.severity !== 'warn')
                throw new Error('INTERFACE_ADVICE_LEVEL ' + row.id);
            const { id, group, message, risk: motif, solution } = row;
            const metadata = { id, group, message, motif, solution };
            if (group === 'S') {
                const [rule] = row.required.names;
                return { ...metadata, rule };
            }
            const entry = advice?.find((item) => item.id === id);
            const options =
                entry?.options ??
                selectors[id]?.map((selector) => ({ selector }));
            const rule = entry?.rule ?? 'no-restricted-syntax';
            if (!options?.length || !row.rules.includes(rule))
                throw new Error('INTERFACE_ADVICE_RULE ' + id);
            return {
                ...metadata,
                rule,
                options: options.map(({ selector }) => ({ selector, message })),
            };
        });
}
