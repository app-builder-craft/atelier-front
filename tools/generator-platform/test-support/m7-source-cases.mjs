import assert from 'node:assert/strict';

// Cibles et messages indépendants des options produites par C1.
const values = 'declaration-property-value-disallowed-list';
const allowed = 'declaration-property-value-allowed-list';
const fn = 'function-disallowed-list';
const at = 'at-rule-disallowed-list';
const focus = 'Laisser le contour au thème.';
const address = 'Référencer un visuel local admis.';
const mode = 'Laisser le socle piloter le mode.';
const sheet = (body, selector = '.btn') =>
    selector + ' {\n    ' + body + ';\n}\n';
const primary = 'color: var(--socle-color-primary)';
const clean = sheet(primary);
const local = 'background-image: url(./image.svg)';

export function sourceCases(profile, prefix) {
    assert.ok(['angular-pwa', 'react-spa'].includes(profile));
    assert.match(prefix, /^\/[^/?#]+(?:\/[^/?#]+)*$/);
    const rows = [];
    const file = 'src/repere.css';
    function add(id, good, bad, rule, message, anchor, native = false) {
        const line = bad.split('\n').findIndex((s) => s.includes(anchor));
        assert.ok(line >= 0, id);
        const column = bad.split('\n')[line].indexOf(anchor) + 1;
        const text = native ? message : message + ' (' + rule + ')';
        rows.push({
            id,
            file,
            good,
            bad,
            expected: { rule, text, line: line + 1, column },
        });
    }
    for (const [selector, name, value] of [
        [':focus-visible', 'outline', 'none'],
        ['.b:focus', 'outline', '0'],
        [':focus-visible', 'outline', '0px solid'],
        ['.b', 'outline', '0.0'],
        ['.b', 'outline-width', '0'],
        ['.b', 'outline-color', 'transparent'],
        ['.b', 'outline', '3px solid transparent'],
        ['.b', 'outline', 'solid 0'],
        ['.b', 'outline', 'var(--x, none)'],
        ['button', 'outline-style', 'none'],
        [':is(.b:focus-visible)', 'outline', 'none'],
    ]) {
        add(
            selector + ' ' + name + ':' + value,
            sheet('border-color: var(--socle-color-outline)', selector),
            sheet(name + ': ' + value, selector),
            values,
            focus,
            value
        );
    }
    const escaped = 'out\\6cine';
    add(
        'escaped',
        sheet('border-color: var(--socle-color-outline)', '.b:focus-visible'),
        sheet(escaped + ': none', '.b:focus-visible'),
        'property-no-unknown',
        focus,
        escaped
    );
    for (const body of [
        'field-sizing: content',
        'text-wrap: balance',
        'anchor-name: --repere',
        'container-type: inline-size',
        'aspect-ratio: 16 / 9',
    ])
        rows.push({ id: body, file, good: sheet(body) });

    function pair(name, allowed, forbidden, rule, message, token = forbidden) {
        add(
            name + ':' + forbidden,
            sheet(name + ': ' + allowed),
            sheet(name + ': ' + forbidden),
            rule,
            message,
            token
        );
    }
    const role = 'var(--socle-color-primary)';
    pair(
        'color',
        role,
        'red',
        'color-named',
        'Utiliser le rôle de texte adapté.'
    );
    pair('color', role, 'rgb(1 2 3)', fn, 'Supprimer le mélange hors charte.');
    pair(
        'color',
        role,
        'CanvasText',
        values,
        'Sélectionner un rôle de la charte active.'
    );
    for (const token of [
        '--socle-color-primay',
        '--socle-color-surface',
        '--alias',
    ])
        pair(
            'color',
            role,
            'var(' + token + ')',
            'declaration-property-custom-property-allowed-list',
            'Employer le nom exact du rôle autorisé pour cet usage.',
            token
        );
    pair(
        'font-family',
        'inherit',
        'Arial',
        allowed,
        'Choisir une famille publiée.'
    );
    pair(
        'font-size',
        'inherit',
        '13px',
        allowed,
        'Utiliser l’échelle typographique.'
    );
    pair('border-radius', '0', '4px', allowed, 'Choisir un angle du thème.');
    pair(
        'box-shadow',
        'none',
        '0 1px 2px',
        allowed,
        'Appliquer une élévation définie.'
    );
    const wrongToken = '--socle-spacing-base';
    for (const [name, token, message] of [
        [
            'font-family',
            '--socle-font-family-plain',
            'Choisir une famille publiée.',
        ],
        [
            'font-size',
            '--socle-typography-body-medium-size',
            'Utiliser l’échelle typographique.',
        ],
        [
            'border-radius',
            '--socle-shape-corner-medium',
            'Choisir un angle du thème.',
        ],
        [
            'box-shadow',
            '--socle-elevation-level1',
            'Appliquer une élévation définie.',
        ],
    ]) {
        pair(
            name,
            'var(' + token + ')',
            'var(' + wrongToken + ')',
            'declaration-property-custom-property-allowed-list',
            message,
            wrongToken
        );
    }
    pair(
        'background',
        'var(--socle-color-surface)',
        'var(--socle-color-on-primary)',
        'declaration-property-custom-property-allowed-list',
        'Employer le nom exact du rôle autorisé pour cet usage.',
        '--socle-color-on-primary'
    );
    add(
        'font-short',
        sheet('font: inherit'),
        sheet('font: 12px serif'),
        allowed,
        'Utiliser l’échelle typographique.',
        '12px serif'
    );
    // F18 : le jeton abrégé que publie la charte, lui seul.
    pair(
        'font',
        'var(--socle-typography-body-small)',
        'var(--socle-typography-body-small-size)',
        'declaration-property-custom-property-allowed-list',
        'Utiliser l’échelle typographique.',
        '--socle-typography-body-small-size'
    );
    pair(
        'font',
        'inherit',
        'caption',
        allowed,
        'Utiliser l’échelle typographique.'
    );
    for (const [name, value] of [
        ['font-weight', '700'],
        ['line-height', '1.3'],
        ['letter-spacing', '2px'],
    ])
        pair(
            name,
            'inherit',
            value,
            allowed,
            'Utiliser l’échelle typographique.'
        );
    pair(
        'filter',
        'none',
        'drop-shadow(0 1px 2px)',
        fn,
        'Appliquer une élévation définie.'
    );
    pair(
        'text-shadow',
        'none',
        '0 1px 2px',
        allowed,
        'Appliquer une élévation définie.'
    );
    pair('border-radius', '0', '50%', allowed, 'Choisir un angle du thème.');
    const dataImage = 'background-image: url(data:image/png;base64,AA==)';
    rows.push({ id: dataImage, file, good: sheet(dataImage) });
    add(
        'scheme',
        clean,
        sheet('color-scheme: dark'),
        'property-disallowed-list',
        mode,
        'color-scheme'
    );
    add(
        'media',
        clean,
        '@media (prefers-color-scheme: dark) {\n' + clean + '}\n',
        'media-feature-name-disallowed-list',
        mode,
        'prefers-color-scheme'
    );
    pair('color', role, 'light-dark(currentColor, currentColor)', fn, mode);
    for (const body of [
        '@import "./suite.css";',
        '@plugin "outil";',
        '@config "./config.js";',
        '@theme {}',
        '@custom-variant foo (&:hover);',
        '@variant foo {}',
        '@utility foo {}',
        '@source "./vue";',
        '@reference "./vue.css";',
    ])
        add(
            body,
            clean,
            body + '\n',
            at,
            'Conserver les directives de construction dans le support scellé.',
            '@'
        );
    add(
        'apply',
        clean,
        sheet('@apply grid'),
        at,
        'Conserver les directives de construction dans le support scellé.',
        '@apply'
    );
    add(
        'font',
        clean,
        '@font-face {}\n',
        at,
        'Employer une famille livrée par le thème.',
        '@'
    );
    add(
        'https',
        sheet(local),
        sheet('background-image: url(https://example.test/image.svg)'),
        'function-url-scheme-allowed-list',
        address,
        'https:'
    );
    const background = (path) => sheet('background-image: url(' + path + ')');
    for (const quote of ['', '"']) {
        const argument = quote + '//example.test/image.svg' + quote;
        add(
            quote ? 'network-quoted' : 'network',
            background(quote + './image.svg' + quote),
            background(argument),
            'function-url-no-scheme-relative',
            address,
            argument
        );
    }
    add(
        'relay-content',
        sheet('content: "url(' + prefix + ')"'),
        sheet('content: url("' + prefix + '")'),
        values,
        address,
        'url('
    );
    for (const suffix of ['', '/image.svg']) {
        add(
            'relay' + suffix,
            background(prefix + 'bis' + suffix),
            background(prefix + suffix),
            values,
            address,
            'url('
        );
    }
    add(
        'relay-quoted',
        background('"' + prefix + 'bis/image.svg"'),
        background('"' + prefix + '/image.svg"'),
        values,
        address,
        'url('
    );
    add(
        'unscoped',
        clean,
        '/* stylelint-disable */\n' + clean,
        '--report-unscoped-disables',
        'Configuration comment must be scoped',
        '/*',
        true
    );
    add(
        'scoped',
        clean,
        '/* stylelint-disable color-no-hex */\n' + clean,
        'reportDisables',
        'Rule "color-no-hex" may not be disabled',
        '/*',
        true
    );
    return rows;
}

// À fournir par le pilote de réception : mêmes chemins et mêmes entrées,
// seule la clé du relais a été supprimée de la liste des valeurs interdites.
export function checkRelayMutation(before, after, key, reports, check) {
    const [patterns, ...options] = before[values];
    const expected = { ...before, [values]: [{ ...patterns }, ...options] };
    assert.ok(before['function-url-scheme-allowed-list']);
    assert.ok(Object.hasOwn(expected[values][0], key));
    delete expected[values][0][key];
    assert.deepEqual(after, expected);
    assert.deepEqual(
        after['function-url-scheme-allowed-list'],
        before['function-url-scheme-allowed-list']
    );
    for (const id of ['https', 'relay', 'relay/image.svg', 'relay-quoted']) {
        const { original, mutated, restored, path, row } = reports[id];
        assert.equal(row.id, id);
        assert.equal(
            row.expected.rule,
            id === 'https' ? 'function-url-scheme-allowed-list' : values
        );
        for (const [code, result] of [original, restored])
            check(code, result, path, row.expected);
        const [code, result] = mutated;
        if (id === 'https') check(code, result, path, row.expected);
        else {
            check(code, result, path);
            assert.throws(
                () => check(code, result, path, row.expected),
                assert.AssertionError
            );
        }
    }
}

// Un commentaire seul ne permet pas de détecter le retrait de ignoreDisables.
export function disabledHex() {
    return {
        file: 'src/repere.css',
        good: clean,
        bad: '/* stylelint-disable color-no-hex */\n' + sheet('color: #c00'),
        expected: [
            {
                rule: 'reportDisables',
                text: 'Rule "color-no-hex" may not be disabled',
                line: 1,
                column: 1,
            },
            {
                rule: 'color-no-hex',
                text: 'Remplacer le code hexadécimal par son rôle. (color-no-hex)',
                line: 3,
                column: 12,
            },
        ],
    };
}
