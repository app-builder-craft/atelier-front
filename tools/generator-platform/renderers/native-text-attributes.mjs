import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';

// Attributs qu'une personne LIT ou entend : liste FERMÉE par les normes.
// HTML, § 3.2.6.1 « translatable attributes » ; ARIA 1.3, « translatable
// states and properties ». Sur un élément natif, ce sont les seuls dont la
// valeur est un texte à traduire.
// - `summary` (tableau) et `xlink:title` : retirés de la norme, encore lus.
// - `value` ne se lit que sur un bouton `input` : voir `BUTTON_INPUT`.
// - `lang` et `style`, que HTML cite aussi, portent un code et des styles.
const READ_HTML = [
    'abbr',
    'alt',
    'content',
    'download',
    'label',
    'placeholder',
    'srcdoc',
    'summary',
    'title',
    'xlink:title',
];
export const READ_ARIA = Object.freeze([
    'aria-braillelabel',
    'aria-brailleroledescription',
    'aria-description',
    'aria-label',
    'aria-placeholder',
    'aria-roledescription',
    'aria-valuetext',
]);
// Types d'un `input` dont `value` est le libellé affiché.
export const BUTTON_INPUT = '/^(?:button|reset|submit)$/i';
// React écrit le contenu affiché d'un champ par une propriété à lui.
const READ_REACT = ['defaultValue'];

const plain = (name) => name.toLowerCase().replace(/[-:]/g, '');
const spellings = (name) => [
    name,
    name.toLowerCase(),
    name
        .replace(/^(xlink|xml)(?=[A-Z])/, '$1:')
        .replace(/:([A-Z])/, (letter) => letter.toLowerCase())
        .replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase()),
];

let attributes;

// Vocabulaire des attributs natifs (HTML et SVG), lu dans les types de React,
// moins ceux qui se lisent. Un attribut inconnu des normes (directive,
// élément personnalisé) n'y est pas : il reste vérifié. `names` : chaque nom
// sous ses écritures (JSX, HTML `colspan`, à tirets `stroke-width`) ;
// `pattern` : le même ensemble, sans casse, pour un sélecteur.
export function technicalAttributes() {
    if (attributes) return attributes;
    const path = createRequire(import.meta.url)
        .resolve('@types/react/package.json')
        .replace('package.json', 'index.d.ts');
    const tree = ts.createSourceFile(
        path,
        readFileSync(path, 'utf8'),
        ts.ScriptTarget.Latest
    );
    const read = new Set([...READ_HTML, ...READ_REACT].map(plain));
    const found = new Set();
    const visit = (node) => {
        if (
            ts.isInterfaceDeclaration(node) &&
            /^(?:\w*HTML|SVG)Attributes$/.test(node.name.text)
        )
            for (const { name } of node.members)
                if (name && !read.has(plain(name.text))) found.add(name.text);
        ts.forEachChild(node, visit);
    };
    visit(tree);
    for (const name of ['scope', 'strokeWidth', 'rel', 'd'])
        if (!found.has(name)) throw new Error('NATIVE_ATTRIBUTES ' + name);
    const patterns = [...found].map((name) =>
        name
            .replace(/^(xlink|xml)(?=[A-Z])/, '$1:?')
            .replace(/(?<=[a-z0-9])(?=[A-Z])/g, '-?')
            .toLowerCase()
    );
    attributes = Object.freeze({
        names: Object.freeze(
            [...new Set([...found].flatMap(spellings))].sort()
        ),
        pattern: `/^(?:${[...new Set(patterns)].sort().join('|')})$/i`,
    });
    return attributes;
}
