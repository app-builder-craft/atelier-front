// Lot 2, commit 9 (remise de l'étape C, L-9-3) : nom d'un fichier
// téléchargé tiré de `Content-Disposition` (RFC 6266, RFC 8187). La règle
// est unique (`core/content-disposition.mjs`) et rendue telle quelle dans le
// décodeur d'une lecture de fichier.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
    CONTENT_DISPOSITION_SOURCE,
    dispositionFileName,
} from './core/content-disposition.mjs';

test('filename* (UTF-8) prime sur filename, dans les deux ordres', () => {
    for (const header of [
        'attachment; filename="fallback.pdf"; filename*=UTF-8\'\'%e2%82%ac%20rates.pdf',
        'attachment; filename*=utf-8\'en\'%e2%82%ac%20rates.pdf; filename="fallback.pdf"',
    ])
        assert.equal(dispositionFileName(header), '€ rates.pdf', header);
});

test('filename seul : jeton, chaîne entre guillemets, échappements, casse du nom', () => {
    for (const [header, expected] of [
        ['attachment; filename=report.pdf', 'report.pdf'],
        ['attachment; filename="annual report.pdf"', 'annual report.pdf'],
        ['attachment; filename="a\\"b.pdf"', 'a"b.pdf'],
        ['inline; FILENAME="Up.PDF"', 'Up.PDF'],
        ['attachment ; size=12 ; filename="s.pdf" ;', 's.pdf'],
        ['attachment; filename="x; filename=evil.exe"', 'x; filename=evil.exe'],
    ])
        assert.equal(dispositionFileName(header), expected, header);
});

test('filename* illisible : repli sur filename, ASCII imprimable seulement', () => {
    for (const [header, expected] of [
        [
            'attachment; filename*=ISO-8859-1\'\'%e9.pdf; filename="e.pdf"',
            'e.pdf',
        ],
        [
            'attachment; filename*=ISO-8859-1\'\'latin.pdf; filename="ascii.pdf"',
            'ascii.pdf',
        ],
        [
            'attachment; filename*=UTF-8\'\'%ff.pdf; filename="bad.pdf"',
            'bad.pdf',
        ],
        [
            'attachment; filename*=UTF-8\'\'a%2.pdf; filename="cut.pdf"',
            'cut.pdf',
        ],
        ['attachment; filename="\u00c3\u00a9.pdf"', null],
        ["attachment; filename*=UTF-8''%ff.pdf", null],
    ])
        assert.equal(dispositionFileName(header), expected, header);
});

test('chemin retiré ; nom vide, point, contrôle ou trop long : aucun nom', () => {
    for (const [header, expected] of [
        ['attachment; filename="../../etc/passwd"', 'passwd'],
        ['attachment; filename="C:\\\\dir\\\\x.pdf"', 'x.pdf'],
        ["attachment; filename*=UTF-8''..%2F..%2Fx.pdf", 'x.pdf'],
        ['attachment; filename=".."', null],
        ['attachment; filename="dir/."', null],
        ['attachment; filename="   "', null],
        ['attachment; filename="x\ty.pdf"', null],
        ["attachment; filename*=UTF-8''a%00b.pdf", null],
        ["attachment; filename*=UTF-8''a%7Fb.pdf", null],
        [`attachment; filename="${'a'.repeat(255)}"`, 'a'.repeat(255)],
        [`attachment; filename="${'a'.repeat(256)}"`, null],
    ])
        assert.equal(dispositionFileName(header), expected, header);
});

test('en-tête mal formé ou ambigu : aucun nom', () => {
    for (const header of [
        '',
        'attachment',
        'attachment;',
        '; filename="a.pdf"',
        'attachment; junk',
        'attachment; filename="x; filename=evil.exe',
        'attachment; filename=a.pdf; filename=b.pdf',
        'attachment; filename=a.pdf; FILENAME=b.pdf',
        "attachment; filename*=UTF-8''a.pdf; filename*=UTF-8''b.pdf",
        'attachment; filename=a b.pdf',
        'attachment filename=a.pdf',
    ])
        assert.equal(dispositionFileName(header), null, header);
});

test('la source rendue est la règle elle-même', () => {
    assert.equal(CONTENT_DISPOSITION_SOURCE, String(dispositionFileName));
    const rendered = new Function(
        `${CONTENT_DISPOSITION_SOURCE}; return dispositionFileName;`
    )();
    assert.equal(
        rendered("attachment; filename*=UTF-8''r%C3%A9sum%C3%A9.bin"),
        'résumé.bin'
    );
});
