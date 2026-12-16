import { SOCLE_TEXTS_DIR, DOCUMENT_TITLE_DATA } from '../core/socle-names.mjs';
export function insertDocumentTitle(html, titles, locale) {
    if (!Object.hasOwn(titles, locale))
        throw new Error('DOCUMENT_TITLE_LOCALE_MISSING ' + locale);
    const escaped = [...titles[locale]]
        .map((character) => '&#' + character.codePointAt(0) + ';')
        .join('');
    const wanted = '<title>' + escaped + '</title>';
    const found = [
        ...html.matchAll(/<title(?:\s[^>]*)?>[\s\S]*?<\/title\s*>/gi),
    ];
    if (
        found.length !== 1 ||
        !['<title></title>', wanted].includes(found[0][0])
    )
        throw new Error('DOCUMENT_TITLE_UNEXPECTED ' + locale);
    return html.replace(found[0][0], wanted);
}

export function documentTitleSupport() {
    return `import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

${insertDocumentTitle.toString()}
export { insertDocumentTitle };

async function replace(path, content) {
    const temporary = path + '.' + randomUUID();
    try {
        await writeFile(temporary, content, { flag: 'wx' });
        await rename(temporary, path);
    } finally {
        await rm(temporary, { force: true });
    }
}

async function main(argv) {
    const selected = argv[5];
    if ((argv.length !== 4 && (argv.length !== 6 || argv[4] !== '--locale')) || argv[0] !== '--app' || argv[2] !== '--dist' ||
        !/^[a-z][a-z0-9-]*$/.test(argv[1]) || argv[3] !== 'dist/apps/' + argv[1] + '/browser')
        throw new Error('DOCUMENT_TITLE_USAGE');
    const [, app, , dist] = argv;
    const data = JSON.parse(await readFile('libs/' + app + '-socle/${SOCLE_TEXTS_DIR}/${DOCUMENT_TITLE_DATA}', 'utf8'));
    if (selected !== undefined && !Object.hasOwn(data, selected))
        throw new Error('DOCUMENT_TITLE_LOCALE_MISSING ' + selected);
    const outputs = [];
    for (const [locale, title] of Object.entries(data)) {
        if (!/^[a-z]{2,3}(?:-[A-Z][a-z]{3})?(?:-(?:[A-Z]{2}|[0-9]{3}))?$/.test(locale))
            throw new Error('DOCUMENT_TITLE_LOCALE ' + locale);
        if (selected !== undefined && locale !== selected) continue;
        const directory = join(dist, locale);
        const htmlPath = join(directory, 'index.html');
        const manifestPath = join(directory, 'manifest.webmanifest');
        const html = await readFile(htmlPath, 'utf8');
        const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
        outputs.push([htmlPath, insertDocumentTitle(html, data, locale)]);
        outputs.push([manifestPath, JSON.stringify({
            ...manifest, lang: locale, name: title, short_name: title, start_url: './', scope: './',
        }, null, 2) + '\\n']);
    }
    for (const [path, content] of outputs) await replace(path, content);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    try { await main(process.argv.slice(2)); }
    catch (error) { console.error(error.message); process.exitCode = 1; }
}
`;
}
