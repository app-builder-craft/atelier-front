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

// Correction après le relecteur B de l'étape C (B-7) : un nom qui porte un
// contrôle C1 ou un contrôle bidirectionnel n'est pas exploitable (`null`,
// l'appelant prend l'identifiant de la lecture). Limites ÉPINGLÉES (ADR
// 0109) : noms réservés de Windows, double extension et extension sans lien
// avec le type de média restent admis ; le navigateur en corrige une part.
test('B-7 : contrôle C1 ou bidirectionnel, aucun nom ; noms réservés et extensions admis (limites)', () => {
    for (const encoded of [
        '%C2%80',
        '%C2%85',
        '%C2%9F',
        '%D8%9C',
        '%E2%80%8E',
        '%E2%80%8F',
        '%E2%80%AA',
        '%E2%80%AB',
        '%E2%80%AC',
        '%E2%80%AD',
        '%E2%80%AE',
        '%E2%81%A6',
        '%E2%81%A7',
        '%E2%81%A8',
        '%E2%81%A9',
    ])
        assert.equal(
            dispositionFileName(
                `attachment; filename*=UTF-8''facture${encoded}gnp.exe`
            ),
            null,
            encoded
        );
    for (const [header, expected] of [
        // Bornes : U+00A0 (après C1), U+200D (liant d'un émoji), U+2065.
        ["attachment; filename*=UTF-8''a%C2%A0b.pdf", 'a\u00a0b.pdf'],
        [
            "attachment; filename*=UTF-8''%F0%9F%91%A8%E2%80%8D%F0%9F%91%A9.png",
            '\u{1f468}\u200d\u{1f469}.png',
        ],
        ["attachment; filename*=UTF-8''a%E2%81%A5b.pdf", 'a\u2065b.pdf'],
        ['attachment; filename="CON"', 'CON'],
        ['attachment; filename="releve.png.exe"', 'releve.png.exe'],
        ['attachment; filename="page.html"', 'page.html'],
        ['attachment; filename="raccourci.lnk"', 'raccourci.lnk'],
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
