import { JSDOM } from 'jsdom';
import { ident, parse, walk } from 'css-tree';

export const LOGO_MAX_BYTES = 32768;
const svgNamespace = 'http://www.w3.org/2000/svg';
const activeElements = new Set(['script', 'foreignobject', 'a', 'style']);
const animatedElements = new Set([
    'animate',
    'set',
    'animatemotion',
    'animatetransform',
]);
const localAnchor = /^#[a-zA-Z_][a-zA-Z0-9_.:-]*$/;

// Les fonctions image peuvent adresser une ressource par une simple chaîne.
// css-tree distingue les Url (ancre locale permise) des noms échappés.
const imageFunctions = new Set([
    'image-set',
    '-webkit-image-set',
    'image',
    'cross-fade',
    '-webkit-cross-fade',
    'element',
    'src',
    'url',
]);

function hasExternalCss(source, context) {
    let refused = false;
    try {
        const ast = parse(source, {
            context,
            parseCustomProperty: true,
            onParseError: () => {
                refused = true;
            },
        });
        walk(ast, (node) => {
            if (
                node.type === 'Raw' ||
                (node.type === 'Atrule' &&
                    node.name.toLowerCase() === 'import') ||
                (node.type === 'Url' && !localAnchor.test(node.value)) ||
                (node.type === 'Function' &&
                    imageFunctions.has(ident.decode(node.name).toLowerCase()))
            )
                refused = true;
        });
    } catch {
        return true;
    }
    return refused;
}

export function themeLogoErrors(light, dark) {
    const errors = new Set();
    if (dark !== undefined && light === undefined)
        errors.add('THEME_LOGO_DARK_WITHOUT_LIGHT');
    for (const bytes of [light, dark]) {
        if (bytes === undefined) continue;
        const raw = Buffer.from(bytes);
        if (raw.length > LOGO_MAX_BYTES) {
            errors.add('THEME_LOGO_TOO_LARGE');
            continue;
        }
        let source;
        try {
            source = new TextDecoder('utf-8', { fatal: true }).decode(raw);
        } catch {
            errors.add('THEME_LOGO_NOT_SVG');
            continue;
        }
        const hasDeclaration = /<!\s*(?:DOCTYPE|ENTITY)\b|<\?(?!xml\s)/i.test(
            source
        );
        if (hasDeclaration) {
            errors.add('THEME_LOGO_DOCTYPE');
            continue;
        }
        const dom = new JSDOM('');
        try {
            const document = new dom.window.DOMParser().parseFromString(
                source,
                'image/svg+xml'
            );
            const root = document.documentElement;
            const viewBox = root
                .getAttribute('viewBox')
                ?.trim()
                .split(/[\s,]+/)
                .map(Number);
            if (
                root.localName !== 'svg' ||
                root.namespaceURI !== svgNamespace ||
                viewBox?.length !== 4 ||
                !viewBox.every(Number.isFinite) ||
                viewBox[2] <= 0 ||
                viewBox[3] <= 0
            ) {
                errors.add('THEME_LOGO_NOT_SVG');
                continue;
            }
            for (const element of document.querySelectorAll('*')) {
                const name = element.localName.toLowerCase();
                if (
                    element.namespaceURI !== svgNamespace ||
                    activeElements.has(name)
                )
                    errors.add('THEME_LOGO_ACTIVE_CONTENT');
                if (animatedElements.has(name))
                    errors.add('THEME_LOGO_ANIMATION');
                if (
                    name === 'style' &&
                    hasExternalCss(element.textContent, 'stylesheet')
                )
                    errors.add('THEME_LOGO_EXTERNAL_REFERENCE');
                for (const attribute of element.attributes) {
                    const attr = attribute.localName.toLowerCase();
                    const value = attribute.value.trim();
                    if (attr === 'style' || attr.startsWith('on'))
                        errors.add('THEME_LOGO_ACTIVE_CONTENT');
                    if (
                        (attr === 'href' && !localAnchor.test(value)) ||
                        (attribute.prefix === 'xml' && attr === 'base') ||
                        /^data:/i.test(value) ||
                        (attr === 'style' &&
                            hasExternalCss(value, 'declarationList')) ||
                        (/(?:\(|data:|\\)/i.test(value) &&
                            attr !== 'style' &&
                            hasExternalCss(value, 'value'))
                    )
                        errors.add('THEME_LOGO_EXTERNAL_REFERENCE');
                }
            }
        } finally {
            dom.window.close();
        }
    }
    return [...errors];
}
