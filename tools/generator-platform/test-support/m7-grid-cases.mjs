import assert from 'node:assert/strict';
import postcss from 'postcss';

export const steps = [
    { width: 37, alpha: false },
    { width: 37, alpha: true },
    { width: 39, alpha: false },
];

export function gridPage(profile, { width, alpha }) {
    assert.ok(['angular-pwa', 'react-spa'].includes(profile));
    const classes =
        'grid grid-cols-[200px_1fr] w-[' +
        width +
        'rem] ' +
        (alpha ? 'bg-primary/50' : 'bg-primary');
    return profile === 'angular-pwa'
        ? {
              file: 'src/pages/grille/vue.html',
              body: '<div class="' + classes + '"></div>',
          }
        : {
              file: 'src/pages/grille/vue.tsx',
              body:
                  'export function Vue() { return <div className="' +
                  classes +
                  '" />; }',
          };
}

const plain = '.bg-primary';
const mixed = '.bg-primary\\/50';
const size = (width) => '.w-\\[' + width + 'rem\\]';

// Tailwind 4.3.5 conserve le rôle opaque en repli et réserve le mélange
// aux navigateurs compatibles. Vérifier chaque branche et sa portée.
function mixedDeclaration(nodes) {
    assert.equal(nodes.length, 2, 'structure du mélange');
    const [fallback, supports] = nodes;
    assert.equal(fallback.type, 'decl');
    assert.equal(fallback.prop, 'background-color');
    assert.ok(!fallback.important);
    assert.equal(
        fallback.value,
        'var(--socle-color-primary)',
        'repli du mélange'
    );
    assert.equal(supports.type, 'atrule');
    assert.equal(supports.name, 'supports');
    assert.equal(
        supports.params,
        '(color: color-mix(in lab, red, red))',
        'condition du mélange'
    );
    const inner = supports.nodes.filter((item) => item.type !== 'comment');
    assert.equal(inner.length, 1, 'contenu du mélange');
    return inner[0];
}

export function checkGridCss(css, { width, alpha }) {
    assert.equal(typeof css, 'string');
    assert.ok(css.trim(), 'CSS vide');
    assert.ok(width === 37 || width === 39);
    assert.equal(typeof alpha, 'boolean');
    const root = postcss.parse(css);
    const required = new Map([
        ['.grid', ['display', 'grid']],
        ['.grid-cols-\\[200px_1fr\\]', ['grid-template-columns', '200px 1fr']],
        [size(width), ['width', width + 'rem']],
        [
            alpha ? mixed : plain,
            [
                'background-color',
                alpha
                    ? 'color-mix(in oklab, var(--socle-color-primary) 50%, transparent)'
                    : 'var(--socle-color-primary)',
            ],
        ],
    ]);
    const seen = new Set();
    let background;
    root.walkRules((rule) => {
        for (const name of rule.selectors) {
            assert.notEqual(
                name,
                size(width === 37 ? 39 : 37),
                'largeur périmée ou cumulée'
            );
            assert.notEqual(
                name,
                alpha ? plain : mixed,
                'couleurs cumulées ou périmées'
            );
            if (!required.has(name)) continue;
            assert.equal(rule.selectors.length, 1, 'sélecteur partagé');
            assert.ok(!seen.has(name), 'sélecteur dupliqué ' + name);
            seen.add(name);
            for (
                let node = rule.parent;
                node.type !== 'root';
                node = node.parent
            ) {
                assert.equal(node.type, 'atrule');
                assert.equal(node.name, 'layer');
                assert.equal(node.params, 'utilities');
            }
            const [prop, value] = required.get(name);
            const nodes = rule.nodes.filter((item) => item.type !== 'comment');
            if (name !== mixed) assert.equal(nodes.length, 1, name);
            const decl = name === mixed ? mixedDeclaration(nodes) : nodes[0];
            assert.equal(decl.type, 'decl');
            assert.equal(decl.prop, prop);
            assert.ok(!decl.important);
            assert.equal(decl.value.trim().replace(/\s+/g, ' '), value, name);
            if (name === mixed) background = decl;
        }
    });
    for (const name of required.keys())
        assert.ok(seen.has(name), 'utilitaire absent ' + name);
    if (!alpha) return;
    // Localiser la valeur de la déclaration reconnue, jamais un commentaire antérieur.
    const offset =
        background.source.start.offset +
        background.prop.length +
        background.raws.between.length;
    assert.ok(css.startsWith('color-mix(', offset));
    const lines = css.slice(0, offset).split('\n');
    return { line: lines.length, column: lines.at(-1).length + 1 };
}

export function checkGridVerdict(css, step, code, warnings) {
    const position = checkGridCss(css, step);
    assert.equal(code, step.alpha ? 2 : 0);
    if (!step.alpha) {
        assert.deepEqual(warnings, []);
        return;
    }
    const rule = 'function-disallowed-list';
    assert.equal(warnings.length, 1);
    const [warning] = warnings;
    assert.equal(warning.rule, rule);
    assert.equal(
        warning.text,
        'Supprimer le mélange hors charte. (' + rule + ')'
    );
    assert.equal(warning.severity, 'error');
    assert.equal(warning.line, position.line);
    assert.equal(warning.column, position.column);
}
